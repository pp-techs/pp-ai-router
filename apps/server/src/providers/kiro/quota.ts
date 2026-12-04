// Adapted from lidge-jun/opencodex (MIT): src/providers/kiro-usage.ts
import { QuotaError, type Quota, type QuotaCall, type QuotaWindow } from "../../quota/types.ts";
import {
  asRecord,
  failureForStatus,
  normalizePercent,
  normalizeResetAt,
  readQuotaJson,
  toFiniteNumber,
} from "../../quota/wire.ts";
import { resolveIdentity, resolveUsageRegion } from "./wire.ts";

const AMZ_USAGE_TARGET = "AmazonCodeWhispererService.GetUsageLimits";
const CANONICAL_RUNTIME_HOST = /^runtime\.([a-z]{2}(?:-[a-z]+)+-\d)\.kiro\.dev$/i;

/**
 * Which usage bucket is the plan allowance, in preference order. Picking by position would let an
 * upstream reordering silently report an unrelated resource, so an unrecognised list is unusable.
 */
const RESOURCE_PRIORITY = ["AGENTIC_REQUEST", "CREDIT"] as const;

/**
 * Usage lives on `management.<region>.kiro.dev`, not on the runtime host that serves generation. A
 * canonical `runtime.<region>.kiro.dev` base URL maps to it; any other base URL (proxy, test double)
 * is used as given.
 */
export function usageEndpoint(baseUrl: string, region: string): string {
  const configured = new URL(baseUrl);
  if (CANONICAL_RUNTIME_HOST.test(configured.hostname) && configured.pathname === "/")
    return `https://management.${region}.kiro.dev/`;
  return configured.toString();
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Credit balances are fractional; the integer fields round 695.17 down to 695. */
const precise = (row: Record<string, unknown>, withPrecision: string, whole: string) =>
  toFiniteNumber(row[withPrecision]) ?? toFiniteNumber(row[whole]);

function selectBreakdown(list: unknown): Record<string, unknown> | null {
  if (!Array.isArray(list)) return null;
  const rows = list.map(asRecord).filter((row): row is Record<string, unknown> => row !== null);
  for (const wanted of RESOURCE_PRIORITY) {
    const match = rows.find((row) => text(row.resourceType).trim().toUpperCase() === wanted);
    if (match) return match;
  }
  return null;
}

/**
 * Purchased add-on credits are prepaid allowance beyond the plan (omp 9d3cb07936, 39a516ad8d). They are
 * listed in `addOnMetadata.addOns` and again in the legacy `overageCredits`; the legacy list is read only
 * when the current one is missing or empty, never both. An expired purchase does not count.
 */
function addOnCreditsLeft(breakdown: Record<string, unknown>, now: number): boolean {
  const current = asRecord(breakdown.addOnMetadata)?.addOns;
  const list = Array.isArray(current) && current.length > 0 ? current : breakdown.overageCredits;
  if (!Array.isArray(list)) return false;
  return list.some((entry) => {
    const row = asRecord(entry);
    if (!row) return false;
    const used = precise(row, "currentUsageWithPrecision", "currentUsage");
    const limit = precise(row, "usageLimitWithPrecision", "usageLimit");
    if (used === undefined || limit === undefined || limit <= 0 || used >= limit) return false;
    const expiresAt = normalizeResetAt(row.expiresAt);
    return expiresAt === null || expiresAt === undefined || expiresAt > now;
  });
}

/**
 * Bonus pools granted on top of the plan (opencodex `b61a86e80`). Only an active, unexpired one can
 * still be spent.
 */
function activeBonusCredits(list: unknown, now: number) {
  let used = 0;
  let limit = 0;
  let expiresAt: number | null = null;
  for (const row of (Array.isArray(list) ? list : []).map(asRecord)) {
    if (!row || text(row.status).trim().toUpperCase() !== "ACTIVE") continue;
    const expiry = normalizeResetAt(row.expiresAt) ?? null;
    if (expiry !== null && expiry <= now) continue;
    const rowUsed = precise(row, "currentUsageWithPrecision", "currentUsage");
    const rowLimit = precise(row, "usageLimitWithPrecision", "usageLimit");
    if (rowUsed === undefined || rowUsed < 0 || rowLimit === undefined || rowLimit <= 0) continue;
    used += Math.min(rowUsed, rowLimit);
    limit += rowLimit;
    if (expiry !== null) expiresAt = Math.min(expiresAt ?? expiry, expiry);
  }
  return { used, limit, expiresAt, left: used < limit };
}

/** `null` when the body is not a usage document we recognise: unknown, never a fabricated zero. */
export function parseKiroUsage(body: unknown, now = Date.now()): Quota | null {
  const payload = asRecord(body);
  const breakdown = selectBreakdown(payload?.usageBreakdownList);
  if (!payload || !breakdown) return null;

  const used = precise(breakdown, "currentUsageWithPrecision", "currentUsage");
  const limit = precise(breakdown, "usageLimitWithPrecision", "usageLimit");
  if (used === undefined || used < 0 || limit === undefined || limit <= 0) return null;
  const percent = normalizePercent((used / limit) * 100);
  if (percent === undefined) return null;

  const resetsAt = normalizeResetAt(payload.nextDateReset);
  const windows: QuotaWindow[] = [{ label: "Monthly credits", usedPercent: percent, resetsAt }];

  // A trial allowance is a separate pool: folding it into the plan window would understate what the
  // account can actually spend.
  const trial = asRecord(breakdown.freeTrialInfo);
  let trialLeft = false;
  if (trial) {
    const trialUsed = precise(trial, "currentUsageWithPrecision", "currentUsage");
    const trialLimit = precise(trial, "usageLimitWithPrecision", "usageLimit");
    const trialPercent =
      trialUsed !== undefined && trialLimit !== undefined && trialLimit > 0
        ? normalizePercent((trialUsed / trialLimit) * 100)
        : undefined;
    const status = text(trial.freeTrialStatus).trim().toUpperCase() || "ACTIVE";
    const expiry = normalizeResetAt(trial.freeTrialExpiry) ?? null;
    trialLeft =
      status === "ACTIVE" &&
      (expiry === null || expiry > now) &&
      trialPercent !== undefined &&
      trialPercent < 100;
    if (trialPercent !== undefined)
      windows.push({ label: "Free trial", usedPercent: trialPercent, resetsAt: null });
  }

  // Shown only while it can still be spent.
  const bonus = activeBonusCredits(breakdown.bonuses, now);
  if (bonus.left) {
    const bonusPercent = normalizePercent((bonus.used / bonus.limit) * 100);
    if (bonusPercent !== undefined)
      windows.push({
        label: "Bonus credits",
        usedPercent: bonusPercent,
        resetsAt: bonus.expiresAt,
      });
  }

  // Enterprise accounts with overage enabled keep serving past the included limit, so "used >= limit"
  // alone is not a reason to stop routing to the account.
  const overage = text(asRecord(payload.overageConfiguration)?.overageStatus).trim().toUpperCase();

  return {
    windows,
    credits: { used, limit },
    // Spent means every pool the account may draw from is spent.
    exhausted:
      used >= limit &&
      overage === "DISABLED" &&
      !bonus.left &&
      !trialLeft &&
      !addOnCreditsLeft(breakdown, now),
    resetsAt,
  };
}

/**
 * One account's plan usage. `userInfo` in the response carries an email and user id; both are read
 * past and dropped, so nothing identifying reaches the cache, the admin API or a log line.
 */
export async function fetchKiroQuota(
  { baseUrl, token, meta, headers, signal }: QuotaCall,
  doFetch: typeof fetch,
): Promise<Quota> {
  const { profileArn } = resolveIdentity(token, meta);
  // GetUsageLimits rejects a missing ARN with 400; an account whose profile was never captured must
  // sign in again rather than borrow another profile.
  if (!profileArn) throw new QuotaError("account_unavailable");

  const url = new URL(usageEndpoint(baseUrl, resolveUsageRegion(meta)));
  url.searchParams.set("origin", "AI_EDITOR");
  url.searchParams.set("isEmailRequired", "true");
  url.searchParams.set("profileArn", profileArn);

  // The arguments appear in BOTH the query string and the body: that duplication is the observed
  // Kiro CLI contract, and which side the service reads is untestable from here, so both are sent.
  const res = await doFetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/x-amz-json-1.0",
      accept: "application/json",
      "x-amz-target": AMZ_USAGE_TARGET,
      "x-amzn-codewhisperer-optout": "true",
      ...headers,
    },
    body: JSON.stringify({ origin: "AI_EDITOR", isEmailRequired: true, profileArn }),
    signal,
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new QuotaError(failureForStatus(res.status), res.status);
  }
  const quota = parseKiroUsage(await readQuotaJson(res));
  if (!quota) throw new QuotaError("response_unusable");
  return quota;
}
