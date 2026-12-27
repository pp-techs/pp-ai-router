// Adapted from can1357/oh-my-pi (MIT) and lidge-jun/opencodex (MIT): packages/ai/src/providers/{anthropic,anthropic-identity}.ts,
// catalog provider-models/openai-compat.ts (model discovery headers); opencodex src/adapters/anthropic.ts.
import type { PreparedRequest } from "../anthropic.ts";
import type { OpenAIChunk } from "../chunks.ts";
import { isRecord } from "../anthropic/json.ts";
import {
  ACCOUNT_BETAS,
  ACCOUNT_UUID_KEY,
  BUILTIN_TOOLS,
  CLAUDE_CODE_HEADERS,
  SYSTEM_INSTRUCTION,
  TOOL_PREFIX,
} from "./constants.ts";
import { CACHE_DIAGNOSIS_BETA, claudeCodeBetas, refusedBetas } from "./betas.ts";
import { billingHeader, cliUserAgent, metadataUserId, sessionId, signBody } from "./identity.ts";
import { resolveTurn, turnBillingFields, turnHeaders } from "./turn.ts";

/** The most `cache_control` breakpoints one Messages request may carry. */
const MAX_CACHE_BREAKPOINTS = 4;

/**
 * Credential headers. Account routes (model discovery) carry omp's discovery headers; a Messages request
 * carries the Claude Code client fingerprint instead (its `anthropic-beta` comes from the prepared request).
 */
export function subscriptionHeaders(
  token: string,
  purpose: "models" | "messages",
): Record<string, string> {
  if (purpose === "models") {
    return {
      accept: "application/json",
      authorization: `Bearer ${token}`,
      "anthropic-beta": ACCOUNT_BETAS,
      "anthropic-dangerous-direct-browser-access": "true",
    };
  }
  return {
    authorization: `Bearer ${token}`,
    "user-agent": cliUserAgent(),
    ...CLAUDE_CODE_HEADERS,
    // The SDK asks for JSON even when the body asks for a stream.
    accept: "application/json",
    "accept-encoding": "gzip, deflate, br, zstd",
    connection: "keep-alive",
  };
}

const toWire = (name: string) =>
  Object.hasOwn(BUILTIN_TOOLS, name.toLowerCase()) ? name : TOOL_PREFIX + name;
const fromWire = (name: string) =>
  name.startsWith(TOOL_PREFIX) ? name.slice(TOOL_PREFIX.length) : name;

/** The same shallow copy with `name` renamed, for any record that has one. */
const renamed = <T>(value: T): T =>
  isRecord(value) && typeof value.name === "string"
    ? ({ ...value, name: toWire(value.name) } as T)
    : value;

/** Text of the first user turn that has any, as Claude Code fingerprints it ("" when that turn is an image). */
function firstUserText(messages: unknown): string {
  for (const message of Array.isArray(messages) ? messages : []) {
    if (!isRecord(message) || message.role !== "user") continue;
    const { content } = message;
    if (typeof content === "string") {
      if (content.trim()) return content;
      continue;
    }
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (
        isRecord(block) &&
        block.type === "text" &&
        typeof block.text === "string" &&
        block.text.trim()
      ) {
        return block.text;
      }
    }
    if (content.some((block) => isRecord(block) && block.type === "image")) return "";
  }
  return "";
}

/** `cache_control` breakpoints the translated request already carries (system, tools and message blocks). */
function cacheBreakpoints(payload: Record<string, unknown>, ttl?: string): number {
  const blocks = [
    ...(Array.isArray(payload.system) ? payload.system : []),
    ...(Array.isArray(payload.tools) ? payload.tools : []),
    ...(Array.isArray(payload.messages)
      ? payload.messages.flatMap((m) => (isRecord(m) && Array.isArray(m.content) ? m.content : []))
      : []),
  ];
  return blocks.filter((block) => {
    if (!isRecord(block) || block.cache_control === undefined) return false;
    return !ttl || (isRecord(block.cache_control) && block.cache_control.ttl === ttl);
  }).length;
}

const isThinking = (config: unknown) =>
  isRecord(config) && (config.type === "enabled" || config.type === "adaptive");

/** The attribution line a Claude Code client puts at the start of its system prompt. */
const CLIENT_BILLING_LINE = /^x-anthropic-billing-header:[^\n]*\n*/;

/**
 * The client's system blocks without the attribution block and identity of its own, which a Claude Code
 * client sends and the router replaces with its own. Left in, the client's attribution would no longer be
 * the first block, so Anthropic would not strip it and it would become part of the prompt-cache key. A
 * `system` the translation joined into one string loses the same two leading parts.
 */
function withoutClientIdentity(blocks: unknown[]): unknown[] {
  return blocks.flatMap((block) => {
    if (!isRecord(block) || typeof block.text !== "string") return [block];
    let text = block.text.replace(CLIENT_BILLING_LINE, "");
    if (text === SYSTEM_INSTRUCTION) text = "";
    else if (text.startsWith(`${SYSTEM_INSTRUCTION}\n\n`))
      text = text.slice(SYSTEM_INSTRUCTION.length + 2);
    if (text === block.text) return [block];
    return text ? [{ ...block, text }] : [];
  });
}

/** Content blocks a breakpoint may not sit on. */
const UNCACHEABLE: Readonly<Record<string, true>> = { thinking: true, redacted_thinking: true };

/** Whether `message` has a block that can carry a breakpoint. */
const isCacheable = (message: unknown) =>
  isRecord(message) &&
  (typeof message.content === "string" ||
    (Array.isArray(message.content) &&
      message.content.some((b) => isRecord(b) && !UNCACHEABLE[String(b.type)])));

/** `message` with a breakpoint on its last cacheable block; unchanged when it has none. */
function withBreakpoint(message: unknown, cacheControl: unknown): unknown {
  if (!isRecord(message)) return message;
  const content =
    typeof message.content === "string"
      ? [{ type: "text", text: message.content }]
      : message.content;
  if (!Array.isArray(content)) return message;
  const at = content.findLastIndex((b) => isRecord(b) && !UNCACHEABLE[String(b.type)]);
  if (at === -1) return message;
  return {
    ...message,
    content: content.map((b, i) => (i === at ? { ...b, cache_control: cacheControl } : b)),
  };
}

/**
 * Breakpoints for a client that set none (an OpenAI-style client cannot), as oh-my-pi places them: the end
 * of the system prompt and the two newest messages that can carry one (a reasoning-only reply cannot), which with the identity block's make the four allowed.
 * Without them everything after the identity is billed as new input on every turn. The messages of a
 * one-off request (no history, tools or thinking) are left alone: nothing would read that cache back, and a
 * 1-hour write costs more than plain input.
 */
function addBreakpoints(
  system: unknown[],
  messages: unknown,
  agent: boolean,
): { system: unknown[]; messages: unknown } {
  const cacheControl = { type: "ephemeral", ttl: "1h" };
  const marked = system.map((block, i) =>
    i === system.length - 1 && isRecord(block) ? { ...block, cache_control: cacheControl } : block,
  );
  if (!Array.isArray(messages)) return { system: marked, messages };
  const continues = agent || messages.some((m) => isRecord(m) && m.role === "assistant");
  if (!continues) return { system: marked, messages };
  const newest = new Set(messages.filter(isCacheable).slice(-2));
  return {
    system: marked,
    messages: messages.map((message) =>
      newest.has(message) ? withBreakpoint(message, cacheControl) : message,
    ),
  };
}

/** True for api.anthropic.com (an unset base URL is the default, which is official). */
function isOfficialApi(baseUrl: string | undefined): boolean {
  if (baseUrl === undefined) return true;
  try {
    return new URL(baseUrl).hostname === "api.anthropic.com";
  } catch {
    return false;
  }
}

/**
 * A subscription request is a Claude Code request: a billing block (CLI version, fingerprint, signed
 * `cch`) and the Claude Code identity as the first two system blocks, wire-safe tool names everywhere
 * a tool is named (definitions, `tool_choice` and the tool calls of the history), the session and device
 * in `metadata.user_id`, and the betas and per-request attribution of the CLI. A client's own attribution
 * and identity blocks are replaced, and a client that set no cache breakpoint gets them.
 */
export function prepareSubscriptionRequest(
  payload: Record<string, unknown>,
  {
    token,
    meta,
    baseUrl,
  }: { token: string; meta: Readonly<Record<string, string>>; baseUrl?: string },
): PreparedRequest {
  const { system, tools, tool_choice: toolChoice, messages } = payload;
  const clientSystem = [
    ...(typeof system === "string" ? [{ type: "text", text: system }] : []),
    ...(Array.isArray(system) ? system : []),
  ];
  const userSystem = withoutClientIdentity(clientSystem);
  const text = firstUserText(messages);
  const accountUuid = meta[ACCOUNT_UUID_KEY];
  const session = sessionId(accountUuid ?? token, text);

  const identity: Record<string, unknown> = { type: "text", text: SYSTEM_INSTRUCTION };
  if (cacheBreakpoints({ ...payload, system: userSystem }) < MAX_CACHE_BREAKPOINTS) {
    // omp's OAuth default is a 1h breakpoint (Claude Code's own policy). The API refuses a 1h breakpoint
    // that follows a shorter one, and tools come before the system prompt: a client that cached a tool
    // keeps the default 5-minute lifetime.
    const toolCached = Array.isArray(tools) && tools.some((t) => isRecord(t) && t.cache_control);
    identity.cache_control = toolCached ? { type: "ephemeral" } : { type: "ephemeral", ttl: "1h" };
  }
  const thinking = isThinking(payload.thinking);
  const agent = thinking || (Array.isArray(tools) && tools.length > 0);
  const history = Array.isArray(messages)
    ? messages.map((message) =>
        isRecord(message) && Array.isArray(message.content)
          ? {
              ...message,
              content: message.content.map((block) =>
                isRecord(block) && block.type === "tool_use" ? renamed(block) : block,
              ),
            }
          : message,
      )
    : messages;
  const turn = resolveTurn(history, agent, session);

  // Counted before the client's identity is stripped: a breakpoint there is still the client's own layout.
  const cached =
    cacheBreakpoints({ ...payload, system: clientSystem }) === 0
      ? addBreakpoints(userSystem, history, agent)
      : { system: userSystem, messages: history };

  // `stream` stays the last key, after `diagnostics`, as Claude Code orders the body.
  const { stream, ...rest } = payload;
  const out: Record<string, unknown> = {
    ...rest,
    system: [
      { type: "text", text: billingHeader(text, turnBillingFields(turn)) },
      identity,
      ...cached.system,
    ],
    metadata: { user_id: metadataUserId(accountUuid ?? token, session, accountUuid) },
  };
  // An OAuth request always names its tools, even when there are none.
  out.tools = Array.isArray(tools) ? tools.map(renamed) : [];
  if (toolChoice !== undefined) out.tool_choice = renamed(toolChoice);
  if (cached.messages !== undefined) out.messages = cached.messages;
  // The router does not know the id of the response this request follows. Only the first-party API
  // accepts `diagnostics`; a strict gateway rejects unknown body fields (oh-my-pi 19.4.4, #21756).
  if (agent && isOfficialApi(baseUrl)) out.diagnostics = { previous_message_id: null };
  if (stream !== undefined) out.stream = stream;
  const withheld = refusedBetas({ token, meta, baseUrl: baseUrl ?? "" });
  // `diagnostics` rides with its beta.
  if (withheld.has(CACHE_DIAGNOSIS_BETA)) delete out.diagnostics;
  const betas = claudeCodeBetas({
    model: String(payload.model),
    agent,
    thinking,
    effort: isRecord(payload.output_config) && payload.output_config.effort !== undefined,
    extendedCacheTtl: cacheBreakpoints(out, "1h") > 0,
  });
  return {
    body: signBody(JSON.stringify(out)),
    headers: {
      "anthropic-beta": betas.filter((beta) => !withheld.has(beta)).join(","),
      ...turnHeaders(turn),
      "X-Claude-Code-Session-Id": session,
    },
  };
}

/** Gives the client back the tool names it sent. */
export function restoreToolNames(chunk: OpenAIChunk): void {
  for (const choice of chunk.choices) {
    for (const call of choice.delta.tool_calls ?? []) {
      if (call.function?.name) call.function.name = fromWire(call.function.name);
    }
  }
}
