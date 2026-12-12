// Adapted from can1357/oh-my-pi (MIT): packages/ai/src/providers/anthropic-headers.ts (buildClaudeCodeBetas,
// rejectedAnthropicBetas), packages/catalog/src/compat/rules/classes/anthropic.kdl (model support, resolved).
import type { RequestAccount, SentRequest } from "../anthropic.ts";
import { claudeFamilyVersion } from "../anthropic/model-contract.ts";
import { ACCOUNT_UUID_KEY, CLAUDE_CODE_BETA, EFFORT_BETA, OAUTH_BETA } from "./constants.ts";

/** First version of each family (as `major * 100 + minor`) that supports a feature. */
type Support = Readonly<Record<string, number>>;
const PER_MESSAGE_EFFORT: Support = { fable: 501, mythos: 501, sonnet: 505, haiku: 505, opus: 500 };
const TOOL_CHANGES: Support = { fable: 500, mythos: 500, sonnet: 505, haiku: 505, opus: 408 };
const TURN_SCOPED_SYSTEM: Support = TOOL_CHANGES;
const BINDING_CONTROLS: Support = { fable: 501, sonnet: 505, haiku: 505, opus: 505 };

function supports(model: string, table: Support): boolean {
  const parsed = claudeFamilyVersion(model);
  const from = parsed && table[parsed.family];
  return Boolean(parsed && from && parsed.major * 100 + parsed.minor >= from);
}

export const CACHE_DIAGNOSIS_BETA = "cache-diagnosis-2026-04-07";

export interface BetaProfile {
  model: string;
  /** Tools or thinking: an agent-loop turn. Otherwise a side query. */
  agent: boolean;
  thinking: boolean;
  /** The body pins an `output_config.effort`. */
  effort: boolean;
  /** A cache breakpoint carries `ttl: "1h"`. */
  extendedCacheTtl: boolean;
}

/**
 * Claude Code's `anthropic-beta` list for a request, in its order. `context-1m` is deliberately absent:
 * a subscription has no long-context credit, so a 1M beta is answered with a 429. Not advertised either,
 * because the feature behind them is not ported: cache keepalive, fallback credit.
 */
export function claudeCodeBetas(profile: BetaProfile): string[] {
  const { model, agent, effort, extendedCacheTtl } = profile;
  const thinking = agent && profile.thinking;
  const when = (condition: boolean, beta: string) => (condition ? [beta] : []);
  const betas = [
    ...when(agent, CLAUDE_CODE_BETA),
    OAUTH_BETA,
    "interleaved-thinking-2025-05-14",
    "context-management-2025-06-27",
    "prompt-caching-scope-2026-01-05",
    ...when(supports(model, PER_MESSAGE_EFFORT), "per-turn-control-2026-07-01"),
    ...when(supports(model, TOOL_CHANGES), "mid-conversation-tool-changes-2026-07-01"),
    "tool-provenance-2026-10-26",
    "thinking-token-count-2026-05-13",
    ...when(supports(model, TURN_SCOPED_SYSTEM), "mid-conversation-system-clear-at-2026-08-21"),
    ...when(!agent, "claude-code-side-query-2026-09-29"),
    ...when(thinking, EFFORT_BETA),
    ...when(!agent, "structured-outputs-2025-12-15"),
    ...when(thinking && supports(model, BINDING_CONTROLS), "thinking-binding-controls-2026-08-01"),
    ...when(extendedCacheTtl, "extended-cache-ttl-2025-04-11"),
    CACHE_DIAGNOSIS_BETA,
  ];
  return effort && !thinking ? [...betas, EFFORT_BETA] : betas;
}

/** `anthropic-beta` values an endpoint has refused, per account: another account may accept them. */
const refused = new Map<string, Set<string>>();
const REFUSED_LIST = /Unexpected value\(s\) (.+?) for the `anthropic-beta` header/i;

const refusalKey = ({ baseUrl, meta, token }: RequestAccount) =>
  `${baseUrl}\n${meta[ACCOUNT_UUID_KEY] ?? token}`;

/** The betas to leave out of this account's requests for the rest of the process. */
export function refusedBetas(account: RequestAccount): ReadonlySet<string> {
  return refused.get(refusalKey(account)) ?? new Set();
}

/**
 * Remembers the betas an "Unexpected value(s) `a`, `b` for the `anthropic-beta` header" answer names,
 * and says whether the failed request carried one of them, so it is worth resending without. The OAuth
 * beta is never withheld: the token authenticates only with it.
 */
export function withholdRefusedBetas(rejection: string, sent: SentRequest): boolean {
  const listed = REFUSED_LIST.exec(rejection)?.[1];
  if (!listed) return false;
  const carried = new Set(sent.headers["anthropic-beta"]?.split(","));
  const betas = Array.from(listed.matchAll(/`([^`]+)`/g), (match) => match[1]!).filter(
    (beta) => beta !== OAUTH_BETA && carried.has(beta),
  );
  if (betas.length === 0) return false;
  const key = refusalKey(sent.account);
  refused.set(key, new Set([...(refused.get(key) ?? []), ...betas]));
  return true;
}
