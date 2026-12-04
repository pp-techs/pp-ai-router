// Adapted from can1357/oh-my-pi (MIT): packages/ai/src/providers/claude-code-turn.ts
import { randomUUID } from "node:crypto";
import { isRecord } from "../anthropic/json.ts";
import { uuidFrom } from "./identity.ts";

/** Claude Code's caps on the tools-used header: entries, bytes per name, bytes in total. */
const MAX_TOOLS = 64;
const MAX_NAME_BYTES = 256;
const MAX_BYTES = 7168;

/** Where a request sits in its session, as Claude Code stamps it. */
export interface ClaudeCodeTurn {
  agent: boolean;
  /** The user prompt an agent request serves, stable across that prompt's tool loop. */
  prompt?: { id: string; index: number };
  /** JSON list of the wire tool names the conversation has called. */
  toolsUsed: string;
}

const blocks = (message: Record<string, unknown>) =>
  Array.isArray(message.content) ? message.content.filter(isRecord) : [];

function toolsUsed(messages: Record<string, unknown>[]): string {
  const names = new Set<string>();
  const entries: string[] = [];
  let bytes = 2;
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const { type, name } of blocks(message)) {
      if (type !== "tool_use" || typeof name !== "string" || names.has(name)) continue;
      if (Buffer.byteLength(name) > MAX_NAME_BYTES) continue;
      const entry = JSON.stringify({ name });
      const size = Buffer.byteLength(entry) + (entries.length > 0 ? 1 : 0);
      if (entries.length === MAX_TOOLS || bytes + size > MAX_BYTES) return `[${entries.join(",")}]`;
      names.add(name);
      entries.push(entry);
      bytes += size;
    }
  }
  return `[${entries.join(",")}]`;
}

/**
 * Attribution derived from the conversation the request carries (`messages` as sent, tool names already
 * wrapped). A prompt is a user turn without a tool result. The router keeps no conversation state, so the
 * previous request and response ids are unknown, and the prompt id comes from the session and the
 * prompt's position (oh-my-pi uses its timestamp).
 */
export function resolveTurn(messages: unknown, agent: boolean, session: string): ClaudeCodeTurn {
  const history = Array.isArray(messages) ? messages.filter(isRecord) : [];
  const used = toolsUsed(history);
  const index = history.filter(
    (m) => m.role === "user" && !blocks(m).some((block) => block.type === "tool_result"),
  ).length;
  if (!agent || index === 0) return { agent, toolsUsed: used };
  const id = uuidFrom(`claude-code-prompt\0${session}\0${index}`);
  return { agent, prompt: { id, index }, toolsUsed: used };
}

export function turnHeaders({ agent, prompt, toolsUsed }: ClaudeCodeTurn): Record<string, string> {
  return {
    "x-claude-1p-request-class": agent ? "main" : "summary-extraction",
    ...(prompt ? { "x-claude-code-prompt-id": prompt.id } : {}),
    "x-claude-code-request-class": agent ? "main" : "auxiliary",
    "x-claude-code-sandy-plover": toolsUsed,
    "x-client-request-id": randomUUID(),
  };
}

/** Billing-block fields that follow `cch`. Every prompt the router sees counts as a human one. */
export function turnBillingFields({ prompt }: ClaudeCodeTurn): string {
  if (!prompt) return "";
  return ` cc_prompt_id=${prompt.id}; cc_turn_origin=human; cc_prompt_index=${prompt.index}; cc_turn_index=${prompt.index};`;
}
