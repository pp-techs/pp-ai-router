import type { ProviderAdapter } from "./adapter.ts";
import { httpError, parseOpenAiModels } from "./model-list.ts";

/**
 * `thinking.type` values only Anthropic defines. `POST /v1/messages` forwards the client's `thinking` as-is so
 * the Anthropic adapters can read it, but an OpenAI-style upstream that knows `thinking` (DeepSeek, Ark, ...)
 * answers 400 `invalid value adaptive`. The effort the client asked for travels as `reasoning_effort` already.
 */
const ANTHROPIC_ONLY_THINKING = new Set(["adaptive", "between_tools"]);

function upstreamBody(body: Record<string, unknown>): Record<string, unknown> {
  const { thinking, ...rest } = body;
  const type =
    typeof thinking === "object" && thinking !== null
      ? (thinking as { type?: unknown }).type
      : undefined;
  return typeof type === "string" && ANTHROPIC_ONLY_THINKING.has(type) ? rest : body;
}

/** Any endpoint that speaks OpenAI `/chat/completions` (OpenAI, OpenRouter, Groq, DeepSeek, vLLM, Ollama, ...). */
export const openAiCompat: ProviderAdapter = {
  type: "openai-compat",
  label: "OpenAI-compatible API",
  defaultBaseUrl: null,
  call({ baseUrl, token, headers, body, signal }) {
    return fetch(`${baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
        ...headers,
      },
      body: JSON.stringify(upstreamBody(body)),
      signal,
    });
  },
  async listModels({ baseUrl, token, headers, signal }) {
    const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/models`, {
      headers: { accept: "application/json", authorization: `Bearer ${token}`, ...headers },
      signal,
    });
    if (!res.ok) throw await httpError("GET /models", res);
    return parseOpenAiModels(await res.json());
  },
};
