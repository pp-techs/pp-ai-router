import { Hono } from "hono";
import type { Db } from "../db/database.ts";
import { HttpError } from "../errors.ts";
import { limitView, listEffectiveLimits, type UsageMeter } from "../governance/limits.ts";
import type { VirtualKey, VirtualKeyStore } from "../governance/virtual-keys.ts";
import {
  parseBucketMs,
  queryEvents,
  querySummary,
  queryTimeline,
  usageSince,
  usageWhere,
} from "../usage/queries.ts";

export interface PortalDeps {
  db: Db;
  keys: VirtualKeyStore;
  meter: UsageMeter;
  now?: () => number;
}

/** Filters a key holder may use. Anything else (notably `key_id`) is ignored. */
const FILTERS = ["model", "q", "status", "stream", "unpriced", "until"] as const;

/**
 * Ledger columns a key holder sees. Providers, credentials and upstream model names are the
 * operator's business, and which catalog priced a request is too: only "was it priced".
 */
const EVENT_COLUMNS = `id, ts, model, input_tokens, output_tokens, cached_tokens, cache_write_tokens, reasoning_tokens,
  cost_usd, CASE price_source WHEN 'unknown' THEN 'unknown' ELSE 'known' END AS price_source, stream, status, latency_ms`;

/**
 * `/me/*`: read-only usage of the virtual key that authenticates the request. A disabled or expired
 * key cannot sign in; a key over its limits still can, which is when its owner needs this most.
 */
export function createPortalApp(deps: PortalDeps): Hono<{ Variables: { key: VirtualKey } }> {
  const { db, keys, meter } = deps;
  const now = deps.now ?? Date.now;
  const app = new Hono<{ Variables: { key: VirtualKey } }>();

  app.use("*", async (c, next) => {
    const header = c.req.header("authorization") ?? "";
    const secret = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
    const key = secret ? keys.authenticate(secret, now()) : null;
    if (!key)
      throw new HttpError(401, "invalid_api_key", "Missing, unknown, disabled or expired API key.");
    c.set("key", key);
    c.header("cache-control", "no-store");
    await next();
  });

  /** The caller's filters, pinned to the caller's key. */
  const scoped = (key: VirtualKey, q: Record<string, string | undefined>, since?: number) => {
    const filters: Record<string, string | undefined> = { key_id: key.id };
    for (const name of FILTERS) filters[name] = q[name];
    return usageWhere(filters, since, { searchUpstream: false });
  };

  const groupByModel = (value: string | undefined) => {
    if (value && value !== "model")
      throw new HttpError(400, "invalid_request", "group_by must be model");
    return value ? "model" : null;
  };

  app.get("/info", (c) => {
    const key = c.get("key");
    return c.json({
      name: key.name,
      prefix: key.prefix,
      allowed_models: key.allowedModels,
      group_allowed_models: key.groupAllowedModels,
      expires_at: key.expiresAt,
      created_at: key.createdAt,
      group:
        key.groupId === null
          ? null
          : ((
              db.prepare("SELECT name FROM key_groups WHERE id = ?").get(key.groupId) as
                | { name: string }
                | undefined
            )?.name ?? null),
      limits: listEffectiveLimits(db, key).map((l) => limitView(meter, l, now())),
    });
  });

  app.get("/usage", (c) => {
    const q = c.req.query();
    const where = scoped(c.get("key"), q, usageSince(q.since));
    return c.json({ data: queryEvents(db, EVENT_COLUMNS, q, where) });
  });

  app.get("/usage/summary", (c) => {
    const q = c.req.query();
    groupByModel(q.group_by);
    const since = usageSince(q.since, now() - 86_400_000)!;
    const data = querySummary(db, "model", scoped(c.get("key"), q, since));
    return c.json({ since, group_by: "model", data });
  });

  app.get("/usage/timeline", (c) => {
    const q = c.req.query();
    const since = usageSince(q.since, now() - 86_400_000)!;
    const bucketMs = parseBucketMs(q.bucket_ms);
    const where = scoped(c.get("key"), q, since);
    const data = queryTimeline(db, bucketMs, groupByModel(q.group_by), where);
    return c.json({ since, bucket_ms: bucketMs, data });
  });

  return app;
}
