import { serve } from "@hono/node-server";
import { Hono } from "hono";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { ADAPTERS } from "../src/providers/adapter.ts";
import { createClaudeSubscriptionAdapter } from "../src/providers/claude-subscription/adapter.ts";
import {
  ACCOUNT_BETAS,
  BOOTSTRAP_URL,
  CLIENT_ID,
  EFFORT_BETA,
  REDIRECT_URI,
  SCOPES,
  SYSTEM_INSTRUCTION,
  TOKEN_URL,
} from "../src/providers/claude-subscription/constants.ts";
import { claudeCodeBetas } from "../src/providers/claude-subscription/betas.ts";
import { cliVersion } from "../src/providers/claude-subscription/identity.ts";
import { prepareSubscriptionRequest } from "../src/providers/claude-subscription/wire.ts";
import { createClaudeSubscriptionOAuth } from "../src/providers/claude-subscription/oauth.ts";
import {
  modelScope,
  parseRateLimitHeaders,
  parseUsage,
} from "../src/providers/claude-subscription/quota.ts";
import { xxhash64 } from "../src/providers/claude-subscription/xxhash64.ts";
import {
  anthropicMessage,
  anthropicSse,
  createHarness,
  readJson,
  type Harness,
} from "./harness.ts";

const HOUR = 3_600_000;

/** The part of a Messages request body these tests look at. */
interface SentBody {
  system?: { type: string; text: string; cache_control?: unknown }[];
  tools?: { name: string }[];
  tool_choice?: unknown;
  metadata?: { user_id: string };
  messages: { content: { type: string; name?: string }[] }[];
}

interface Seen {
  path: string;
  search: string;
  headers: Headers;
  /** The body exactly as it went over the wire. */
  raw: string;
  body: SentBody;
}

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

/** A real HTTP server standing in for api.anthropic.com: Messages, models and usage, all Bearer-authenticated. */
async function startClaude(onMessage?: (headers: Headers) => Response | Promise<Response>) {
  const validTokens = new Set<string>();
  const seen: Seen[] = [];
  const replies: Response[] = [];
  const usage: Response[] = [];
  const app = new Hono();
  app.use("*", async (c, next) => {
    const raw = c.req.method === "POST" ? await c.req.raw.clone().text() : "";
    seen.push({
      path: c.req.path,
      search: new URL(c.req.url).search,
      headers: new Headers(c.req.raw.headers),
      raw,
      body: raw ? (JSON.parse(raw) as SentBody) : { messages: [] },
    });
    const token = (c.req.header("authorization") ?? "").replace(/^Bearer /, "");
    if (!validTokens.has(token)) return c.json({ type: "error", error: {} }, 401);
    return next();
  });
  app.post("/v1/messages", (c) =>
    onMessage
      ? onMessage(c.req.raw.headers)
      : (replies.shift() ?? anthropicMessage([{ type: "text", text: "hi" }])),
  );
  app.get("/v1/models", (c) =>
    c.json({
      data: [{ id: "claude-sonnet-4-5", display_name: "Claude Sonnet 4.5" }],
      has_more: false,
    }),
  );
  app.get("/api/oauth/usage", () => usage.shift() ?? Response.json({}));
  const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return {
    url: `http://127.0.0.1:${port}/v1`,
    validTokens,
    replies,
    usage,
    seen: () => seen,
    messages: () => seen.filter((s) => s.path === "/v1/messages"),
  };
}

/** The OAuth token endpoint and Claude's bootstrap; every other URL goes to the network (the local fake above). */
function fakeTokenEndpoint(validTokens: Set<string>) {
  const calls: Record<string, string>[] = [];
  const headers: Headers[] = [];
  const bootstraps: string[] = [];
  const failures: Response[] = [];
  let issued = 0;
  const fetchFake: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (url.startsWith(BOOTSTRAP_URL)) {
      bootstraps.push(new Headers(init?.headers).get("authorization") ?? "");
      return Response.json({
        oauth_account: {
          account_uuid: "acct-uuid",
          account_email: "Dev@Example.com",
          organization_uuid: "org-uuid",
          organization_name: "Dev Org",
        },
      });
    }
    if (url !== TOKEN_URL) return fetch(input, init);
    calls.push(JSON.parse(String(init?.body as string)) as Record<string, string>);
    headers.push(new Headers(init?.headers));
    const failure = failures.shift();
    if (failure) return failure;
    issued++;
    validTokens.add(`at-${issued}`);
    return Response.json({
      access_token: `at-${issued}`,
      refresh_token: `rt-${issued}`,
      expires_in: 3600,
      account: { uuid: "acct-uuid", email_address: "Dev@Example.com" },
    });
  };
  return { calls, headers, bootstraps, failures, fetch: fetchFake };
}

/** A router with one `claude-subscription` provider ("sub") pointed at the fake, signed in. */
async function setup(onMessage?: (headers: Headers) => Response | Promise<Response>) {
  const claude = await startClaude(onMessage);
  const token = fakeTokenEndpoint(claude.validTokens);
  let h: Harness | undefined;
  const adapter = createClaudeSubscriptionAdapter({
    fetch: token.fetch,
    now: () => h!.clock.now,
  });
  h = createHarness({}, { adapters: { ...ADAPTERS, [adapter.type]: adapter } });
  const created = await h.admin("POST", "/providers", {
    id: "sub",
    type: "claude-subscription",
    base_url: claude.url,
  });
  expect(created.status).toBe(201);
  const key = await h.newKey();

  const started = await h.admin("POST", "/providers/sub/oauth/start", {});
  expect(started.status).toBe(201);
  const authUrl = new URL(started.json.auth_url);
  const state = authUrl.searchParams.get("state")!;
  const sid = started.json.session_id as string;
  const login = () =>
    h.admin("POST", `/oauth/sessions/${sid}/complete`, {
      input: `${REDIRECT_URI}?code=c1&state=${state}`,
    });
  return { h, claude, token, key, authUrl, state, sid, login };
}

interface Session {
  h: Harness;
  key: { secret: string };
}

const chat = ({ h, key }: Session, body: Record<string, unknown>) =>
  h.chat(key.secret, {
    model: "sub/claude-sonnet-4-5",
    messages: [{ role: "user", content: "hi" }],
    ...body,
  });

const betasFor = (model: unknown, over: { agent: boolean; thinking?: boolean }) =>
  claudeCodeBetas({
    model: String(model),
    thinking: false,
    effort: false,
    extendedCacheTtl: true,
    ...over,
  }).join(",");

const WEATHER = {
  type: "function",
  function: { name: "get_weather", parameters: { type: "object", properties: {} } },
};

describe("sign-in", () => {
  it("is offered for the provider type, with the Claude authorize URL", async () => {
    const { h, authUrl } = await setup();
    const types = (await h.admin("GET", "/provider-types")).json.data;
    expect(types.find((t: { type: string }) => t.type === "claude-subscription")).toMatchObject({
      default_base_url: "https://api.anthropic.com/v1",
      oauth: { label: "Sign in with Claude (Pro/Max)" },
      models: "fetch",
      quota: true,
    });
    expect(`${authUrl.origin}${authUrl.pathname}`).toBe("https://claude.ai/oauth/authorize");
    expect(REDIRECT_URI).toBe("https://platform.claude.com/oauth/code/callback");
    expect(Object.fromEntries(authUrl.searchParams)).toMatchObject({
      client_id: CLIENT_ID,
      response_type: "code",
      redirect_uri: REDIRECT_URI,
      scope: SCOPES,
      code_challenge_method: "S256",
    });
  });

  it("exchanges the pasted code with the PKCE verifier and stores the account", async () => {
    const { h, token, sid, login } = await setup();
    const wrong = await h.admin("POST", `/oauth/sessions/${sid}/complete`, {
      input: `${REDIRECT_URI}?code=c1&state=nope`,
    });
    expect(wrong.status).toBe(400);
    expect(token.calls).toHaveLength(0);

    expect((await login()).json.status).toBe("complete");
    expect(token.calls[0]).toMatchObject({
      grant_type: "authorization_code",
      client_id: CLIENT_ID,
      code: "c1",
      redirect_uri: REDIRECT_URI,
    });
    expect(token.calls[0]!.code_verifier).toMatch(/^[\w-]{43,}$/);
    const [cred] = (await h.admin("GET", "/providers/sub/credentials")).json.data;
    expect(cred).toMatchObject({
      status: "active",
      label: "Dev@Example.com",
      // omp treats a token as expired 5 minutes early.
      expires_at: h.clock.now + HOUR - 300_000,
    });
  });

  it("accepts the `code#state` string Claude shows on its own code page", async () => {
    const { h, sid, state } = await setup();
    const done = await h.admin("POST", `/oauth/sessions/${sid}/complete`, { input: `c1#${state}` });
    expect(done.json.status).toBe("complete");
  });
});

/** The Messages body a payload is sent as. */
const sentBody = (payload: Record<string, unknown>) =>
  JSON.parse(
    new TextDecoder().decode(
      prepareSubscriptionRequest(payload, { token: "at", meta: {} }).body as Uint8Array,
    ),
  );

describe("requests", () => {
  it("presents a Claude Code request: billing block, identity, betas, metadata and session", async () => {
    const s = await setup();
    await s.login();
    const res = await chat(s, {
      user: "client-chosen-id",
      messages: [
        { role: "system", content: "Be brief." },
        { role: "user", content: "hi" },
      ],
    });
    expect(res.status).toBe(200);
    expect((await readJson(res)).choices[0].message.content).toBe("hi");

    const [sent] = s.claude.messages();
    expect(sent!.search).toBe("?beta=true");
    expect(sent!.headers.get("authorization")).toBe("Bearer at-1");
    expect(sent!.headers.get("x-api-key")).toBeNull();
    // Nothing but text: a utility request, without the agent betas.
    expect(sent!.headers.get("anthropic-beta")).toBe(
      betasFor("claude-sonnet-4-5", { agent: false }),
    );
    expect(sent!.headers.get("connection")).toBe("keep-alive");
    expect(sent!.headers.get("x-app")).toBe("cli");
    expect(sent!.headers.get("anthropic-dangerous-direct-browser-access")).toBe("true");
    expect(sent!.headers.get("accept")).toBe("application/json");
    expect(sent!.headers.get("user-agent")).toMatch(
      /^claude-cli\/\d+\.\d+\.\d+ \(external, cli\)$/,
    );
    expect(sent!.headers.get("x-stainless-runtime-version")).toBe("v26.12.1");
    expect(sent!.headers.get("x-client-request-id")).toMatch(/^[0-9a-f-]{36}$/);

    const [billing, identity, brief] = sent!.body.system!;
    expect(billing!.text).toMatch(
      /^x-anthropic-billing-header: cc_version=\d+\.\d+\.\d+\.[0-9a-f]{3}; cc_entrypoint=cli; cch=[0-9a-f]{5};( cc_prompt_id=[0-9a-f-]{36}; cc_turn_origin=human; cc_prompt_index=\d+; cc_turn_index=\d+;)?$/,
    );
    expect(billing).not.toHaveProperty("cache_control");
    expect(identity).toEqual({
      type: "text",
      text: SYSTEM_INSTRUCTION,
      cache_control: { type: "ephemeral", ttl: "1h" },
    });
    // This client set no breakpoint of its own, so the end of its system prompt gets one.
    expect(brief).toEqual({
      type: "text",
      text: "Be brief.",
      cache_control: { type: "ephemeral", ttl: "1h" },
    });

    // The client's own `user` is not a Claude Code user id: the account, device and session are.
    const session = sent!.headers.get("x-claude-code-session-id")!;
    expect(session).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(JSON.parse(sent!.body.metadata!.user_id)).toEqual({
      device_id: expect.stringMatching(/^[0-9a-f]{64}$/),
      session_id: session,
      account_uuid: "acct-uuid",
    });
  });

  it("signs the body it sends: `cch` is the XXH64 of the bytes with the placeholder in place", async () => {
    const s = await setup();
    await s.login();
    // Non-ASCII text before the billing block would shift a character offset away from the byte offset.
    await chat(s, { messages: [{ role: "user", content: "héllo — 日本語 ✓" }] });
    const { raw } = s.claude.messages()[0]!;
    const cch = /cch=([0-9a-f]{5});/.exec(raw)![1]!;
    const unsigned = new TextEncoder().encode(raw.replace(`cch=${cch};`, "cch=00000;"));
    const expected = xxhash64(unsigned, 0x4d659218e32a3268n) & 0xfffffn;
    expect(cch).toBe(expected.toString(16).padStart(5, "0"));
    expect(raw.match(/cch=/g)).toHaveLength(1);
  });

  it("keeps one session for a conversation and tells conversations apart", async () => {
    const s = await setup();
    await s.login();
    const ask = (messages: Record<string, unknown>[]) => chat(s, { messages });
    await ask([{ role: "user", content: "first question" }]);
    await ask([
      { role: "user", content: "first question" },
      { role: "assistant", content: "answer" },
      { role: "user", content: "follow up" },
    ]);
    await ask([{ role: "user", content: "another conversation" }]);
    const [a, b, c] = s.claude.messages().map((m) => m.headers.get("x-claude-code-session-id"));
    expect(b).toBe(a);
    expect(c).not.toBe(a);
  });

  it("picks the beta profile by request kind: utility, agent (tools or thinking), and effort with thinking", async () => {
    const s = await setup();
    await s.login();
    await chat(s, {});
    await chat(s, { tools: [WEATHER] });
    await chat(s, { reasoning_effort: "high" });
    const sent = s.claude.messages();
    const [plain, tools, thinking] = sent.map((m) => m.headers.get("anthropic-beta")!.split(","));
    expect(plain).toContain("claude-code-side-query-2026-09-29");
    expect(plain).toContain("structured-outputs-2025-12-15");
    expect(plain).not.toContain("claude-code-20250219");
    expect(tools![0]).toBe("claude-code-20250219");
    expect(tools).not.toContain(EFFORT_BETA);
    expect(thinking).toContain(EFFORT_BETA);
    expect(thinking!.at(-1)).toBe("cache-diagnosis-2026-04-07");
    expect(sent[0]!.headers.get("x-claude-code-request-class")).toBe("auxiliary");
    expect(sent[0]!.body).not.toHaveProperty("diagnostics");
    expect(sent[1]!.headers.get("x-claude-code-request-class")).toBe("main");
    // The fake runs on localhost, a custom base URL: strict gateways reject `diagnostics`.
    expect(sent[1]!.body).not.toHaveProperty("diagnostics");
  });

  it("sends diagnostics on agent requests to the first-party API only", () => {
    const payload = {
      model: "claude-sonnet-4-5",
      messages: [{ role: "user", content: "hi" }],
      tools: [{ name: "t" }],
    };
    const body = (baseUrl?: string) => {
      const sent = prepareSubscriptionRequest(payload, { token: "t", meta: {}, baseUrl }).body;
      return JSON.parse(typeof sent === "string" ? sent : new TextDecoder().decode(sent));
    };
    expect(body("https://api.anthropic.com/v1")).toHaveProperty("diagnostics", {
      previous_message_id: null,
    });
    expect(body()).toHaveProperty("diagnostics");
    expect(body("http://localhost:4000/v1")).not.toHaveProperty("diagnostics");
  });

  it("lists the betas in Claude Code's order, by what the model supports", () => {
    expect(betasFor("claude-opus-5-5", { agent: true, thinking: true })).toBe(
      [
        "claude-code-20250219",
        "oauth-2025-04-20",
        "interleaved-thinking-2025-05-14",
        "context-management-2025-06-27",
        "prompt-caching-scope-2026-01-05",
        "per-turn-control-2026-07-01",
        "mid-conversation-tool-changes-2026-07-01",
        "tool-provenance-2026-10-26",
        "thinking-token-count-2026-05-13",
        "mid-conversation-system-clear-at-2026-08-21",
        "effort-2025-11-24",
        "thinking-binding-controls-2026-08-01",
        "extended-cache-ttl-2025-04-11",
        "cache-diagnosis-2026-04-07",
      ].join(","),
    );
    expect(betasFor("claude-haiku-4-5", { agent: true })).not.toMatch(/per-turn|mid-conversation/);
  });

  it("stamps each agent request with its prompt and the tools already called", async () => {
    const s = await setup();
    await s.login();
    const first = { role: "user", content: "weather?" };
    const call = {
      role: "assistant",
      content: null,
      tool_calls: [
        { id: "c1", type: "function", function: { name: "get_weather", arguments: "{}" } },
      ],
    };
    const result = { role: "tool", tool_call_id: "c1", content: "sunny" };
    await chat(s, { tools: [WEATHER], messages: [first] });
    await chat(s, { tools: [WEATHER], messages: [first, call, result] });
    const [a, b] = s.claude.messages();
    const id = a!.headers.get("x-claude-code-prompt-id");
    expect(b!.headers.get("x-claude-code-prompt-id")).toBe(id);
    expect(b!.headers.get("x-claude-code-sandy-plover")).toBe('[{"name":"_get_weather"}]');
    expect(b!.body.system![0]!.text).toContain(
      `cc_prompt_id=${id}; cc_turn_origin=human; cc_prompt_index=1; cc_turn_index=1;`,
    );
  });

  it("always names its tools, even when the client has none", async () => {
    const s = await setup();
    await s.login();
    await chat(s, {});
    expect(s.claude.messages()[0]!.body.tools).toEqual([]);
  });

  it("adds cache breakpoints for a client that set none: system end and the two newest messages", () => {
    const payload = {
      model: "claude-sonnet-4-5",
      system: "BIG",
      messages: [
        { role: "user", content: [{ type: "text", text: "q1" }] },
        {
          role: "assistant",
          content: [
            { type: "text", text: "a1" },
            { type: "thinking", thinking: "t", signature: "s" },
          ],
        },
        { role: "user", content: "q2" },
      ],
    };
    const before = structuredClone(payload);
    const sent = sentBody(payload);
    const hour = { type: "ephemeral", ttl: "1h" };
    expect(sent.system.at(-1)).toEqual({ type: "text", text: "BIG", cache_control: hour });
    expect(sent.messages[0].content[0]).not.toHaveProperty("cache_control");
    // The breakpoint skips the thinking block, which may not carry one.
    expect(sent.messages[1].content[0].cache_control).toEqual(hour);
    expect(sent.messages[1].content[1]).not.toHaveProperty("cache_control");
    expect(sent.messages[2].content).toEqual([{ type: "text", text: "q2", cache_control: hour }]);
    // A resend prepares the same payload again.
    expect(payload).toEqual(before);

    const once = sentBody({
      model: "claude-sonnet-4-5",
      system: "BIG",
      messages: [{ role: "user", content: "q" }],
    });
    expect(once.system.at(-1).cache_control).toEqual(hour);
    expect(once.messages).toEqual([{ role: "user", content: "q" }]);
  });

  it("gives no breakpoint slot to a reasoning-only reply, which cannot carry one", () => {
    const sent = sentBody({
      model: "claude-sonnet-5",
      messages: [
        { role: "user", content: "q1" },
        { role: "assistant", content: [{ type: "thinking", thinking: "t", signature: "s" }] },
        { role: "user", content: "q2" },
      ],
    });
    const hour = { type: "ephemeral", ttl: "1h" };
    expect(sent.messages[0].content[0].cache_control).toEqual(hour);
    expect(sent.messages[1].content[0]).not.toHaveProperty("cache_control");
    expect(sent.messages[2].content[0].cache_control).toEqual(hour);
  });

  it("leaves the caching of a client that set its own breakpoints alone", () => {
    const messages = [
      { role: "user", content: [{ type: "text", text: "q1" }] },
      { role: "assistant", content: [{ type: "text", text: "a1" }] },
      {
        role: "user",
        content: [{ type: "text", text: "q2", cache_control: { type: "ephemeral" } }],
      },
    ];
    const sent = sentBody({ model: "claude-sonnet-4-5", system: "BIG", messages });
    expect(sent.messages).toEqual(messages);
    expect(sent.system.at(-1)).toEqual({ type: "text", text: "BIG" });
  });

  it("counts a breakpoint on the identity block it removes as the client's own", () => {
    const messages = [
      { role: "user", content: [{ type: "text", text: "q1" }] },
      { role: "assistant", content: [{ type: "text", text: "a1" }] },
    ];
    const identity = {
      type: "text",
      text: "You are Claude Code, Anthropic's official CLI for Claude.",
      cache_control: { type: "ephemeral" },
    };
    const sent = sentBody({ model: "claude-sonnet-4-5", system: [identity], messages });
    expect(sent.messages).toEqual(messages);
  });

  it("replaces a Claude Code client's own attribution and identity, as blocks or joined", () => {
    const billing = "x-anthropic-billing-header: cc_version=9.9.9.abc; cch=11111;";
    const identity = "You are Claude Code, Anthropic's official CLI for Claude.";
    const messages = [{ role: "user", content: "q" }];
    const texts = (system: unknown) =>
      sentBody({ model: "claude-sonnet-4-5", system, messages }).system.map(
        (b: { text: string }) => b.text,
      );
    for (const system of [
      [billing, identity, "BIG"].map((text) => ({ type: "text", text })),
      [billing, identity, "BIG"].join("\n\n"),
    ]) {
      const sent = texts(system);
      expect(sent).toHaveLength(3);
      expect(sent[0]).not.toContain("9.9.9");
      expect(sent.slice(1)).toEqual([identity, "BIG"]);
    }
  });

  it("leaves out its own cache breakpoint when the client already uses all four", async () => {
    const s = await setup();
    await s.login();
    const part = (text: string) => ({ type: "text", text, cache_control: { type: "ephemeral" } });
    await chat(s, {
      messages: [{ role: "user", content: ["a", "b", "c", "d"].map(part) }],
    });
    expect(s.claude.messages()[0]!.body.system![1]).toEqual({
      type: "text",
      text: SYSTEM_INSTRUCTION,
    });
  });

  it("keeps the identity breakpoint at 5 minutes when a client tool is already cached (a 1h one may not follow it)", async () => {
    const s = await setup();
    await s.login();
    await chat(s, { tools: [{ ...WEATHER, cache_control: { type: "ephemeral" } }] });
    expect(s.claude.messages()[0]!.body.system![1]!.cache_control).toEqual({ type: "ephemeral" });
  });

  it("wraps every tool name on the way out and unwraps the answer, streamed or not", async () => {
    const s = await setup();
    await s.login();
    s.claude.replies.push(
      anthropicMessage(
        [{ type: "tool_use", id: "toolu_1", name: "_get_weather", input: { city: "Paris" } }],
        {
          stop_reason: "tool_use",
        },
      ),
    );
    const res = await chat(s, {
      tools: [WEATHER, { ...WEATHER, function: { ...WEATHER.function, name: "_x" } }],
      tool_choice: { type: "function", function: { name: "get_weather" } },
      messages: [
        { role: "user", content: "weather?" },
        {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "call_0",
              type: "function",
              function: { name: "get_weather", arguments: '{"city":"Rome"}' },
            },
          ],
        },
        { role: "tool", tool_call_id: "call_0", content: "25C" },
      ],
    });
    const sent = s.claude.messages()[0]!.body;
    expect(sent.tools?.map((t) => t.name)).toEqual(["_get_weather", "__x"]);
    expect(sent.tool_choice).toMatchObject({ type: "tool", name: "_get_weather" });
    const history = sent.messages.flatMap((m) => m.content);
    expect(history.find((b) => b.type === "tool_use")?.name).toBe("_get_weather");
    expect((await readJson(res)).choices[0].message.tool_calls[0].function.name).toBe(
      "get_weather",
    );

    // Streaming: the name arrives in the first delta and is restored there.
    s.claude.replies.push(
      anthropicSse([
        [
          "message_start",
          {
            message: {
              id: "m",
              model: "claude-test",
              usage: { input_tokens: 1, output_tokens: 0 },
            },
          },
        ],
        [
          "content_block_start",
          {
            index: 0,
            content_block: { type: "tool_use", id: "t1", name: "__x", input: {} },
          },
        ],
        [
          "content_block_delta",
          { index: 0, delta: { type: "input_json_delta", partial_json: "{}" } },
        ],
        ["content_block_stop", { index: 0 }],
        ["message_delta", { delta: { stop_reason: "tool_use" }, usage: { output_tokens: 2 } }],
        ["message_stop", {}],
      ]),
    );
    const streamed = await (await chat(s, { stream: true, tools: [WEATHER] })).text();
    expect(streamed).toContain('"name":"_x"');
    expect(streamed).not.toContain("__x");
  });

  it("leaves Anthropic's own tool names alone", async () => {
    const s = await setup();
    await s.login();
    const search = {
      type: "function",
      function: { name: "web_search", parameters: { type: "object" } },
    };
    await chat(s, { tools: [search] });
    expect(s.claude.messages()[0]!.body.tools?.[0]?.name).toBe("web_search");
  });

  it("moves the presented Claude Code version up once when Anthropic names a newer minimum", async () => {
    const s = await setup();
    await s.login();
    s.claude.replies.push(
      Response.json(
        {
          type: "error",
          error: {
            type: "invalid_request_error",
            message: "claude_code_version_too_old: Claude Code version 2.99.0 or newer is required",
          },
        },
        { status: 400 },
      ),
    );
    const res = await chat(s, {});
    expect(res.status).toBe(200);
    const [rejected, resent] = s.claude.messages();
    expect(rejected!.headers.get("user-agent")).not.toBe("claude-cli/2.99.0 (external, cli)");
    expect(resent!.headers.get("user-agent")).toBe("claude-cli/2.99.0 (external, cli)");
    expect(resent!.body.system![0]!.text).toContain("cc_version=2.99.0.");

    // The same rejection again is the answer: no loop.
    s.claude.replies.push(
      Response.json(
        {
          type: "error",
          error: { message: "claude_code_version_too_old: version 2.99.0 or newer is required" },
        },
        { status: 400 },
      ),
    );
    expect((await chat(s, {})).status).toBe(400);
    expect(s.claude.messages()).toHaveLength(3);
  });

  it("resends without a beta Anthropic names as unexpected, and keeps it left out", async () => {
    const s = await setup();
    await s.login();
    const beta = "cache-diagnosis-2026-04-07";
    s.claude.replies.push(
      Response.json(
        {
          type: "error",
          error: {
            type: "invalid_request_error",
            message: `Unexpected value(s) \`${beta}\`, \`oauth-2025-04-20\` for the \`anthropic-beta\` header.`,
          },
        },
        { status: 400 },
      ),
    );
    const tools = [{ type: "function", function: { name: "f", parameters: { type: "object" } } }];
    expect((await chat(s, { tools })).status).toBe(200);
    expect((await chat(s, { tools })).status).toBe(200);

    const [rejected, resent, next] = s.claude.messages();
    expect(rejected!.headers.get("anthropic-beta")).toContain(beta);
    for (const sent of [resent!, next!]) {
      expect(sent.headers.get("anthropic-beta")).not.toContain(beta);
      expect(sent.headers.get("anthropic-beta")).toContain("oauth-2025-04-20");
      expect(sent.body).not.toHaveProperty("diagnostics");
    }
  });

  it("retries every concurrent request rejected as too old, not just the first", async () => {
    // Adoption is process-wide: the judgement uses the version each failed request sent, so a second
    // request that sent the same stale version still retries (oh-my-pi 18.18.8).
    const pinned = cliVersion();
    const required = "100.0.0";
    const pinnedAgent = `claude-cli/${pinned} (external, cli)`;
    const requiredAgent = `claude-cli/${required} (external, cli)`;
    const agents: string[] = [];
    let firstAttempts = 0;
    let release!: () => void;
    const bothFirstAttemptsSent = new Promise<void>((resolve) => (release = resolve));
    const s = await setup((headers) => {
      const agent = headers.get("user-agent") ?? "";
      agents.push(agent);
      if (agent !== pinnedAgent) return anthropicMessage([{ type: "text", text: "hi" }]);
      firstAttempts++;
      if (firstAttempts === 2) release();
      // Hold every first rejection until both requests have sent theirs, so they race on adoption.
      return bothFirstAttemptsSent.then(() =>
        Response.json(
          {
            type: "error",
            error: {
              type: "invalid_request_error",
              message: `claude_code_version_too_old: Claude Code version ${required} or newer is required`,
            },
          },
          { status: 400 },
        ),
      );
    });
    await s.login();

    const results = await Promise.all([chat(s, {}), chat(s, {})]);

    expect(results.map((res) => res.status)).toEqual([200, 200]);
    expect(agents).toEqual([pinnedAgent, pinnedAgent, requiredAgent, requiredAgent]);
  });
});

describe("token lifecycle", () => {
  it("refreshes before the 5-minute-early expiry with the rotated refresh token, and after an upstream 401", async () => {
    const s = await setup();
    await s.login();
    expect((await chat(s, {})).status).toBe(200);

    s.h.clock.now += HOUR - 330_000;
    expect((await chat(s, {})).status).toBe(200);
    expect(s.token.calls.at(-1)).toMatchObject({
      grant_type: "refresh_token",
      client_id: CLIENT_ID,
      refresh_token: "rt-1",
    });
    expect(s.claude.messages().at(-1)!.headers.get("authorization")).toBe("Bearer at-2");

    // Revoked early: one refresh and a retry, the account stays usable.
    s.claude.validTokens.delete("at-2");
    expect((await chat(s, {})).status).toBe(200);
    expect(
      s.claude
        .messages()
        .slice(-2)
        .map((m) => m.headers.get("authorization")),
    ).toEqual(["Bearer at-2", "Bearer at-3"]);
    expect((await s.h.admin("GET", "/providers/sub/credentials")).json.data[0].status).toBe(
      "active",
    );
  });

  it("retires the account when the refresh token is refused for good, but not on an outage", async () => {
    const s = await setup();
    await s.login();

    s.token.failures.push(Response.json({ error: "server_error" }, { status: 503 }));
    s.h.clock.now += HOUR;
    expect((await chat(s, {})).status).toBeGreaterThanOrEqual(500);
    expect((await s.h.admin("GET", "/providers/sub/credentials")).json.data[0].status).toBe(
      "active",
    );

    s.h.clock.now += HOUR; // past the cooldown the outage put the account in
    s.token.failures.push(Response.json({ error: { type: "invalid_grant" } }, { status: 400 }));
    expect((await chat(s, {})).status).toBeGreaterThanOrEqual(500);
    expect((await s.h.admin("GET", "/providers/sub/credentials")).json.data[0].status).toBe("dead");
  });

  it("ends a login only when the endpoint refuses the grant itself, like omp's dead-grant rule", async () => {
    const refuse = async (response: Response) => {
      const s = await setup();
      await s.login();
      s.token.failures.push(response);
      s.h.clock.now += HOUR;
      expect((await chat(s, {})).status).toBeGreaterThanOrEqual(500);
      return (await s.h.admin("GET", "/providers/sub/credentials")).json.data[0].status;
    };
    // A grant refusal is final, whichever of 400 (grant) or 401 (client) carries it.
    expect(await refuse(Response.json({ error: "invalid_grant" }, { status: 400 }))).toBe("dead");
    expect(await refuse(Response.json({ error: "invalid_grant" }, { status: 401 }))).toBe("dead");
    // A held account can appeal, so it keeps its login.
    expect(
      await refuse(
        Response.json(
          { error: "invalid_grant", error_description: "account_on_hold" },
          { status: 400 },
        ),
      ),
    ).toBe("active");
    // Everything else leaves the grant standing: another code, a bare 401, an outage, expiry wording.
    expect(
      await refuse(
        Response.json(
          { error: "invalid_request", error_description: "Refresh token expired" },
          { status: 400 },
        ),
      ),
    ).toBe("active");
    expect(await refuse(Response.json({ error: "whatever" }, { status: 401 }))).toBe("active");
    expect(await refuse(new Response("cloudflare: temporarily unavailable", { status: 401 }))).toBe(
      "active",
    );
  });

  it("renews on platform.claude.com without a scope, like pi, and does not retry a refusal", async () => {
    const s = await setup();
    await s.login();
    s.h.clock.now += HOUR;
    expect((await chat(s, {})).status).toBe(200);
    expect(TOKEN_URL).toBe("https://platform.claude.com/v1/oauth/token");
    expect(s.token.calls.at(-1)).toEqual({
      grant_type: "refresh_token",
      client_id: CLIENT_ID,
      refresh_token: "rt-1",
    });
    s.token.failures.push(Response.json({ error: "invalid_scope" }, { status: 400 }));
    s.h.clock.now += HOUR;
    const before = s.token.calls.length;
    expect((await chat(s, {})).status).toBeGreaterThanOrEqual(500);
    expect(s.token.calls).toHaveLength(before + 1);
  });
});

describe("models and quota", () => {
  it("lists the account's models with its Bearer token", async () => {
    const s = await setup();
    await s.login();
    const models = await s.h.admin("POST", "/providers/sub/models/refresh", {});
    expect(models.status).toBe(200);
    expect(JSON.stringify(models.json)).toContain("claude-sonnet-4-5");
  });

  it("lists models with omp's discovery headers", async () => {
    const s = await setup();
    await s.login();
    await s.h.admin("POST", "/providers/sub/models/refresh", {});
    const sent = s.claude.seen().find((r) => r.path === "/v1/models")!;
    expect(sent.headers.get("anthropic-beta")).toBe(ACCOUNT_BETAS);
    expect(sent.headers.get("anthropic-dangerous-direct-browser-access")).toBe("true");
    expect(sent.headers.get("anthropic-version")).toBe("2023-06-01");
    expect(sent.headers.get("user-agent")).not.toMatch(/claude-cli/);
  });

  it("reads the usage windows and parks an account whose 5-hour window is spent until it resets", async () => {
    const s = await setup();
    await s.login();
    const resetsAt = new Date(s.h.clock.now + 2 * HOUR).toISOString();
    s.claude.usage.push(
      Response.json({
        five_hour: { utilization: 100, resets_at: resetsAt },
        seven_day: { utilization: 40, resets_at: null },
      }),
    );
    const [cred] = (await s.h.admin("GET", "/providers/sub/credentials")).json.data;
    const quota = await s.h.admin("GET", `/credentials/${cred.id}/quota`);
    const probe = s.claude.seen().find((r) => r.path === "/api/oauth/usage");
    expect(probe?.headers.get("anthropic-beta")).toBe("oauth-2025-04-20");
    expect(quota.json.quota).toMatchObject({
      exhausted: true,
      resets_at: s.h.clock.now + 2 * HOUR,
      windows: [
        { label: "5h", used_percent: 100 },
        { label: "Weekly", used_percent: 40 },
      ],
    });
    // The only account is parked, so the gateway has nothing to send to.
    expect((await chat(s, {})).status).toBeGreaterThanOrEqual(429);
    expect(s.claude.messages()).toHaveLength(0);
  });
});

describe("parseUsage", () => {
  it("never exhausts the account for a spent single-model window", () => {
    const quota = parseUsage({
      five_hour: { utilization: 10, resets_at: null },
      seven_day: { utilization: 20, resets_at: null },
      seven_day_opus: { utilization: 100, resets_at: "2026-10-12T00:00:00Z" },
    });
    expect(quota).toMatchObject({ exhausted: false, resetsAt: null });
    expect(quota!.windows.map((w) => w.label)).toEqual(["5h", "Weekly", "Opus weekly"]);
  });

  it("waits for the last spent shared window, and for an unknown reset", () => {
    expect(
      parseUsage({
        five_hour: { utilization: 100, resets_at: "2026-10-10T05:00:00Z" },
        seven_day: { utilization: 100, resets_at: "2026-10-14T00:00:00Z" },
      }),
    ).toMatchObject({ exhausted: true, resetsAt: Date.parse("2026-10-14T00:00:00Z") });
    expect(parseUsage({ five_hour: { utilization: 100, resets_at: null } })).toMatchObject({
      exhausted: true,
      resetsAt: null,
    });
  });

  it("reads model-scoped limits, publishing only recognised family labels", () => {
    const quota = parseUsage({
      five_hour: { utilization: 1, resets_at: null },
      limits: [
        { kind: "session", percent: 1 },
        {
          kind: "weekly_scoped",
          percent: 55,
          scope: { model: { display_name: "Claude Sonnet 5" } },
        },
        {
          kind: "weekly_scoped",
          percent: 90,
          scope: { model: { display_name: "Evil \u001b[31mname" } },
        },
      ],
    });
    expect(quota!.windows.map((w) => [w.label, w.usedPercent])).toEqual([
      ["5h", 1],
      ["Sonnet weekly", 55],
    ]);
  });

  it("reads a scoped limit whatever the case or padding of its kind", () => {
    const quota = parseUsage({
      five_hour: { utilization: 1, resets_at: null },
      limits: [
        {
          kind: " Weekly_Scoped ",
          percent: 30,
          scope: { model: { display_name: "Claude Opus 5" } },
        },
      ],
    });
    expect(quota!.windows.map((w) => w.label)).toEqual(["5h", "Opus weekly"]);
  });

  it("takes the account windows from `limits` when the legacy buckets are missing, and ignores legacy Fable buckets", () => {
    const quota = parseUsage({
      seven_day_fable: { utilization: 99, resets_at: null },
      limits: [
        { kind: "session", percent: 12, resets_at: "2026-10-10T05:00:00Z" },
        { kind: "weekly_all", percent: 34, resets_at: null },
      ],
    });
    expect(quota!.windows.map((w) => [w.label, w.usedPercent])).toEqual([
      ["5h", 12],
      ["Weekly", 34],
    ]);
    expect(quota!.complete).toBe(true);
  });

  it("is unusable without any window", () => {
    expect(parseUsage({ five_hour: null, seven_day: null })).toBeNull();
    expect(parseUsage("nope")).toBeNull();
  });

  it("counts a shared window the payload declares inactive as accounted for", () => {
    // While an account has no running 5-hour window Anthropic answers `five_hour: null` with no
    // `session` row: that window cannot be what blocks the account (oh-my-pi 18.18.8).
    const noSession = {
      five_hour: null,
      seven_day: { utilization: 55, resets_at: null },
      limits: [{ kind: "weekly_all", percent: 55, resets_at: null }],
    };
    expect(parseUsage(noSession)).toMatchObject({ complete: true, exhausted: false });

    // A missing bucket field proves nothing...
    const { five_hour: _omitted, ...missingField } = noSession;
    expect(parseUsage(missingField)).toMatchObject({ complete: false });
    // ...and neither does a payload that never lists `limits`.
    const { limits: _limits, ...noLimits } = noSession;
    expect(parseUsage(noLimits)).toMatchObject({ complete: false });
  });

  it("publishes no 5-hour window when the session row is flagged inactive", () => {
    // The stale percentage must not park the account (opencodex a24b8fb96); the weekly gate still does.
    const body = {
      five_hour: { utilization: 12, resets_at: null },
      seven_day: { utilization: 53, resets_at: null },
      limits: [
        { kind: "session", percent: 42, is_active: false, resets_at: null },
        { kind: "weekly_all", percent: 53, is_active: true, resets_at: null },
      ],
    };
    const quota = parseUsage(body);
    expect(quota!.windows.map((w) => w.label)).toEqual(["Weekly"]);
    expect(quota).toMatchObject({ complete: true, exhausted: false });

    // Spent session numbers do not exhaust the account while inactive...
    const spent = parseUsage({
      ...body,
      five_hour: { utilization: 100, resets_at: null },
      limits: [{ kind: "session", percent: 100, is_active: false }, body.limits[1]],
    });
    expect(spent).toMatchObject({ exhausted: false });
    // ...an active one still publishes, and an inactive weekly_all still gates.
    expect(
      parseUsage({ ...body, limits: [{ kind: "session", percent: 42, is_active: true }] })!.windows,
    ).toHaveLength(2);
    expect(
      parseUsage({
        ...body,
        seven_day: { utilization: 100, resets_at: null },
        limits: [body.limits[0], { kind: "weekly_all", percent: 100, is_active: false }],
      }),
    ).toMatchObject({ exhausted: true });
  });
});

describe("account identity", () => {
  /** The sign-in alone, with a scripted token endpoint and bootstrap. */
  function signIn(answers: { token?: Record<string, unknown>; bootstrap?: Response }) {
    const bootstraps: string[] = [];
    const tokenHeaders: Headers[] = [];
    const oauth = createClaudeSubscriptionOAuth({
      fetch: async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.startsWith(BOOTSTRAP_URL)) {
          bootstraps.push(new Headers(init?.headers).get("authorization") ?? "");
          return answers.bootstrap ?? Response.json({});
        }
        tokenHeaders.push(new Headers(init?.headers));
        return Response.json({
          access_token: "at",
          refresh_token: "rt",
          expires_in: 60,
          ...answers.token,
        });
      },
    });
    const login = async () => {
      const { state } = await oauth.start();
      return oauth.complete!(state, `code#${state.state}`);
    };
    return { oauth, login, bootstraps, tokenHeaders };
  }

  it("keeps the account and organization the token response names, without asking the bootstrap", async () => {
    const s = signIn({
      token: {
        account: { uuid: "u1", email_address: "A@B.C" },
        organization: { uuid: "o1", name: "Team" },
      },
    });
    const tokens = await s.login();
    expect(tokens).toMatchObject({
      account: "A@B.C",
      extra: { account_uuid: "u1", organization_uuid: "o1", organization_name: "Team" },
    });
    expect(s.bootstraps).toEqual([]);
  });

  it("asks Claude Code's bootstrap for what the token response left out, and survives its failure", async () => {
    const found = signIn({
      bootstrap: Response.json({
        oauth_account: {
          account_uuid: "u2",
          account_email: "X@Y.Z",
          organization_uuid: "o2",
          organization_name: "Max",
        },
      }),
    });
    expect(await found.login()).toMatchObject({
      account: "X@Y.Z",
      extra: { account_uuid: "u2", organization_uuid: "o2", organization_name: "Max" },
    });
    expect(found.bootstraps).toEqual(["Bearer at"]);

    const down = signIn({ bootstrap: new Response("nope", { status: 503 }) });
    expect(await down.login()).toMatchObject({ accessToken: "at", account: undefined, extra: {} });
  });

  it("sends pi's token headers on exchange and refresh, and never rewrites the organization", async () => {
    const s = signIn({ token: { account: { uuid: "u1", email_address: "a@b.c" } } });
    const tokens = await s.login();
    const first = s.tokenHeaders[0]!;
    expect(first.get("anthropic-beta")).toBeNull();
    expect(first.get("user-agent")).toBeNull();
    expect(first.get("accept")).toBe("application/json");

    const pinned = {
      ...tokens,
      extra: { ...tokens.extra, organization_uuid: "o-login", organization_name: "Login Org" },
    };
    let refreshUrl = "";
    let refreshBody: Record<string, string> = {};
    const refreshed = await createClaudeSubscriptionOAuth({
      fetch: async (input, init) => {
        refreshUrl = input instanceof Request ? input.url : input.toString();
        refreshBody = JSON.parse(String(init?.body as string)) as Record<string, string>;
        s.tokenHeaders.push(new Headers(init?.headers));
        return Response.json({
          access_token: "at2",
          refresh_token: "rt2",
          expires_in: 60,
          account: { uuid: "u1", email_address: "a@b.c" },
          organization: { uuid: "o-other", name: "Other" },
        });
      },
    }).refresh(pinned);
    const sent = s.tokenHeaders[1]!;
    expect(refreshUrl).toBe(TOKEN_URL);
    expect(refreshBody).not.toHaveProperty("scope");
    expect(sent.get("accept")).toBe("application/json");
    expect(sent.get("user-agent")).toBeNull();
    expect(sent.get("anthropic-beta")).toBeNull();
    expect(refreshed.extra).toMatchObject({
      organization_uuid: "o-login",
      organization_name: "Login Org",
    });
    // Only the sign-in asked the bootstrap; a refresh that has the identity makes no such call.
    expect(s.bootstraps).toEqual(["Bearer at"]);
    expect(s.tokenHeaders).toHaveLength(2);
  });
});

describe("xxhash64", () => {
  it("matches the reference vectors, on every code path (empty, bytes, 4, 8, 32-byte stripes)", () => {
    const hash = (text: string, seed = 0n) =>
      xxhash64(new TextEncoder().encode(text), seed).toString(16);
    expect(hash("")).toBe("ef46db3751d8e999");
    expect(hash("a")).toBe("d24ec4f1a98c6e5b");
    expect(hash("abc")).toBe("44bc2cf5ad770999");
    expect(hash("Nobody inspects the spammish repetition")).toBe("fbcea83c8a378bf1");
  });
});
describe("model scopes and rate-limit headers", () => {
  const unified = (fields: Record<string, string>) =>
    new Headers(
      Object.fromEntries(
        Object.entries(fields).map(([k, v]) => [`anthropic-ratelimit-unified-${k}`, v]),
      ),
    );

  it("gives Opus, Sonnet, Fable and Mythos a scope of their own, and Fable and Mythos a local one", () => {
    expect(modelScope("claude-opus-4-8")).toEqual({ name: "opus", local: false });
    expect(modelScope("claude-sonnet-5-5")).toEqual({ name: "sonnet", local: false });
    expect(modelScope("claude-fable-1")).toEqual({ name: "fable", local: true });
    expect(modelScope("claude-mythos-1")).toEqual({ name: "mythos", local: true });
    expect(modelScope("claude-haiku-4-5")).toBeUndefined();
  });

  it("reads utilization (a fraction) and reset (epoch seconds) of each unified window", () => {
    const quota = parseRateLimitHeaders(
      unified({
        "5h-utilization": "0.25",
        "5h-reset": "1800000000",
        "7d-utilization": "1",
        "7d-reset": "1800100000",
        "7d_oi-utilization": "0.5",
      }),
    );
    expect(quota).toEqual({
      windows: [
        { label: "5h", usedPercent: 25, resetsAt: 1_800_000_000_000 },
        { label: "Weekly", usedPercent: 100, resetsAt: 1_800_100_000_000 },
        { label: "Fable weekly", usedPercent: 50, resetsAt: null, scope: "fable" },
        { label: "Mythos weekly", usedPercent: 50, resetsAt: null, scope: "mythos" },
      ],
      credits: null,
      exhausted: true,
      resetsAt: 1_800_100_000_000,
    });
    expect(parseRateLimitHeaders(unified({ "5h-reset": "1800000000" }))).toBeNull();
    expect(parseRateLimitHeaders(new Headers())).toBeNull();
  });

  it("parks the account from the headers of a successful answer, before any usage probe", async () => {
    const s = await setup();
    await s.login();
    const resetsAt = Math.floor(s.h.clock.now / 1000) + 3600;
    const answer = anthropicMessage([{ type: "text", text: "hi" }]);
    answer.headers.set("anthropic-ratelimit-unified-5h-utilization", "1");
    answer.headers.set("anthropic-ratelimit-unified-5h-reset", String(resetsAt));
    s.claude.replies.push(answer);

    expect((await chat(s, {})).status).toBe(200);
    expect((await chat(s, {})).status).toBe(503);
    expect(s.claude.messages()).toHaveLength(1);
    const [cred] = (await s.h.admin("GET", "/providers/sub/credentials")).json.data;
    expect(cred.cooldown_until).toBe(resetsAt * 1000);
  });

  it("cools a Fable 429 for Fable only, but takes an Opus 429 to be shared", async () => {
    const s = await setup();
    await s.login();
    const limited = () =>
      Response.json({ type: "error", error: { type: "rate_limit_error" } }, { status: 429 });
    const fable = { model: "sub/claude-fable-1" };
    const opus = { model: "sub/claude-opus-4-8" };

    s.claude.replies.push(limited());
    expect((await chat(s, fable)).status).toBe(502);
    expect((await chat(s, {})).status).toBe(200); // Sonnet still served
    expect((await chat(s, opus)).status).toBe(200);
    expect((await chat(s, fable)).status).toBe(503); // not sent: the scope is cooling down
    expect(s.claude.messages()).toHaveLength(3);

    s.claude.replies.push(limited());
    expect((await chat(s, opus)).status).toBe(502);
    expect((await chat(s, {})).status).toBe(503); // the whole account is cooling down
  });

  it("heals a scope's 429 cooldown from a reading that declares the 5-hour gate inactive", async () => {
    const s = await setup();
    await s.login();
    const fable = { model: "sub/claude-fable-1" };
    // The reading the 429's own probe picks up: usage-shaped, but no 5-hour window and no Fable row.
    s.claude.usage.push(Response.json({ seven_day: { utilization: 20, resets_at: null } }));
    s.claude.replies.push(
      Response.json({ type: "error", error: { type: "rate_limit_error" } }, { status: 429 }),
    );
    expect((await chat(s, fable)).status).toBe(502);
    expect((await chat(s, fable)).status).toBe(503); // the scope is cooling down
    const [cred] = (await s.h.admin("GET", "/providers/sub/credentials")).json.data;

    // Let the probe the 429 kicked off settle before queuing the reading it should carry.
    await s.h.services.quota.get(cred.id);
    // An account with no running 5-hour window: `five_hour: null` and no `session` row in `limits[]`.
    // That gate is accounted for, so the reading is complete and can lift the scope's cooldown.
    s.claude.usage.push(
      Response.json({
        five_hour: null,
        seven_day: { utilization: 20, resets_at: null },
        limits: [
          { kind: "weekly_all", percent: 20, resets_at: null },
          {
            kind: "weekly_scoped",
            percent: 81,
            resets_at: null,
            scope: { model: { display_name: "Fable" } },
          },
        ],
      }),
    );
    expect(await s.h.services.quota.get(cred.id, { maxAgeMs: 0 })).toMatchObject({
      ok: true,
      quota: { complete: true },
    });
    expect((await chat(s, fable)).status).toBe(200);
    expect(s.claude.messages()).toHaveLength(2);
  });

  it("judges Fable and Mythos by the one scoped weekly row, labelled Fable", async () => {
    const s = await setup();
    await s.login();
    const resetsAt = new Date(s.h.clock.now + 2 * HOUR).toISOString();
    s.claude.usage.push(
      Response.json({
        five_hour: { utilization: 10, resets_at: null },
        seven_day: { utilization: 20, resets_at: null },
        limits: [
          {
            kind: "weekly_scoped",
            percent: 100,
            resets_at: resetsAt,
            scope: { model: { display_name: "Fable" } },
          },
        ],
      }),
    );
    const [cred] = (await s.h.admin("GET", "/providers/sub/credentials")).json.data;
    const status = await s.h.services.quota.get(cred.id, { maxAgeMs: 0 });
    expect(status).toMatchObject({ ok: true });
    expect((status as { quota: { windows: unknown[] } }).quota.windows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "Fable weekly", scope: "fable", usedPercent: 100 }),
        expect.objectContaining({ label: "Mythos weekly", scope: "mythos", usedPercent: 100 }),
      ]),
    );

    expect((await chat(s, { model: "sub/claude-mythos-1" })).status).toBe(503);
    expect((await chat(s, { model: "sub/claude-fable-1" })).status).toBe(503);
    expect(s.claude.messages()).toHaveLength(0);
    expect((await chat(s, {})).status).toBe(200);
  });

  it("parks a family whose weekly window is spent, but not the account", async () => {
    const s = await setup();
    await s.login();
    const resetsAt = new Date(s.h.clock.now + 2 * HOUR).toISOString();
    s.claude.usage.push(
      Response.json({
        five_hour: { utilization: 10, resets_at: null },
        seven_day: { utilization: 20, resets_at: null },
        seven_day_opus: { utilization: 100, resets_at: resetsAt },
      }),
    );
    const [cred] = (await s.h.admin("GET", "/providers/sub/credentials")).json.data;
    await s.h.admin("GET", `/credentials/${cred.id}/quota`);

    expect((await chat(s, { model: "sub/claude-opus-4-8" })).status).toBe(503);
    expect(s.claude.messages()).toHaveLength(0);
    expect((await chat(s, {})).status).toBe(200);
  });
});
