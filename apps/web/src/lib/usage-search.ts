import type { UsageQuery, UsageStatus } from "../api/types.ts";
import { RANGE_KEYS, type RangeKey } from "./timeline.ts";

/** What the usage dashboards keep in the URL: the time range and the filter bar. */
export type UsageSearch = Pick<
  UsageQuery,
  "key_id" | "provider_id" | "status" | "stream" | "unpriced" | "q"
> & { range?: RangeKey };

const STATUSES: readonly UsageStatus[] = ["ok", "error", "aborted", "no_usage"];

/** The router JSON-parses params, so a hand-typed `?q=4` arrives as a number. */
const text = (value: unknown) =>
  (typeof value === "string" || typeof value === "number") && value !== ""
    ? String(value)
    : undefined;

/**
 * Keeps only valid params. Every key is present (`undefined` when absent or invalid) so that the
 * result also overrides the raw values the router would otherwise pass through.
 */
export function parseUsageSearch(search: Record<string, unknown>): UsageSearch {
  return {
    range: RANGE_KEYS.find((r) => r === search.range),
    key_id: text(search.key_id),
    provider_id: text(search.provider_id),
    status: STATUSES.find((s) => s === search.status),
    stream: search.stream === 0 || search.stream === 1 ? search.stream : undefined,
    unpriced: search.unpriced === 1 ? 1 : undefined,
    q: text(search.q),
  };
}

/** Splits the URL state into the range (24h unless set) and the filters that are actually active. */
export function splitUsageSearch(search: UsageSearch): { range: RangeKey; query: UsageQuery } {
  const { range = "24h", ...filters } = search;
  const query = Object.fromEntries(
    Object.entries(filters).filter(([, value]) => value !== undefined),
  ) as UsageQuery;
  return { range, query };
}
