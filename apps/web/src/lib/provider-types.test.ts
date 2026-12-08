import { describe, expect, it } from "vite-plus/test";
import type { ProviderType } from "@/api/types";
import { groupProviderTypes, searchProviderTypes } from "./provider-types";

const type = (id: string, label: string, url: string | null, oauth = false): ProviderType => ({
  type: id,
  label,
  default_base_url: url,
  oauth: oauth ? { label: "Sign in" } : null,
  models: "fetch",
  quota: false,
});

const types = [
  type("openai-compat", "OpenAI-compatible API", null),
  type("kiro", "Kiro", "https://kiro.example", true),
  type("zai", "Z.AI (GLM Coding Plan)", "https://api.z.ai/api/coding/paas/v4"),
  type("google", "Google Gemini", "https://generativelanguage.googleapis.com/v1beta/openai"),
  type("anthropic", "Anthropic API", "https://api.anthropic.com/v1"),
];

const ids = (found: ProviderType[]) => found.map((t) => t.type);

describe("provider type picker", () => {
  it("matches every word against label, id, URL and keywords", () => {
    expect(ids(searchProviderTypes(types, "  GLM coding "))).toEqual(["zai"]);
    expect(ids(searchProviderTypes(types, "googleapis"))).toEqual(["google"]);
    expect(ids(searchProviderTypes(types, "claude"))).toEqual(["anthropic"]);
    expect(ids(searchProviderTypes(types, "ollama"))).toEqual(["openai-compat"]);
    expect(searchProviderTypes(types, "")).toHaveLength(types.length);
    expect(searchProviderTypes(types, "nothing")).toEqual([]);
  });

  it("groups custom, account and API-key types, dropping empty groups", () => {
    expect(groupProviderTypes(types).map((g) => ids(g.types))).toEqual([
      ["openai-compat"],
      ["kiro"],
      ["anthropic", "google", "zai"],
    ]);
    expect(groupProviderTypes(types.slice(0, 1))).toHaveLength(1);
  });
});
