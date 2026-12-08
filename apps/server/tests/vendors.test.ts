import { afterEach, describe, expect, it } from "vite-plus/test";
import { PROVIDER_TYPES } from "../src/providers/adapter.ts";
import { completion, createHarness, sse, startUpstream } from "./harness.ts";

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

/** A router with one provider of `type` in front of a recording upstream. */
async function vendor(
  type: string,
  handler: Parameters<typeof startUpstream>[0] = () => completion(),
) {
  const up = await startUpstream(handler);
  closers.push(up.close);
  const h = createHarness();
  await h.admin("POST", "/providers", { id: "v", type, base_url: up.url });
  await h.admin("POST", "/providers/v/credentials", { label: "one", secret: "k" });
  const key = await h.newKey();
  return { h, up, key: key.secret };
}

async function sent(type: string, body: Record<string, unknown>) {
  const { h, up, key } = await vendor(type);
  const { model = "m", ...rest } = body;
  const res = await h.chat(key, { ...rest, model: `v/${model as string}` });
  expect(res.status).toBe(200);
  return up.calls[0]!;
}

const history = [
  { role: "developer", content: "rules" },
  { role: "user", content: [{ type: "text", text: "hi", cache_control: { type: "ephemeral" } }] },
  {
    role: "assistant",
    content: null,
    thinking_blocks: [{ type: "thinking", thinking: "x", signature: "s" }],
    tool_calls: [
      { id: "call_abc-123", type: "function", function: { name: "f", arguments: "{}" } },
    ],
  },
  { role: "tool", tool_call_id: "call_abc-123", content: "ok" },
];

describe("vendor provider types", () => {
  it("offers every vendor with a default base URL", async () => {
    const h = createHarness();
    const { json } = await h.admin("GET", "/provider-types");
    expect(json.data.map((t: { type: string }) => t.type)).toEqual(PROVIDER_TYPES);
    expect(PROVIDER_TYPES[0]).toBe("openai-compat");
    for (const type of ["openai", "openrouter", "deepseek", "mistral", "zai", "minimax"]) {
      await h.admin("POST", "/providers", { id: type, type });
    }
    const providers = (await h.admin("GET", "/providers")).json.data;
    expect(providers).toHaveLength(6);
  });

  it("renames the output cap, the developer role and Anthropic extras per vendor", async () => {
    const { body } = await sent("deepseek", {
      messages: history,
      max_completion_tokens: 10,
      store: true,
      thinking: { type: "adaptive" },
      reasoning_effort: "minimal",
    });
    expect(body.max_tokens).toBe(10);
    expect(body).not.toHaveProperty("max_completion_tokens");
    expect(body).not.toHaveProperty("store");
    expect(body.thinking).toEqual({ type: "enabled" });
    expect(body.reasoning_effort).toBe("low");
    expect(body.messages[0].role).toBe("system");
    expect(body.messages[1].content[0]).not.toHaveProperty("cache_control");
    expect(body.messages[2]).not.toHaveProperty("thinking_blocks");
    expect(body.messages[2].reasoning_content).toBe("");
  });

  it("drops what OpenAI's reasoning models refuse and keys the prompt cache by session", async () => {
    const { body } = await sent("openai", {
      model: "gpt-6-sol",
      messages: history,
      max_tokens: 10,
      temperature: 0.2,
      prompt_cache_key: "s".repeat(80),
    });
    expect(body.max_completion_tokens).toBe(10);
    expect(body).not.toHaveProperty("temperature");
    expect(body.messages[0].role).toBe("developer");

    const old = await sent("openai", {
      model: "gpt-4.1",
      messages: [{ role: "user", content: "hi" }],
      temperature: 0.2,
      reasoning_effort: "high",
    });
    expect(old.body.temperature).toBe(0.2);
    expect(old.body).not.toHaveProperty("reasoning_effort");
  });

  it("writes OpenRouter's reasoning object, session header and Claude cache breakpoints", async () => {
    const { h, up, key } = await vendor("openrouter");
    await h.chat(
      key,
      {
        model: "v/anthropic/claude-sonnet-5.5",
        messages: [
          { role: "system", content: "rules" },
          { role: "user", content: "hi" },
        ],
        reasoning_effort: "high",
      },
      { "x-session-id": "conversation 1 é" },
    );
    const call = up.calls[0]!;
    expect(call.body.reasoning).toEqual({ effort: "high" });
    expect(call.body).not.toHaveProperty("reasoning_effort");
    expect(call.body.messages[0].content[0].cache_control).toEqual({ type: "ephemeral" });
    expect(call.body.messages[1].content[0].cache_control).toEqual({ type: "ephemeral" });
    expect(call.headers["x-session-id"]).toMatch(/^[0-9a-f]{64}$/);
  });

  it("gives Mistral nine-character tool ids and splits its reasoning chunks", async () => {
    const chunk = {
      id: "x",
      choices: [
        {
          index: 0,
          delta: {
            content: [{ type: "thinking", thinking: [{ type: "text", text: "hmm" }] }],
          },
        },
      ],
    };
    const { h, up, key } = await vendor("mistral", () =>
      // Spaced as JSON allows, so the rewrite cannot rely on compact output.
      sse([`data: ${JSON.stringify(chunk, null, 1).replaceAll("\n", "")}\n\n`, "data: [DONE]\n\n"]),
    );
    const res = await h.chat(key, {
      model: "v/mistral-medium-latest",
      messages: history,
      stream: true,
      reasoning_effort: "low",
    });
    const text = await res.text();
    expect(text).toContain('"reasoning_content":"hmm"');
    expect(text).toContain('"content":""');
    const { body } = up.calls[0]!;
    expect(body).not.toHaveProperty("stream_options");
    expect(body.reasoning_effort).toBe("high");
    const id = body.messages[2].tool_calls[0].id;
    expect(id).toMatch(/^[a-zA-Z0-9]{9}$/);
    expect(body.messages[3].tool_call_id).toBe(id);
  });

  it("signs replayed tool calls for Gemini 3", async () => {
    const { body } = await sent("google", { model: "gemini-3.5-flash", messages: history });
    expect(body.messages[2].tool_calls[0].extra_content.google.thought_signature).toBe(
      "skip_thought_signature_validator",
    );
  });

  it("counts Moonshot's top-level cached tokens and passes `reasoning` on to Messages clients", async () => {
    const { h, up, key } = await vendor("moonshotai", () =>
      Response.json({
        id: "x",
        object: "chat.completion",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: "hi", reasoning: "why" },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 5, cached_tokens: 40 },
      }),
    );
    const res = await h.services.app.request("/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        model: "v/kimi-k2.6",
        max_tokens: 20,
        messages: [{ role: "user", content: "hi" }],
      }),
    });
    const message = (await res.json()) as any;
    expect(message.content[0]).toMatchObject({ type: "thinking", thinking: "why" });
    expect(message.usage.cache_read_input_tokens).toBe(40);
    expect(up.calls[0]!.body.max_tokens).toBe(20);
  });

  it("sends each model only the effort levels it takes", async () => {
    const cases = [
      ["xai", "grok-4.7", "max", "xhigh"],
      ["xai", "grok-4.5", "xhigh", "high"],
      ["xai", "grok-4.3", "none", "none"],
      ["xai", "grok-4.5", "none", undefined],
      ["xai", "grok-4.20-0309-reasoning", "low", undefined],
      ["mistral", "mistral-large-4-0", "minimal", "low"],
      ["mistral", "mistral-large-4-0", "none", undefined],
      ["nvidia", "nvidia/nemotron-3-super-120b-a12b", "medium", "low"],
      ["nvidia", "nvidia/nemotron-3-super-120b-a12b", "none", "none"],
    ] as const;
    for (const [type, model, asked, expected] of cases) {
      const messages = [{ role: "user", content: "hi" }];
      const { body } = await sent(type, { model, messages, reasoning_effort: asked, stop: ["x"] });
      expect([model, asked, body.reasoning_effort]).toEqual([model, asked, expected]);
      expect("stop" in body).toBe(!/grok-4\.[3567]/.test(model));
    }
  });

  it("writes each newer vendor's reasoning switch", async () => {
    const cases = [
      ["sambanova", "gpt-oss-120b", "max", { reasoning_effort: "high" }],
      ["deepinfra", "Qwen3", "high", {}],
      ["kilo", "m", "high", { reasoning: { effort: "high" } }],
      ["stepfun", "step-3.7-flash", "xhigh", { reasoning_effort: "high" }],
      ["venice", "m", "none", { venice_parameters: { disable_thinking: true } }],
      ["alibaba-coding-plan", "qwen3.7-plus", "none", { enable_thinking: false }],
      ["volcengine", "doubao", "low", { thinking: { type: "enabled" } }],
      ["kimi-coding", "k3", "high", { reasoning_effort: "high" }],
      ["kimi-coding", "k3", "none", { thinking: { type: "disabled" } }],
      ["kimi-coding", "k3.1-pro", "none", {}],
      [
        "kimi-coding",
        "kimi-for-coding",
        "low",
        { thinking: { type: "enabled" }, reasoning_effort: "low" },
      ],
      [
        "kimi-coding",
        "kimi-for-coding",
        "medium",
        { thinking: { type: "enabled" }, reasoning_effort: "high" },
      ],
      ["kimi-coding", "kimi-for-coding-highspeed", "low", { thinking: { type: "enabled" } }],
    ] as const;
    const fields = [
      "reasoning_effort",
      "reasoning",
      "venice_parameters",
      "enable_thinking",
      "thinking",
    ];
    for (const [type, model, asked, expected] of cases) {
      const { body } = await sent(type, {
        model,
        messages: [{ role: "user", content: "hi" }],
        reasoning_effort: asked,
      });
      const written = Object.fromEntries(Object.entries(body).filter(([k]) => fields.includes(k)));
      expect(written, `${type}/${model}`).toEqual(expected);
    }
  });
});
