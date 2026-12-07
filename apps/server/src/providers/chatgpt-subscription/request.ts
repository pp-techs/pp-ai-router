// Request shape adapted from earendil-works/pi (MIT): packages/ai/src/api/openai-codex-responses.ts
// (buildRequestBody), api/openai-responses-shared.ts (message and tool conversion), api/openai-prompt-cache.ts.
// Call-id repair, tool pairing and schema sanitising are adapted from can1357/oh-my-pi (MIT), and the
// chat-completions side (response_format, message roles) from lidge-jun/opencodex (MIT): pi's own transcript
// has no counterpart for them.
/**
 * Canonical OpenAI chat-completions request -> Codex Responses request body (`POST {base}/codex/responses`).
 */
import { createHash } from "node:crypto";
import { isRecord, str } from "../anthropic/json.ts";
import { sanitizeToolSchema } from "./schema.ts";

type Json = Record<string, unknown>;

/** Thrown for input the Codex backend cannot represent; the adapter turns it into a 400 the client can read. */
export class CodexRequestError extends Error {}

/** Placeholder output for a tool call whose result never landed in the input (omp `CODEX_INTERRUPTED_TOOL_OUTPUT`). */
const INTERRUPTED_TOOL_OUTPUT =
  "[No tool output recorded: the tool call was interrupted before it produced a result.]";
const ORPHAN_OUTPUT_LIMIT = 16_000;

/** `String.prototype.toWellFormed`: lone surrogates become U+FFFD (the server's TS lib predates it). */
const wellFormed = (text: string) =>
  text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD");

/** A short stable base-36 digest; omp uses `Bun.hash(...).toString(36)`, and the value is opaque on the wire. */
const hash36 = (text: string) =>
  createHash("sha256").update(text).digest().readBigUInt64BE(0).toString(36);

/** A prompt-cache identity at the wire limit: its first 64 characters (pi `clampOpenAIPromptCacheKey`). */
export function normalizePromptCacheKey(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined;
  return Array.from(wellFormed(value)).slice(0, 64).join("");
}

/**
 * A Responses `call_id`: at most 64 characters of `[A-Za-z0-9_-]` (omp `sanitizeCodexCallId`). A composite id
 * (`call|item`) keeps its call half, and a lossy rewrite gets a hash suffix; the same rewrite hits a call
 * and its result.
 */
export function sanitizeCallId(rawCallId: string): string {
  if (!rawCallId) return `call_${hash36("empty")}`;
  const sep = rawCallId.search(/[\n|]/);
  const base = sep > 0 ? rawCallId.slice(0, sep) : sep === 0 ? rawCallId.slice(1) : rawCallId;
  const sanitized = base.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/_+$/, "");
  if (sanitized.length > 0 && sanitized.length <= 64 && sanitized === base) return sanitized;
  const hash = hash36(base || rawCallId);
  const effectiveBase = sanitized.length > 0 ? sanitized : "call";
  const prefixLen = Math.max(0, 63 - hash.length);
  return `${effectiveBase.slice(0, prefixLen)}_${hash}`.slice(0, 64);
}

const IMAGE_DETAILS: readonly string[] = ["auto", "low", "high"];

/** Content string / parts -> `input_text`/`input_image` parts (user) or `output_text` parts (assistant), in the client's order, blank text dropped. */
function contentParts(content: unknown, role: "user" | "assistant"): Json[] {
  if (content === null || content === undefined) return [];
  const textPart = (text: string): Json =>
    role === "user"
      ? { type: "input_text", text: wellFormed(text) }
      : { type: "output_text", text: wellFormed(text), annotations: [] };
  if (typeof content === "string") return content.trim() ? [textPart(content)] : [];
  if (!Array.isArray(content))
    throw new CodexRequestError("Message content must be a string or an array of parts.");
  const parts: Json[] = [];
  for (const part of content) {
    if (!isRecord(part)) throw new CodexRequestError("Content parts must be objects.");
    if (part.type === "text") {
      if (typeof part.text === "string" && part.text.trim()) parts.push(textPart(part.text));
    } else if (part.type === "image_url") {
      if (role !== "user") throw new CodexRequestError("Only user messages may contain images.");
      const image = isRecord(part.image_url) ? part.image_url : { url: part.image_url };
      const url = typeof image.url === "string" ? image.url : "";
      if (!/^(?:https?:\/\/|data:image\/)/i.test(url)) {
        throw new CodexRequestError("image_url must be an http(s) URL or a base64 data URL.");
      }
      parts.push({
        type: "input_image",
        detail:
          typeof image.detail === "string" && IMAGE_DETAILS.includes(image.detail)
            ? image.detail
            : "auto",
        image_url: url,
      });
    } else if (part.type === "refusal") {
      continue;
    } else {
      throw new CodexRequestError(`Unsupported content part type "${str(part.type)}".`);
    }
  }
  return parts;
}

/** Text of a system/developer/tool message; parts other than text are not representable there. */
function plainText(content: unknown, what: string): string {
  if (content === null || content === undefined) return "";
  if (typeof content === "string") return wellFormed(content);
  if (!Array.isArray(content))
    throw new CodexRequestError(`${what} must be a string or text parts.`);
  return wellFormed(
    content
      .map((part) => {
        if (!isRecord(part) || part.type !== "text" || typeof part.text !== "string") {
          throw new CodexRequestError(`${what} may only contain text.`);
        }
        return part.text;
      })
      .join("\n"),
  );
}

function toolArguments(args: unknown): string {
  if (typeof args === "string") return args.trim() === "" ? "{}" : args;
  return isRecord(args) ? JSON.stringify(args) : "{}";
}

/**
 * The Responses API rejects a function result without its call and a call without its result (omp
 * `repairToolCallPairs`). An orphan result is folded into an assistant note and a call without a result
 * gets a placeholder result right after it.
 */
function repairToolPairs(input: Json[]): Json[] {
  const calls = new Set<string>();
  const results = new Set<string>();
  for (const item of input) {
    if (item.type === "function_call") calls.add(str(item.call_id));
    else if (item.type === "function_call_output") results.add(str(item.call_id));
  }
  const repaired: Json[] = [];
  for (const item of input) {
    const id = str(item.call_id);
    if (item.type === "function_call_output" && !calls.has(id)) {
      let text = typeof item.output === "string" ? item.output : JSON.stringify(item.output);
      if (text.length > ORPHAN_OUTPUT_LIMIT)
        text = `${text.slice(0, ORPHAN_OUTPUT_LIMIT)}\n...[truncated]`;
      repaired.push({
        type: "message",
        role: "assistant",
        content: `[Previous tool result; call_id=${id}]: ${text}`,
      });
    } else {
      repaired.push(item);
      if (item.type === "function_call" && !results.has(id)) {
        repaired.push({
          type: "function_call_output",
          call_id: id,
          output: INTERRUPTED_TOOL_OUTPUT,
        });
      }
    }
  }
  return repaired;
}

function toTools(tools: unknown): Json[] | undefined {
  if (tools === undefined || tools === null) return undefined;
  if (!Array.isArray(tools)) throw new CodexRequestError("tools must be an array.");
  const out: Json[] = [];
  for (const tool of tools) {
    const fn =
      isRecord(tool) && tool.type === "function" && isRecord(tool.function) ? tool.function : null;
    if (!fn || typeof fn.name !== "string" || fn.name === "") {
      throw new CodexRequestError("Only function tools with a name are supported.");
    }
    out.push({
      type: "function",
      name: fn.name,
      description: typeof fn.description === "string" ? fn.description : "",
      parameters: sanitizeToolSchema(
        isRecord(fn.parameters) ? fn.parameters : { type: "object", properties: {} },
      ),
      // Chat Completions reads an omitted `strict` as false, while the Responses wire reads it as
      // strict: an omitted flag would turn optional/alternative arguments into required ones, so the
      // Chat default is spelled out. A client that said `strict: true` or `strict: false` keeps it.
      strict: fn.strict === undefined ? false : fn.strict,
    });
  }
  return out.length > 0 ? out : undefined;
}

/** A named function the request does not offer is dropped, like omp's `normalizeCodexToolChoice`. */
function toToolChoice(choice: unknown, tools: Json[]): unknown {
  if (choice === undefined || choice === null) return undefined;
  if (choice === "auto" || choice === "none" || choice === "required") return choice;
  if (isRecord(choice) && choice.type === "function" && isRecord(choice.function)) {
    const name = str(choice.function.name);
    return tools.some((tool) => tool.name === name) ? { type: "function", name } : undefined;
  }
  throw new CodexRequestError("tool_choice must be auto, none, required or a named function.");
}

/**
 * The effort ladder of the Codex models (low..max). `minimal` is not a rung of theirs and is sent as `low`;
 * `none` switches reasoning off.
 */
const EFFORTS: readonly string[] = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
const SUMMARIES: readonly string[] = ["auto", "concise", "detailed"];

/**
 * `{effort, summary}` with the summary defaulting to `auto`: the backend only produces summaries (what the
 * client sees as `reasoning_content`) when asked. `reasoning.summary: null` opts out of them. Unlike pi, which
 * sends `effort: "none"` when its user chose no thinking level, a request naming no effort sends nothing:
 * an API client that is silent has not switched reasoning off.
 */
function toReasoning(body: Json): Json | undefined {
  const reasoning = isRecord(body.reasoning) ? body.reasoning : {};
  const requested = body.reasoning_effort ?? reasoning.effort;
  if (requested === undefined || requested === null) return undefined;
  if (typeof requested !== "string" || !EFFORTS.includes(requested)) {
    throw new CodexRequestError(`reasoning_effort must be one of ${EFFORTS.join(", ")}.`);
  }
  if (requested === "none") return { effort: "none" };
  const summary = reasoning.summary;
  if (typeof summary === "string" && !SUMMARIES.includes(summary)) {
    throw new CodexRequestError(`reasoning.summary must be one of ${SUMMARIES.join(", ")}.`);
  }
  const effort = requested === "minimal" ? "low" : requested;
  return summary === null ? { effort } : { effort, summary: summary ?? "auto" };
}

/** `response_format` and `verbosity` -> the Responses `text` object. */
function toText(body: Json): Json {
  // pi's default verbosity is `low`.
  const text: Json = {
    verbosity: ["low", "medium", "high"].includes(body.verbosity as string)
      ? body.verbosity
      : "low",
  };
  const format = body.response_format;
  if (isRecord(format) && format.type === "json_object") {
    text.format = { type: "json_object" };
  } else if (isRecord(format) && format.type === "json_schema") {
    const spec = isRecord(format.json_schema) ? format.json_schema : {};
    if (!isRecord(spec.schema)) {
      throw new CodexRequestError(
        "response_format.json_schema.schema is required for type json_schema.",
      );
    }
    text.format = {
      type: "json_schema",
      name: typeof spec.name === "string" && spec.name ? spec.name : "response",
      schema: spec.schema,
      strict: spec.strict === true,
    };
  }
  return text;
}

/** The smallest `max_output_tokens` the Responses API takes (pi `MIN_OUTPUT_TOKENS`). */
const MIN_OUTPUT_TOKENS = 16;

export function toCodexRequest(body: Json): Json {
  if (!Array.isArray(body.messages)) throw new CodexRequestError("messages must be an array.");

  let input: Json[] = [];
  let lastSystem: string | undefined;

  for (const [index, m] of body.messages.entries()) {
    if (!isRecord(m)) throw new CodexRequestError("messages entries must be objects.");
    switch (m.role) {
      case "system":
      case "developer": {
        // A developer item where it stands, never top-level `instructions`: GPT-6.2 appends those after
        // the input, which breaks prompt caching (pi #12273).
        const text = plainText(m.content, "System messages");
        if (!text.trim()) break;
        lastSystem = text;
        input.push({ role: "developer", content: text });
        break;
      }
      case "user": {
        const content = contentParts(m.content, "user");
        if (content.length > 0) input.push({ role: "user", content });
        break;
      }
      case "assistant": {
        // One message item per text part, then the calls.
        for (const [n, part] of contentParts(m.content, "assistant").entries()) {
          input.push({
            type: "message",
            role: "assistant",
            content: [part],
            status: "completed",
            id: n === 0 ? `msg_pi_${index}` : `msg_pi_${index}_${n}`,
          });
        }
        for (const call of Array.isArray(m.tool_calls) ? m.tool_calls : []) {
          const fn = isRecord(call) && isRecord(call.function) ? call.function : null;
          if (!isRecord(call) || !fn || typeof fn.name !== "string") {
            throw new CodexRequestError("tool_calls entries need a function with a name.");
          }
          input.push({
            type: "function_call",
            call_id: sanitizeCallId(str(call.id)),
            name: fn.name,
            arguments: toolArguments(fn.arguments),
          });
        }
        break;
      }
      case "tool":
        input.push({
          type: "function_call_output",
          call_id: sanitizeCallId(str(m.tool_call_id)),
          output: plainText(m.content, "Tool messages"),
        });
        break;
      default:
        throw new CodexRequestError(`Unsupported message role "${str(m.role)}".`);
    }
  }

  input = repairToolPairs(input);
  // The backend wants something to answer: a conversation made only of system prompts asks the last one.
  if (!input.some((item) => item.role !== "developer")) {
    if (lastSystem === undefined)
      throw new CodexRequestError("messages must contain at least one non-empty message.");
    input.push({ role: "user", content: [{ type: "input_text", text: lastSystem }] });
  }

  const promptCacheKey = normalizePromptCacheKey(body.prompt_cache_key);
  const tools = toTools(body.tools);
  const choice = tools ? toToolChoice(body.tool_choice, tools) : undefined;
  const maxTokens = body.max_completion_tokens ?? body.max_tokens;
  const reasoning = toReasoning(body);
  // pi's key order.
  return {
    model: String(body.model),
    store: false,
    stream: true,
    input,
    text: toText(body),
    include: ["reasoning.encrypted_content"],
    ...(promptCacheKey ? { prompt_cache_key: promptCacheKey } : {}),
    tool_choice: choice ?? "auto",
    parallel_tool_calls: body.parallel_tool_calls !== false,
    ...(typeof maxTokens === "number" && maxTokens > 0
      ? { max_output_tokens: Math.max(maxTokens, MIN_OUTPUT_TOKENS) }
      : {}),
    ...(tools ? { tools } : {}),
    ...(reasoning ? { reasoning } : {}),
  };
  // `temperature`, `top_p`, `stop`, the penalties and `service_tier` are not forwarded: pi sends `temperature`
  // and `service_tier` only when its own user sets them, and the Codex backend refuses sampling parameters.
}
