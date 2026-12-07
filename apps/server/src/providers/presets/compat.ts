// Request rules shared by the vendor presets, partly adapted from earendil-works/pi
// (MIT; `packages/ai`: `api/openai-completions.ts` `detectCompat` and `catalog/providers/*`).
import { createHash } from "node:crypto";
import { isRecord } from "../anthropic/json.ts";

export type Body = Record<string, unknown>;

/** What the client asked of the model's reasoning; undefined leaves the vendor's default alone. */
export type Reasoning = { on: false } | { on: true; effort?: string } | undefined;

export function readReasoning(body: Body): Reasoning {
  const type = isRecord(body.thinking) ? body.thinking.type : undefined;
  const effort = typeof body.reasoning_effort === "string" ? body.reasoning_effort : undefined;
  if (effort === "none" || type === "disabled") return { on: false };
  if (effort) return { on: true, effort };
  if (type === "enabled" || type === "adaptive") return { on: true };
  return undefined;
}

/** For vendors whose effort scale stops at `high`. */
export const upToHigh = (effort: string) =>
  effort === "xhigh" || effort === "max" ? "high" : effort;

/** Maps over the messages that are objects, keeping anything else for the upstream to refuse. */
export function mapMessages(body: Body, map: (message: Body) => Body): void {
  if (Array.isArray(body.messages)) {
    body.messages = body.messages.map((m: unknown) => (isRecord(m) ? map({ ...m }) : m));
  }
}

function withoutCacheControl(value: unknown): unknown {
  if (!isRecord(value) || !("cache_control" in value)) return value;
  const { cache_control: _, ...rest } = value;
  return rest;
}

/** Drops the Anthropic prompt-cache marks from messages, content parts and tools. */
export function stripCacheControl(body: Body): void {
  mapMessages(body, (message) => {
    if (Array.isArray(message.content)) message.content = message.content.map(withoutCacheControl);
    return withoutCacheControl(message) as Body;
  });
  if (Array.isArray(body.tools)) body.tools = body.tools.map(withoutCacheControl);
}

const EPHEMERAL = { type: "ephemeral" };

/** Marks the last text of a message as a cache breakpoint; false when it has no text to mark. */
function markText(message: Body): boolean {
  const { content } = message;
  if (typeof content === "string") {
    if (!content) return false;
    message.content = [{ type: "text", text: content, cache_control: EPHEMERAL }];
    return true;
  }
  if (!Array.isArray(content)) return false;
  const at = content.findLastIndex((p) => isRecord(p) && p.type === "text" && p.text);
  if (at < 0) return false;
  message.content = content.with(at, { ...(content[at] as Body), cache_control: EPHEMERAL });
  return true;
}

/**
 * Anthropic-style breakpoints on the system prompt, the last tool and the last message with text, for
 * a client that set none of its own.
 */
export function addCacheControl(body: Body): void {
  if (JSON.stringify([body.messages, body.tools]).includes('"cache_control"')) return;
  if (!Array.isArray(body.messages)) return;
  const messages = body.messages.map((m: unknown) => (isRecord(m) ? { ...m } : m));
  const system = messages.find(
    (m): m is Body => isRecord(m) && (m.role === "system" || m.role === "developer"),
  );
  if (system) markText(system);
  for (let i = messages.length - 1; i >= 0; i--) {
    const m: unknown = messages[i];
    if (isRecord(m) && m !== system && markText(m)) break;
  }
  body.messages = messages;
  if (Array.isArray(body.tools) && body.tools.length > 0) {
    const last: unknown = body.tools.at(-1);
    if (isRecord(last)) body.tools = body.tools.with(-1, { ...last, cache_control: EPHEMERAL });
  }
}

/** A header carries only visible ASCII: any other session id is sent as its digest. */
export const headerSafe = (id: string) =>
  /^[\x21-\x7e]{1,256}$/.test(id) ? id : createHash("sha256").update(id).digest("hex");

/** OpenAI's `prompt_cache_key` limit. */
export const cacheKey = (id: string) => Array.from(id).slice(0, 64).join("");
