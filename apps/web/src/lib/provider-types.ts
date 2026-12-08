import type { ProviderType } from "@/api/types";

/** Extra words people search for that a type's label, id and URL do not carry. */
const KEYWORDS: Record<string, string> = {
  anthropic: "claude",
  "chatgpt-subscription": "openai codex gpt",
  google: "gemini",
  moonshotai: "kimi",
  "openai-compat": "custom self-hosted ollama vllm litellm lm studio",
};

/** Types matching every word of `query`, in the label, type id, base URL or keywords. */
export function searchProviderTypes(types: readonly ProviderType[], query: string): ProviderType[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return types.filter((t) => {
    const text = [t.label, t.type, t.default_base_url, KEYWORDS[t.type]].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** The picker's sections: the custom endpoint, the account logins, then vendors by name. */
export function groupProviderTypes(types: readonly ProviderType[]) {
  const byLabel = (a: ProviderType, b: ProviderType) => a.label.localeCompare(b.label);
  return [
    { title: "Custom endpoint", types: types.filter((t) => t.default_base_url === null) },
    { title: "Sign in with an account", types: types.filter((t) => t.oauth).sort(byLabel) },
    {
      title: "API key",
      types: types.filter((t) => !t.oauth && t.default_base_url !== null).sort(byLabel),
    },
  ].filter((group) => group.types.length > 0);
}
