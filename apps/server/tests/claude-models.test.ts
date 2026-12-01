import { describe, expect, it } from "vite-plus/test";
import { ADAPTERS, type ProviderAdapter } from "../src/providers/adapter.ts";
import { claudeModelId, resolveClaudeModel } from "../src/gateway/claude-models.ts";
import { createHarness, readJson } from "./harness.ts";

describe("pp-claude- ids", () => {
  it("round-trips provider/model pairs, including slashes, tildes and double dashes in the model", () => {
    for (const [provider, model] of [
      ["acme", "gpt-x"],
      ["openrouter", "deepseek/deepseek-v4"],
      ["openrouter", "anthropic/claude-opus-4-8"],
      ["acme", "a~b/c~sd"],
      ["acme", "m--x"],
    ] as const) {
      const id = claudeModelId(provider, model)!;
      expect(id).toMatch(/^pp-claude-/);
      expect(id).not.toContain("/");
      expect(resolveClaudeModel(id)).toBe(`${provider}/${model}`);
    }
  });

  it("does not spell a provider whose id contains --, and leaves other names alone", () => {
    expect(claudeModelId("a--b", "m")).toBeNull();
    expect(resolveClaudeModel("acme/gpt-x")).toBe("acme/gpt-x");
    expect(resolveClaudeModel("smart")).toBe("smart");
    expect(resolveClaudeModel("pp-claude-nodash")).toBe("pp-claude-nodash");
  });

  it("drops the context-variant marker Claude Code appends", () => {
    expect(resolveClaudeModel("pp-claude-acme--gpt-x[1m]")).toBe("acme/gpt-x");
    expect(resolveClaudeModel("acme/gpt-x[1M]")).toBe("acme/gpt-x");
  });
});

describe("Claude Code against the router", () => {
  const fixed: ProviderAdapter = {
    ...ADAPTERS["openai-compat"]!,
    type: "fixed",
    staticModels: [{ id: "deepseek/deepseek-v4", name: "DeepSeek V4" }],
  };

  it("lists models for the Anthropic SDK under pp-claude- ids, and only those the key may use", async () => {
    const h = createHarness({}, { adapters: { ...ADAPTERS, fixed } });
    await h.admin("POST", "/providers", { id: "or", type: "fixed", base_url: "http://x.test/v1" });
    await h.admin("PUT", "/aliases/smart", {
      targets: [{ provider: "or", model: "deepseek/deepseek-v4" }],
    });
    const key = await h.newKey();
    const narrow = await h.newKey({ allowed_models: ["smart"] });
    const list = (secret: string, headers: Record<string, string>) =>
      h.services.app.request("/v1/models", {
        headers: { authorization: `Bearer ${secret}`, ...headers },
      });

    const body = await readJson(await list(key.secret, { "anthropic-version": "2023-06-01" }));
    expect(body.data).toEqual([
      { type: "model", id: "smart", display_name: "DeepSeek V4" },
      {
        type: "model",
        id: "pp-claude-or--deepseek~sdeepseek-v4",
        display_name: "DeepSeek V4 (or)",
      },
    ]);
    expect(body).toMatchObject({ has_more: false, first_id: "smart" });

    const only = await readJson(await list(narrow.secret, { "anthropic-version": "2023-06-01" }));
    expect(only.data.map((m: any) => m.id)).toEqual(["smart"]);

    // Without the Anthropic header the OpenAI listing is unchanged.
    const openai = await readJson(await list(key.secret, {}));
    expect(openai.object).toBe("list");
    expect(openai.data.map((m: any) => m.id)).toEqual(["smart", "or/deepseek/deepseek-v4"]);
  });
});
