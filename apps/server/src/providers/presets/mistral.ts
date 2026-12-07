// Mistral's chat API differs from OpenAI's in tool-call ids and in how reasoning comes back. pi
// (`api/mistral-conversations.ts`, MIT) handles both on Mistral's own client; this is for chat completions.
import { createHash } from "node:crypto";
import { isRecord } from "../anthropic/json.ts";
import { mapMessages, type Body } from "./compat.ts";

/** Mistral takes tool-call ids of exactly nine letters or digits; others are replaced consistently. */
function toolCallId(id: unknown): unknown {
  if (typeof id !== "string" || /^[a-zA-Z0-9]{9}$/.test(id)) return id;
  return createHash("sha256").update(id).digest("hex").slice(0, 9);
}

export function normalizeToolCallIds(body: Body): void {
  mapMessages(body, (message) => {
    if (message.tool_call_id !== undefined) message.tool_call_id = toolCallId(message.tool_call_id);
    if (Array.isArray(message.tool_calls)) {
      message.tool_calls = message.tool_calls.map((call: unknown) =>
        isRecord(call) ? { ...call, id: toolCallId(call.id) } : call,
      );
    }
    return message;
  });
}

const textOf = (parts: unknown[]) =>
  parts.map((p) => (isRecord(p) && typeof p.text === "string" ? p.text : "")).join("");

/** A reasoning model answers with typed chunks in `content`: split them into text and reasoning. */
function splitContent(message: unknown): void {
  if (!isRecord(message) || !Array.isArray(message.content)) return;
  const parts = message.content.filter(isRecord);
  const reasoning = parts
    .filter((p) => p.type === "thinking" && Array.isArray(p.thinking))
    .map((p) => textOf(p.thinking as unknown[]))
    .join("");
  message.content = textOf(parts.filter((p) => p.type === "text"));
  if (reasoning) message.reasoning_content = reasoning;
}

function splitChoices(json: unknown): void {
  if (!isRecord(json) || !Array.isArray(json.choices)) return;
  for (const choice of json.choices) {
    if (isRecord(choice)) splitContent(choice.delta ?? choice.message);
  }
}

function rewriteLine(line: string): string {
  // Plain text deltas, the usual case, are passed on byte for byte.
  if (!line.startsWith("data:") || !/"content"\s*:\s*\[/.test(line)) return line;
  try {
    const json: unknown = JSON.parse(line.slice(5));
    splitChoices(json);
    return `data: ${JSON.stringify(json)}`;
  } catch {
    return line;
  }
}

export async function toOpenAiShape(res: Response, stream: boolean): Promise<Response> {
  const init = {
    status: res.status,
    headers: { "content-type": res.headers.get("content-type") ?? "" },
  };
  if (!stream) {
    const json: unknown = await res.json();
    splitChoices(json);
    return Response.json(json, { status: res.status });
  }
  if (!res.body) return res;
  let pending = "";
  const lines = new TransformStream<string, string>({
    transform(chunk, controller) {
      const parts = (pending + chunk).split("\n");
      pending = parts.pop() ?? "";
      for (const line of parts) controller.enqueue(`${rewriteLine(line)}\n`);
    },
    flush(controller) {
      if (pending) controller.enqueue(rewriteLine(pending));
    },
  });
  const body = res.body
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(lines)
    .pipeThrough(new TextEncoderStream());
  return new Response(body, init);
}
