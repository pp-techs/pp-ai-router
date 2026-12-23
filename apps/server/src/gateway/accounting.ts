import { transaction, type Db } from "../db/database.ts";
import type { UsageMeter } from "../governance/limits.ts";
import type { CredentialPool } from "../pool/pool.ts";
import { computeCost } from "../pricing/cost.ts";
import type { ModelPrice, Usage } from "../pricing/types.ts";
import type { AuditLogStore } from "../audit/store.ts";
import type { RequestTrace } from "./trace.ts";

export type EventStatus = "ok" | "aborted" | "error" | "no_usage";

export interface UsageRecord {
  keyId: string;
  providerId: string;
  credentialId: string;
  model: string;
  upstreamModel: string;
  usage: Usage;
  price: ModelPrice | null;
  stream: boolean;
  status: EventStatus;
  latencyMs: number;
  /** Why the response broke off, for the audit log. */
  error?: string;
  /** Diagnostics for the audit log. */
  trace?: RequestTrace;
}

/** A request that got no response to bill: it is audited, and stays out of the ledger and limits. */
export interface FailureRecord {
  keyId: string;
  /** Null when the body named none. */
  model: string | null;
  stream: boolean;
  /** What the client was answered with; 499 when it left first. */
  statusCode: number;
  error: string;
  latencyMs: number;
  providerId?: string;
  credentialId?: string;
  upstreamModel?: string;
  upstreamStatus?: number;
  /** Diagnostics for the audit log. */
  trace?: RequestTrace;
}

const AUDIT_STATUS_CODE: Record<EventStatus, number> = {
  ok: 200,
  aborted: 499,
  error: 502,
  no_usage: 502,
};

/** Writes the ledger row, bumps the key's buckets and feeds the pool's balancing counters. */
export class Accounting {
  readonly #db: Db;
  readonly #meter: UsageMeter;
  readonly #pool: CredentialPool;
  readonly #audit?: AuditLogStore;
  readonly #now: () => number;

  constructor(
    db: Db,
    meter: UsageMeter,
    pool: CredentialPool,
    now: () => number = Date.now,
    audit?: AuditLogStore,
  ) {
    this.#db = db;
    this.#meter = meter;
    this.#pool = pool;
    this.#now = now;
    this.#audit = audit;
  }

  record(r: UsageRecord): number {
    const now = this.#now();
    const cost = r.price ? computeCost(r.price, r.usage) : 0;
    transaction(this.#db, () => {
      this.#db
        .prepare(
          `INSERT INTO usage_events (ts, key_id, provider_id, credential_id, model, upstream_model, input_tokens,
             output_tokens, cached_tokens, cache_write_tokens, reasoning_tokens, cost_usd, price_source, stream, status, latency_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          now,
          r.keyId,
          r.providerId,
          r.credentialId,
          r.model,
          r.upstreamModel,
          r.usage.promptTokens,
          r.usage.completionTokens,
          r.usage.cachedTokens,
          r.usage.cacheWriteTokens,
          r.usage.reasoningTokens,
          cost,
          r.price?.source ?? "unknown",
          r.stream ? 1 : 0,
          r.status,
          r.latencyMs,
        );
      this.#meter.record(
        r.keyId,
        {
          model: r.model,
          requests: 1,
          inputTokens: r.usage.promptTokens,
          outputTokens: r.usage.completionTokens,
          costUsd: cost,
        },
        now,
      );
    });
    this.#pool.recordTokens(r.credentialId, r.usage.promptTokens + r.usage.completionTokens);
    this.#audit?.record({
      category: "gateway",
      action: "gateway.request",
      actor: r.keyId,
      targetType: "model",
      targetId: r.model,
      status: r.status === "ok" ? "success" : "failure",
      statusCode: AUDIT_STATUS_CODE[r.status],
      latencyMs: r.latencyMs,
      details: {
        provider_id: r.providerId,
        credential_id: r.credentialId,
        upstream_model: r.upstreamModel,
        input_tokens: r.usage.promptTokens,
        output_tokens: r.usage.completionTokens,
        cost_usd: cost,
        stream: r.stream,
        status: r.status,
        error: r.error,
        ...r.trace,
      },
    });
    return cost;
  }

  recordFailure(r: FailureRecord): void {
    this.#audit?.record({
      category: "gateway",
      action: "gateway.request",
      actor: r.keyId,
      targetType: "model",
      targetId: r.model,
      status: "failure",
      statusCode: r.statusCode,
      latencyMs: r.latencyMs,
      details: {
        provider_id: r.providerId,
        credential_id: r.credentialId,
        upstream_model: r.upstreamModel,
        upstream_status: r.upstreamStatus,
        stream: r.stream,
        status: r.statusCode === 499 ? "aborted" : "error",
        error: r.error,
        ...r.trace,
      },
    });
  }
}
