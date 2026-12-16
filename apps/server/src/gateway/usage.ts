import type { Usage } from "../pricing/types.ts";

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * Reads an OpenAI-style `usage` object. Cache/reasoning counts come from `*_tokens_details`;
 * `prompt_cache_hit_tokens` (DeepSeek) and a top-level
 * `cached_tokens` (Moonshot) are accepted as cached-token fallbacks.
 */
export function parseOpenAiUsage(raw: unknown): Usage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const u = raw as Record<string, unknown>;
  if (typeof u.prompt_tokens !== "number" && typeof u.completion_tokens !== "number") return null;
  const prompt = (u.prompt_tokens_details ?? {}) as Record<string, unknown>;
  const completion = (u.completion_tokens_details ?? {}) as Record<string, unknown>;
  return {
    promptTokens: num(u.prompt_tokens),
    completionTokens: num(u.completion_tokens),
    cachedTokens:
      num(prompt.cached_tokens) || num(u.prompt_cache_hit_tokens) || num(u.cached_tokens),
    cacheWriteTokens: num(prompt.cache_write_tokens),
    reasoningTokens: num(completion.reasoning_tokens) || num(u.reasoning_tokens),
  };
}

export type StreamEnd = "ok" | "aborted" | "error";

/** A choice's `finish_reason` that is set. The same text inside model output arrives escaped. */
const FINISH_REASON = /"finish_reason"\s*:\s*"/;

/**
 * Passes SSE bytes through untouched while watching for the `usage` chunk. `onFinish` fires exactly
 * once: after the last byte (`ok`), when the client cancels (`aborted`) or when upstream errors.
 *
 * Plenty of clients hang up as soon as the answer is complete, before upstream closes the
 * connection, so cancelling or erroring after that point is still `ok`. Complete means `[DONE]`, or
 * both a `finish_reason` and the usage: some upstreams send running usage on every chunk.
 */
export function tapStream(
  body: ReadableStream<Uint8Array>,
  onFinish: (result: { usage: Usage | null; end: StreamEnd; error?: string }) => void,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let usage: Usage | null = null;
  let finished = false;
  let stopped = false;
  let done = false;

  const finish = (end: StreamEnd, error?: string) => {
    if (finished) return;
    finished = true;
    if (done || (stopped && usage !== null)) onFinish({ usage, end: "ok" });
    else onFinish({ usage, end, error });
  };

  const scan = (text: string) => {
    pending += text;
    let nl: number;
    while ((nl = pending.indexOf("\n")) >= 0) {
      const line = pending.slice(0, nl).trimEnd();
      pending = pending.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") done = true;
      else if (FINISH_REASON.test(data)) stopped = true;
      if (!data || done || !data.includes('"usage"')) continue;
      try {
        const parsed = parseOpenAiUsage((JSON.parse(data) as { usage?: unknown }).usage);
        if (parsed) usage = parsed;
      } catch {
        // A malformed chunk must never break the passthrough.
      }
    }
  };

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done: ended, value } = await reader.read();
        if (ended) {
          scan(decoder.decode());
          finish("ok");
          controller.close();
          return;
        }
        scan(decoder.decode(value, { stream: true }));
        controller.enqueue(value);
      } catch (error) {
        finish("error", (error as Error).message);
        controller.error(error);
      }
    },
    cancel(reason) {
      finish("aborted");
      return reader.cancel(reason);
    },
  });
}
