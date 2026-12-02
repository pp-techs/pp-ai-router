import { all, type Db } from "../db/database.ts";
import { HttpError } from "../errors.ts";

/** Ledger queries shared by the admin API and the key holder's own usage API. */

const USAGE_STATUSES = ["ok", "aborted", "error", "no_usage"] as const;

export interface UsageWhere {
  where: string[];
  params: (string | number)[];
}

/**
 * The shared WHERE of the usage endpoints. Every value is parameterised; `since` is passed separately
 * because the events endpoint treats it as optional while summary/timeline resolve a default window.
 */
export function usageWhere(
  q: Record<string, string | undefined>,
  since?: number,
  { searchUpstream = true } = {},
): UsageWhere {
  const where: string[] = [];
  const params: (string | number)[] = [];
  for (const column of ["key_id", "provider_id", "credential_id", "model"] as const) {
    const value = q[column];
    if (value) {
      where.push(`${column} = ?`);
      params.push(value);
    }
  }
  const search = q.q?.trim();
  if (search) {
    const columns = searchUpstream ? ["model", "upstream_model"] : ["model"];
    where.push(
      `(${columns.map((column) => `instr(lower(${column}), lower(?)) > 0`).join(" OR ")})`,
    );
    params.push(...columns.map(() => search));
  }
  const status = q.status?.trim();
  if (status) {
    const list = status
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const invalid = list.filter((value) => !(USAGE_STATUSES as readonly string[]).includes(value));
    if (list.length === 0 || invalid.length > 0) {
      throw new HttpError(
        400,
        "invalid_request",
        `status must be a comma list of ${USAGE_STATUSES.join(", ")}`,
      );
    }
    where.push(`status IN (${list.map(() => "?").join(", ")})`);
    params.push(...list);
  }
  if (q.stream !== undefined && q.stream !== "") {
    if (q.stream !== "0" && q.stream !== "1") {
      throw new HttpError(400, "invalid_request", "stream must be 0 or 1");
    }
    where.push("stream = ?");
    params.push(Number(q.stream));
  }
  if (q.unpriced === "1" || q.unpriced === "true") where.push("price_source = 'unknown'");
  if (since !== undefined && since > 0) {
    where.push("ts >= ?");
    params.push(since);
  }
  const until = usageSince(q.until, undefined);
  if (until !== undefined) {
    where.push("ts < ?");
    params.push(until);
  }
  return { where, params };
}

export const whereSql = (where: string[]) =>
  where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

/** A `since` query value as epoch ms, or the fallback when absent; refuses negatives and NaN. */
export function usageSince(raw: string | undefined, fallback?: number): number | undefined {
  if (raw === undefined || raw === "") return fallback;
  const since = Number(raw);
  if (!Number.isFinite(since) || since < 0) {
    throw new HttpError(400, "invalid_request", "since must be epoch milliseconds");
  }
  return since;
}

/** `limit` / `before` paging of the ledger, newest first. `columns` is trusted SQL, never user input. */
export function queryEvents(
  db: Db,
  columns: string,
  q: Record<string, string | undefined>,
  { where, params }: UsageWhere,
): Record<string, unknown>[] {
  const limit = Math.min(Math.max(Number(q.limit ?? 100) || 100, 1), 1000);
  if (q.before) {
    const before = Number(q.before);
    if (!Number.isFinite(before)) {
      throw new HttpError(400, "invalid_request", "before must be a usage event id");
    }
    where.push("id < ?");
    params.push(before);
  }
  return all<Record<string, unknown>>(
    db.prepare(`SELECT ${columns} FROM usage_events ${whereSql(where)} ORDER BY id DESC LIMIT ?`),
    ...params,
    limit,
  );
}

export type GroupColumn = "key_id" | "provider_id" | "model";

export function querySummary(
  db: Db,
  group: GroupColumn,
  { where, params }: UsageWhere,
): Record<string, unknown>[] {
  return all<Record<string, unknown>>(
    db.prepare(
      `SELECT ${group} AS "group", COUNT(*) AS requests, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens,
              SUM(cost_usd) AS cost_usd, SUM(price_source = 'unknown') AS unpriced_requests,
              SUM(cached_tokens) AS cached_tokens, SUM(reasoning_tokens) AS reasoning_tokens,
              SUM(status != 'ok') AS failed_requests, CAST(AVG(latency_ms) AS INTEGER) AS avg_latency_ms,
              MAX(latency_ms) AS max_latency_ms
         FROM usage_events ${whereSql(where)} GROUP BY ${group} ORDER BY cost_usd DESC`,
    ),
    ...params,
  );
}

export function parseBucketMs(raw: string | undefined): number {
  const bucketMs = Math.floor(Number(raw));
  if (!Number.isFinite(bucketMs) || bucketMs < 1000) {
    throw new HttpError(400, "invalid_request", "bucket_ms must be an integer of at least 1000");
  }
  return bucketMs;
}

/**
 * Non-empty buckets only, aligned to multiples of `bucketMs` since the epoch; the UI fills gaps.
 * With `group` each bucket is split per group and rows carry a `group`.
 */
export function queryTimeline(
  db: Db,
  bucketMs: number,
  group: GroupColumn | null,
  { where, params }: UsageWhere,
): Record<string, unknown>[] {
  return all<Record<string, unknown>>(
    db.prepare(
      `SELECT CAST(ts / ${bucketMs} AS INTEGER) * ${bucketMs} AS ts, ${group ? `${group} AS "group", ` : ""}COUNT(*) AS requests,
              SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, SUM(cost_usd) AS cost_usd,
              SUM(CASE WHEN status = 'ok' THEN 0 ELSE 1 END) AS failed_requests
         FROM usage_events ${whereSql(where)} GROUP BY ${group ? "1, 2" : "1"} ORDER BY 1`,
    ),
    ...params,
  );
}
