import { describeError } from "./trace.ts";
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
 * connection, so leaving after that point is still `ok`. Complete means `[DONE]`, or the usage plus a
 * `finish_reason` for each of the `choices` asked for: some upstreams send running usage on every
 * chunk. An upstream that breaks while the client still waits is an `error` either way.
 */
export function tapStream(
  body: ReadableStream<Uint8Array>,
  onFinish: (result: { usage: Usage | null; end: StreamEnd; error?: string }) => void,
  { choices = 1, clientLeft = () => false }: { choices?: number; clientLeft?: () => boolean } = {},
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let usage: Usage | null = null;
  let finished = false;
  const stopped = new Set<unknown>();
  let done = false;

  const finish = (end: StreamEnd, error?: string) => {
    if (finished) return;
    finished = true;
    onFinish({ usage, end, error });
  };

  const hungUp = () =>
    finish(done || (stopped.size >= choices && usage !== null) ? "ok" : "aborted");

  const scan = (text: string) => {
    pending += text;
    let nl: number;
    while ((nl = pending.indexOf("\n")) >= 0) {
      const line = pending.slice(0, nl).trimEnd();
      pending = pending.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") done = true;
      const stops = FINISH_REASON.test(data);
      if (!stops && !data.includes('"usage"')) continue;
      try {
        const chunk = JSON.parse(data) as {
          usage?: unknown;
          choices?: { index?: number; finish_reason?: unknown }[];
        };
        usage = parseOpenAiUsage(chunk.usage) ?? usage;
        if (stops) {
          for (const choice of chunk.choices ?? []) {
            if (choice.finish_reason) stopped.add(choice.index ?? 0);
          }
        }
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
        // A client that leaves also aborts the upstream fetch, which surfaces here as a read error.
        if (clientLeft()) hungUp();
        else finish("error", describeError(error));
        controller.error(error);
      }
    },
    cancel(reason) {
      hungUp();
      return reader.cancel(reason);
    },
  });
}
