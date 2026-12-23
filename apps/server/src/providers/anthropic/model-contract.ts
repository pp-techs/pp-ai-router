// Adapted from lidge-jun/opencodex (MIT)
/**
 * Per-model Anthropic Messages contract: which wire shapes a Claude family accepts. Measured live
 * against api.anthropic.com by the reference implementation; unknown / non-Claude ids match nothing,
 * so a custom `base_url` (a proxy exposing other model names) gets the request untouched.
 */

type Version = readonly [major: number, minor: number];

/**
 * Families that moved to adaptive thinking: they 400 on `thinking.type: "enabled"`, while older
 * families (Haiku 4.5, Sonnet 4.x, Opus <= 4.6) 400 on `adaptive`. Opus 4.6 / Sonnet 4.6 accept both.
 * Haiku 5.5 requires adaptive (Haiku 5.5 migration guide, 2026-10-08). Mythos 5+ does too; oh-my-pi
 * 18.18.6's catalog resolves Sonnet/Fable/Mythos >= 5 to `anthropic-adaptive`.
 */
const ADAPTIVE_THINKING_FROM: Record<string, Version> = {
  sonnet: [5, 0],
  opus: [4, 7],
  fable: [0, 0],
  mythos: [5, 0],
  haiku: [5, 5],
};

/**
 * Families that 400 on any non-default `temperature`, `top_p` or `top_k`, with or without thinking.
 * Live 2026-09-29: Opus 4.7, 4.8, 5 and 5.5, Sonnet 5 and 5.5, Fable 5 and 5.1 reject them; Opus 4.6,
 * Sonnet 4.6 and Haiku 4.5 accept them. Haiku 5.5 rejects them too (migration guide, 2026-10-08), as
 * does Mythos 5+ (oh-my-pi 18.18.6 catalog: `supports-sampling-params #false` for `mythos >= 5`).
 */
const SAMPLING_REJECTED_FROM: Record<string, Version> = {
  sonnet: [5, 0],
  opus: [4, 7],
  fable: [0, 0],
  mythos: [5, 0],
  haiku: [5, 5],
};

interface ClaudeVersion {
  family: string;
  major: number;
  minor: number;
}

/**
 * Family/version of a Claude model id, tolerant of a routing prefix (`anthropic/claude-sonnet-5`).
 * Minor is 1-2 digits so date-pinned ids (`claude-opus-4-20250514`) parse as minor 0.
 */
export function claudeFamilyVersion(modelId: string): ClaudeVersion | undefined {
  const match = /(?:^|\/)claude-([a-z]+)-(\d+)(?:[.-](\d{1,2}))?(?!\d)/i.exec(modelId);
  if (!match) return undefined;
  return {
    family: match[1]!.toLowerCase(),
    major: Number(match[2]),
    minor: match[3] === undefined ? 0 : Number(match[3]),
  };
}

const atLeast = (v: ClaudeVersion, min: Version) =>
  v.major > min[0] || (v.major === min[0] && v.minor >= min[1]);

function meets(modelId: string, table: Record<string, Version>): boolean {
  const parsed = claudeFamilyVersion(modelId);
  const min = parsed && table[parsed.family];
  return Boolean(parsed && min && atLeast(parsed, min));
}

export const usesAdaptiveThinking = (modelId: string) => meets(modelId, ADAPTIVE_THINKING_FROM);

export const rejectsSamplingParameters = (modelId: string) =>
  meets(modelId, SAMPLING_REJECTED_FROM);

/**
 * Sonnet 5.5 only: `thinking.type` accepts `adaptive` and `between_tools`. An explicit `disabled`
 * 400s, so `between_tools` is the lowest setting a request can ask for (accepted at low..high
 * effort, rejected at xhigh/max). Sonnet 5.6 rejects it again, see `hasNoThinkingOffSwitch`.
 */
export function usesBetweenToolsFloor(modelId: string): boolean {
  const parsed = claudeFamilyVersion(modelId);
  return parsed?.family === "sonnet" && parsed.major === 5 && parsed.minor === 5;
}

/**
 * Families that think by default and accept an explicit `thinking: {type: "disabled"}` to turn it
 * off: Sonnet 5 up to 5.4, Haiku 5.5+ (send no effort with it). Deliberately not
 * `usesAdaptiveThinking`, which answers a different question (which wire shape a family accepts):
 * Fable always thinks and rejects a disable, Opus 4.7/4.8 leave thinking off when it is omitted.
 */
export function supportsExplicitThinkingDisable(modelId: string): boolean {
  const parsed = claudeFamilyVersion(modelId);
  return (
    (parsed?.family === "sonnet" && atLeast(parsed, [5, 0]) && !atLeast(parsed, [5, 5])) ||
    (parsed?.family === "haiku" && atLeast(parsed, [5, 5]))
  );
}

/**
 * Families that reject both `thinking: disabled` and `thinking: between_tools`: Opus 5.5 and every
 * Fable or Mythos (live 2026-09-29), Opus 5.6 and Sonnet 5.6 (their migration guides). They think by
 * default; a request cannot switch it off, only lower the effort. Later versions are assumed to
 * follow. (oh-my-pi 18.18.6 treats Fable/Mythos as one always-thinking generation.)
 */
export function hasNoThinkingOffSwitch(modelId: string): boolean {
  const parsed = claudeFamilyVersion(modelId);
  if (parsed?.family === "fable" || parsed?.family === "mythos") return true;
  if (parsed?.family === "sonnet") return atLeast(parsed, [5, 6]);
  return parsed?.family === "opus" && atLeast(parsed, [5, 5]);
}

/**
 * Sonnet 5.6 and later: "thinking off" becomes `low` effort, the closest it has to the `disabled` /
 * `between_tools` of earlier Sonnets. Left out, it would think at its default, `medium`.
 */
export function usesLowEffortFloor(modelId: string): boolean {
  return claudeFamilyVersion(modelId)?.family === "sonnet" && hasNoThinkingOffSwitch(modelId);
}

/** 4.5/4.6 families accept `temperature` or `top_p` alone but 400 when both are sent. */
export function rejectsCombinedSampling(modelId: string): boolean {
  const parsed = claudeFamilyVersion(modelId);
  if (!parsed || rejectsSamplingParameters(modelId)) return false;
  return ["opus", "sonnet", "haiku"].includes(parsed.family) && atLeast(parsed, [4, 5]);
}

/**
 * Forced `tool_choice` (`any` / `tool`) 400s on Opus 5.5+, Fable 5.1+, Mythos 5+ and Sonnet 5.5+.
 * oh-my-pi 18.18.6 disables forced tool choice for every Fable/Mythos (`supports-forced-tool-choice
 * #false`); Mythos follows that in full, Fable keeps the measured 5.1 floor.
 */
export function rejectsForcedToolChoice(modelId: string): boolean {
  const parsed = claudeFamilyVersion(modelId);
  if (parsed?.family === "opus") return atLeast(parsed, [5, 5]);
  if (parsed?.family === "mythos") return true;
  if (parsed?.family === "fable") return atLeast(parsed, [5, 1]);
  return parsed?.family === "sonnet" && atLeast(parsed, [5, 5]);
}
