// An OpenAI-style chat-completions vendor: the client's request, rewritten to what that vendor takes.
import { isRecord } from "../anthropic/json.ts";
import type { ProviderAdapter } from "../adapter.ts";
import { openAiCompat } from "../openai-compat.ts";
import {
  headerSafe,
  mapMessages,
  readReasoning,
  stripCacheControl,
  type Body,
  type Reasoning,
} from "./compat.ts";

export interface ChatVendor {
  type: string;
  label: string;
  baseUrl: string;
  /** The output-cap field the vendor takes; a client's other spelling is renamed to it. */
  maxTokensField: "max_tokens" | "max_completion_tokens";
  /** Whether the `developer` role is understood; otherwise it is sent as `system`. */
  developerRole?: boolean;
  /** Whether `store` is understood. */
  store?: boolean;
  /** Whether `prompt_cache_key` is understood. */
  promptCacheKey?: boolean;
  /** Whether `top_k` is understood. */
  topK?: boolean;
  /** Whether Anthropic `cache_control` marks are passed on. */
  cacheControl?: boolean;
  /**
   * Earlier reasoning on assistant messages: `keep` it, `drop` it (the vendor refuses unknown message
   * fields), or `require` it (the vendor refuses a thinking turn replayed without it).
   */
  replay: (model: string) => "keep" | "drop" | "require";
  /** Writes the client's reasoning request in the vendor's fields. `thinking` and `reasoning_effort` are already removed. */
  reasoning: (body: Body, asked: Reasoning, model: string) => void;
  /** Last changes to the body. */
  finish?: (body: Body, context: { model: string; sessionId?: string; stream: boolean }) => void;
  headers?: Readonly<Record<string, string>>;
  /** Headers that keep one conversation on one backend, for its prompt cache. */
  sessionHeaders?: (sessionId: string) => Record<string, string>;
  /** Rewrites a successful answer that is not quite in OpenAI's shape. */
  answer?: (res: Response, stream: boolean) => Promise<Response>;
}

function rewrite(vendor: ChatVendor, source: Body, sessionId: string | undefined, stream: boolean) {
  const body: Body = { ...source };
  const model = String(body.model);
  const asked = readReasoning(body);
  delete body.thinking;
  delete body.reasoning_effort;

  const other = vendor.maxTokensField === "max_tokens" ? "max_completion_tokens" : "max_tokens";
  if (body[other] !== undefined) {
    body[vendor.maxTokensField] ??= body[other];
    delete body[other];
  }
  if (!vendor.store) delete body.store;
  if (!vendor.promptCacheKey) delete body.prompt_cache_key;
  if (!vendor.topK) delete body.top_k;

  const replay = vendor.replay(model);
  mapMessages(body, (message) => {
    if (!vendor.developerRole && message.role === "developer") message.role = "system";
    if (message.role !== "assistant") return message;
    // Signed Anthropic blocks mean nothing to another vendor.
    delete message.thinking_blocks;
    if (replay === "drop") {
      delete message.reasoning_content;
      delete message.reasoning;
      delete message.reasoning_details;
    } else if (replay === "require" && asked?.on !== false) {
      message.reasoning_content ??= typeof message.reasoning === "string" ? message.reasoning : "";
    }
    return message;
  });
  if (!vendor.cacheControl) stripCacheControl(body);

  vendor.reasoning(body, asked, model);
  vendor.finish?.(body, { model, sessionId, stream });
  return body;
}

export function createChatAdapter(vendor: ChatVendor): ProviderAdapter {
  return {
    type: vendor.type,
    label: vendor.label,
    defaultBaseUrl: vendor.baseUrl,
    listModels: openAiCompat.listModels?.bind(openAiCompat),
    async call({ baseUrl, token, headers, body, stream, sessionId, signal }) {
      const session = sessionId ?? (isRecord(body) ? body.prompt_cache_key : undefined);
      const id = typeof session === "string" && session ? session : undefined;
      const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
          ...vendor.headers,
          ...(id && vendor.sessionHeaders?.(headerSafe(id))),
          ...headers,
        },
        body: JSON.stringify(rewrite(vendor, body, id, stream)),
        signal,
      });
      return res.ok && vendor.answer ? vendor.answer(res, stream) : res;
    },
  };
}
