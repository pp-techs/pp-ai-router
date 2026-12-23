import type { Context } from "hono";
import * as z from "zod";
import type { Config } from "../config.ts";
import { errorBody, HttpError } from "../errors.ts";
import { formatWindow, listEffectiveLimits, type UsageMeter } from "../governance/limits.ts";
import {
  isModelAllowed,
  type VirtualKey,
  type VirtualKeyStore,
} from "../governance/virtual-keys.ts";
import {
  CONCURRENT_LIMIT_COOLDOWN_MS,
  isConcurrentRequestLimit,
} from "../pool/concurrent-limit.ts";
import type { CredentialPool, FailureKind } from "../pool/pool.ts";
import type { PricingStore } from "../pricing/store.ts";
import type { ModelPrice, Usage } from "../pricing/types.ts";
import { ZERO_USAGE } from "../pricing/types.ts";
import type { ProviderAdapter } from "../providers/adapter.ts";
import {
  CredentialUnavailableError,
  type ResolvedAuth,
  type TokenManager,
} from "../oauth/token-manager.ts";
import type { Registry, Target } from "../registry.ts";
import { mergeHeaders } from "../upstream-headers.ts";
import type { Db } from "../db/database.ts";
import type { Accounting, EventStatus } from "./accounting.ts";
import {
  type AttemptTrace,
  describeError,
  errorExcerpt,
  type RequestSummary,
  summarizeRequest,
  upstreamRequestId,
} from "./trace.ts";
import { parseOpenAiUsage, tapStream } from "./usage.ts";
import type { Logger } from "../logger.ts";
import type { QuotaService } from "../quota/service.ts";

export interface GatewayDeps {
  config: Pick<Config, "UPSTREAM_TIMEOUT_MS" | "UNPRICED_MODELS">;
  db: Db;
  keys: VirtualKeyStore;
  meter: UsageMeter;
  registry: Registry;
  pool: CredentialPool;
  pricing: PricingStore;
  accounting: Accounting;
  log: Logger;
  tokens: TokenManager;
  quota: QuotaService;
  adapters: Readonly<Record<string, ProviderAdapter>>;
  now?: () => number;
}

const requestSchema = z.looseObject({
  model: z.string().min(1),
  messages: z.array(z.unknown()).min(1),
  stream: z.boolean().optional(),
  stream_options: z.looseObject({}).optional(),
  user: z.string().optional(),
  prompt_cache_key: z.string().optional(),
});

const MAX_UPSTREAM_ERROR_CHARS = 500;
const REQUEST_ID = "x-request-id";

function bearer(c: Context): string | null {
  const header = c.req.header("authorization");
  if (header?.toLowerCase().startsWith("bearer ")) return header.slice(7).trim() || null;
  return c.req.header("x-api-key")?.trim() || null;
}

function retryAfterMs(res: Response, now: number): number | undefined {
  const raw = res.headers.get("retry-after");
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(raw);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

/** Status -> how to treat the credential. `null` means the failure is the caller's, not the key's. */
function classify(status: number): FailureKind | null {
  if (status === 401) return "auth";
  if (status === 403) return "forbidden";
  if (status === 429) return "rate_limited";
  if (status === 408 || status >= 500) return "server_error";
  return null;
}

const pricingCandidates = (t: Target) => [`${t.provider}/${t.model}`, t.model];

/** What the pipeline needs from a request, whatever wire format the client spoke. */
export type ChatBody = z.infer<typeof requestSchema>;

/**
 * The shared request pipeline: limits -> route -> pick credential -> upstream -> account.
 * It speaks canonical OpenAI chat completions; `/v1/chat/completions` calls it directly and
 * `/v1/messages` translates to and from it.
 */
export interface Pipeline {
  now(): number;
  log: Logger;
  /** Resolves the virtual key from `Authorization: Bearer` / `x-api-key`; throws 401. */
  authenticate(c: Context, at: number): VirtualKey;
  run(c: Context, key: VirtualKey, body: ChatBody, startedAt: number): Promise<Response>;
  /** Audits a body refused before `run` because it is malformed; `raw` is whatever the client sent. */
  refused(c: Context, key: VirtualKey, raw: unknown, error: HttpError, startedAt: number): void;
}

export function createPipeline(deps: GatewayDeps): Pipeline {
  const now = deps.now ?? Date.now;

  function authenticate(c: Context, at: number): VirtualKey {
    const secret = bearer(c);
    const key = secret ? deps.keys.authenticate(secret, at) : null;
    if (!key)
      throw new HttpError(401, "invalid_api_key", "Missing, unknown, disabled or expired API key.");
    return key;
  }

  async function run(
    c: Context,
    key: VirtualKey,
    body: ChatBody,
    startedAt: number,
  ): Promise<Response> {
    const requestedModel = body.model;
    const stream = body.stream === true;
    const choices = typeof body.n === "number" ? body.n : 1;

    if (!isModelAllowed(key, requestedModel)) {
      throw new HttpError(
        403,
        "model_not_allowed",
        `This API key may not use model "${requestedModel}".`,
      );
    }
    const exceeded = deps.meter.firstExceeded(
      listEffectiveLimits(deps.db, key),
      startedAt,
      requestedModel,
    );
    if (exceeded) {
      const { limit, used, resetsAt } = exceeded;
      throw new HttpError(
        429,
        "limit_exceeded",
        `${limit.groupId === null ? "Key" : "Key group"} limit reached: ${limit.metric} ${used} / ${limit.max} per ${formatWindow(limit.windowSec)}${limit.model === null ? "" : ` for ${limit.model}`}.`,
        {
          limit: {
            id: limit.id,
            scope: limit.groupId === null ? "key" : "group",
            sharing: limit.sharing,
            metric: limit.metric,
            window: formatWindow(limit.windowSec),
            mode: limit.mode,
            model: limit.model,
            max: limit.max,
            used,
          },
          resets_at: resetsAt,
          retry_after:
            resetsAt === null ? null : Math.max(1, Math.ceil((resetsAt - startedAt) / 1000)),
        },
      );
    }

    const targets = deps.registry.resolve(requestedModel);
    const sessionId = c.req.header("x-session-id") ?? body.prompt_cache_key;
    const stickyKey = sessionId ?? body.user;
    // One client-facing request keeps a single upstream deadline across every target/credential
    // retry, so N retries cannot stack N full timeout windows onto the one connection Cloudflare
    // is holding open.
    const deadline = startedAt + deps.config.UPSTREAM_TIMEOUT_MS;
    type Attempt = { target: Target; credentialId?: string };
    /** The last attempt that failed; `answered` tells an HTTP status apart from a network error. */
    let lastUpstream: {
      status: number;
      message: string;
      attempt: Attempt;
      answered: boolean;
    } | null = null;
    let earliestRetry: number | null = null;
    let sawUnpriced = false;
    let reached: Attempt | null = null;
    const attempts: AttemptTrace[] = [];
    const summary = summarizeRequest(body, c.req.header("content-length"));

    /**
     * Audits a request that ends without a response, against `attempt` or else the last target it
     * reached. A client that has already left is a 499 whatever upstream did meanwhile.
     */
    const failed = (
      statusCode: number,
      error: string,
      {
        attempt = reached,
        upstreamStatus,
      }: { attempt?: Attempt | null; upstreamStatus?: number } = {},
    ) => {
      const left = c.req.raw.signal.aborted;
      deps.accounting.recordFailure({
        keyId: key.id,
        model: requestedModel,
        stream,
        statusCode: left ? 499 : statusCode,
        error: left ? "client_closed_request" : error,
        upstreamStatus,
        latencyMs: now() - startedAt,
        providerId: attempt?.target.provider,
        upstreamModel: attempt?.target.model,
        credentialId: attempt?.credentialId,
        trace: { attempts: attempts.length > 0 ? attempts : undefined, request: summary },
      });
    };

    if (targets.length === 0) {
      failed(404, "model_not_found");
      throw new HttpError(
        404,
        "model_not_found",
        deps.registry.isDisabled(requestedModel)
          ? `Model "${requestedModel}" is disabled.`
          : `No provider route for model "${requestedModel}".`,
      );
    }

    for (const target of targets) {
      const provider = deps.registry.provider(target.provider);
      const adapter = provider && deps.adapters[provider.type];
      if (!provider || !adapter) continue;

      const price = deps.pricing.lookup(pricingCandidates(target));
      if (!price && deps.config.UNPRICED_MODELS === "reject") {
        sawUnpriced = true;
        continue;
      }

      reached = { target };
      const upstreamBody: Record<string, unknown> = { ...body, model: target.model };
      if (stream) upstreamBody.stream_options = { ...body.stream_options, include_usage: true };

      const tried = new Set<string>();
      const scope = adapter.modelScope?.(target.model);
      for (let attempt = 0; attempt < provider.maxKeyAttempts; attempt++) {
        const acquired = deps.pool.acquire(target.provider, {
          model: target.model,
          scope,
          exclude: tried,
          stickyKey,
        });
        if ("error" in acquired) {
          if (acquired.error === "no_credential" && acquired.retryAt !== null) {
            earliestRetry = Math.min(earliestRetry ?? Infinity, acquired.retryAt);
          }
          // After a failed attempt this only means there is no other credential to turn to.
          if (tried.size === 0) {
            attempts.push({
              provider: target.provider,
              model: target.model,
              failure: acquired.error,
              retry_at: ("retryAt" in acquired && acquired.retryAt) || undefined,
            });
          }
          break;
        }
        const { lease } = acquired;
        const credentialId = lease.credential.id;
        tried.add(credentialId);
        reached = { target, credentialId };
        const headers = mergeHeaders(provider.headers, lease.credential.headers);
        // Whatever upstream may echo back in an error; custom headers can carry keys too.
        const secrets = Object.values(headers ?? {});
        const attemptedAt = now();
        const trace = (
          outcome: Pick<AttemptTrace, "status" | "failure" | "error" | "request_id">,
        ) =>
          attempts.push({
            provider: target.provider,
            model: target.model,
            credential_id: credentialId,
            ...outcome,
            latency_ms: now() - attemptedAt,
          });

        const send = async (auth: ResolvedAuth): Promise<Response> => {
          secrets.push(auth.token);
          const remaining = deadline - now();
          if (remaining <= 0) throw new Error("upstream timeout");
          const timeout = new AbortController();
          const timer = setTimeout(() => timeout.abort(new Error("upstream timeout")), remaining);
          try {
            return await adapter.call({
              baseUrl: provider.baseUrl,
              token: auth.token,
              meta: auth.meta,
              headers,
              body: upstreamBody,
              stream,
              sessionId,
              signal: AbortSignal.any([timeout.signal, c.req.raw.signal]),
              observe: (allowance) => deps.quota.observe(credentialId, allowance),
            });
          } finally {
            clearTimeout(timer);
          }
        };

        let res: Response;
        try {
          let auth = await deps.tokens.resolve(lease.credential, provider.type);
          res = await send(auth);
          if (res.status === 401 && lease.credential.auth.type === "oauth") {
            // The access token may simply have been revoked/rotated early: refresh once before giving up on the account.
            await res.body?.cancel().catch(() => {});
            auth = await deps.tokens.refreshNow(lease.credential, provider.type);
            res = await send(auth);
          }
        } catch (error) {
          lease.release();
          if (c.req.raw.signal.aborted) {
            failed(499, "client_closed_request");
            throw new HttpError(499, "client_closed_request", "Client closed the request.");
          }
          // A terminal OAuth failure already retired the credential; anything else is worth a cooldown.
          if (!(error instanceof CredentialUnavailableError && error.terminal))
            lease.fail("server_error");
          const reason = errorExcerpt(describeError(error), secrets);
          trace({
            failure:
              error instanceof CredentialUnavailableError
                ? "credential_unavailable"
                : "no_response",
            error: reason,
          });
          // Once the shared deadline is gone, every remaining target/credential would just time out
          // again immediately; stop retrying and return a clean 504 instead of a confusing 502 chain.
          if (now() >= deadline) {
            failed(504, "upstream_timeout");
            throw new HttpError(
              504,
              "upstream_timeout",
              `Upstream did not respond within ${deps.config.UPSTREAM_TIMEOUT_MS}ms. For long completions, use stream: true.`,
            );
          }
          lastUpstream = {
            status: 502,
            message: (error as Error).message,
            attempt: { target, credentialId },
            answered: false,
          };
          deps.log.warn("upstream call failed", {
            provider: target.provider,
            credential: credentialId,
            error: reason,
          });
          continue;
        }

        const failure = res.ok ? null : classify(res.status);
        const requestId = upstreamRequestId(res);
        if (res.ok) {
          lease.ok();
          return respond({
            res,
            stream,
            key,
            target,
            requestedModel,
            credentialId,
            price,
            lease,
            startedAt,
            signal: c.req.raw.signal,
            choices,
            attempts,
            summary,
            secrets,
          });
        }
        if (failure === null) {
          // 400/404/422...: the request itself is wrong; retrying elsewhere will not help.
          const text = await res.text().catch(() => "");
          lease.release();
          const reason = errorExcerpt(text, secrets);
          trace({
            status: res.status,
            failure: "request_rejected",
            error: reason,
            request_id: requestId,
          });
          failed(res.status, "upstream_rejected", { upstreamStatus: res.status });
          deps.log.warn("upstream rejected request", {
            provider: target.provider,
            credential: credentialId,
            status: res.status,
            error: reason,
            request_id: requestId,
          });
          return new Response(text || null, { status: res.status, headers: passHeaders(res) });
        }

        const body = await res.text().catch(() => "");
        // The whole body: a billing or reset clause anywhere in it rules a burst limit out.
        const concurrent = isConcurrentRequestLimit(res.status, body);
        const kind = concurrent ? "rate_limited" : failure;
        lease.fail(
          kind,
          retryAfterMs(res, now()) ?? (concurrent ? CONCURRENT_LIMIT_COOLDOWN_MS : undefined),
        );
        lease.release();
        // A 429 from a subscription account usually means its allowance is spent: find out (at most
        // once a minute per account) so the pool can park it until the quota resets.
        if (kind === "rate_limited" && !concurrent)
          void deps.quota.get(credentialId, { maxAgeMs: 60_000 });
        const reason = errorExcerpt(body, secrets);
        trace({ status: res.status, failure: kind, error: reason, request_id: requestId });
        lastUpstream = {
          status: res.status,
          message: body.slice(0, MAX_UPSTREAM_ERROR_CHARS),
          attempt: { target, credentialId },
          answered: true,
        };
        deps.log.warn("upstream failure", {
          provider: target.provider,
          credential: credentialId,
          status: res.status,
          failure: kind,
          error: reason,
          request_id: requestId,
        });
      }
    }

    if (lastUpstream) {
      const { attempt, answered, status } = lastUpstream;
      failed(502, "upstream_error", { attempt, upstreamStatus: answered ? status : undefined });
      throw new HttpError(502, "upstream_error", "All upstream attempts failed.", {
        upstream_status: lastUpstream.status,
        upstream_message: lastUpstream.message,
      });
    }
    if (sawUnpriced) {
      failed(422, "model_unpriced");
      throw new HttpError(
        422,
        "model_unpriced",
        `No price known for "${requestedModel}" and UNPRICED_MODELS=reject.`,
      );
    }
    failed(503, "no_available_credential");
    const retryIn =
      earliestRetry === null ? null : Math.max(1, Math.ceil((earliestRetry - now()) / 1000));
    throw new HttpError(
      503,
      "no_available_credential",
      "No upstream credential is currently available.",
      {
        retry_after: retryIn,
      },
    );
  }

  function respond(ctx: {
    res: Response;
    stream: boolean;
    key: VirtualKey;
    target: Target;
    requestedModel: string;
    credentialId: string;
    price: ModelPrice | null;
    lease: { release(): void };
    startedAt: number;
    signal: AbortSignal;
    choices: number;
    attempts: AttemptTrace[];
    summary: RequestSummary | undefined;
    secrets: readonly string[];
  }): Response | Promise<Response> {
    const { res, stream, key, target, requestedModel, credentialId, price, lease, startedAt } = ctx;
    const clientLeft = () => ctx.signal.aborted;

    const record = (usage: Usage | null, status: EventStatus, error?: string) => {
      try {
        const final: EventStatus = status === "ok" && usage === null ? "no_usage" : status;
        deps.accounting.record({
          keyId: key.id,
          providerId: target.provider,
          credentialId,
          model: requestedModel,
          upstreamModel: target.model,
          usage: usage ?? ZERO_USAGE,
          price,
          stream,
          status: final,
          latencyMs: now() - startedAt,
          error: error === undefined ? undefined : errorExcerpt(error, ctx.secrets),
          trace: {
            // Failures the request survived by moving on to another credential or target.
            attempts: ctx.attempts.length > 0 ? ctx.attempts : undefined,
            request: final === "ok" ? undefined : ctx.summary,
            upstream_request_id: upstreamRequestId(res),
          },
        });
      } catch (error) {
        deps.log.error("failed to record usage", { key: key.id, error: (error as Error).message });
      }
    };
    const headers = passHeaders(res);
    headers.set("x-router-provider", target.provider);

    if (stream && res.body) {
      const tapped = tapStream(
        res.body,
        ({ usage, end, error }) => {
          lease.release();
          if (error) warnBroken(error);
          record(usage, end, error);
        },
        { choices: ctx.choices, clientLeft },
      );
      headers.set("cache-control", "no-cache");
      headers.set("x-accel-buffering", "no");
      return new Response(tapped, { status: res.status, headers });
    }

    return res.text().then(
      (text) => {
        lease.release();
        let usage: Usage | null = null;
        try {
          usage = parseOpenAiUsage((JSON.parse(text) as { usage?: unknown }).usage);
        } catch {
          // Non-JSON 200 body: pass through, bill nothing.
        }
        record(usage, "ok");
        return new Response(text, { status: res.status, headers });
      },
      (error: Error) => {
        lease.release();
        if (clientLeft()) {
          record(null, "aborted");
          throw new HttpError(499, "client_closed_request", "Client closed the request.");
        }
        const reason = describeError(error);
        warnBroken(reason);
        record(null, "error", reason);
        throw new HttpError(502, "upstream_error", `Upstream body failed: ${error.message}`);
      },
    );

    function warnBroken(error: string) {
      deps.log.warn("upstream body failed", {
        provider: target.provider,
        credential: credentialId,
        error: errorExcerpt(error, ctx.secrets),
        after_ms: now() - startedAt,
      });
    }
  }

  function refused(
    c: Context,
    key: VirtualKey,
    raw: unknown,
    error: HttpError,
    startedAt: number,
  ): void {
    const { model, stream } = (raw ?? {}) as { model?: unknown; stream?: unknown };
    deps.accounting.recordFailure({
      keyId: key.id,
      model: typeof model === "string" && model ? model.slice(0, 200) : null,
      stream: stream === true,
      statusCode: error.status,
      error: error.code,
      latencyMs: now() - startedAt,
      trace: {
        message: errorExcerpt(error.message),
        request: summarizeRequest(raw, c.req.header("content-length")),
      },
    });
  }

  return { now, log: deps.log, authenticate, run, refused };
}

/** `POST /v1/chat/completions`: auth -> parse -> shared pipeline. */
export function createChatHandler(pipeline: Pipeline) {
  return async function chat(c: Context): Promise<Response> {
    const startedAt = pipeline.now();
    const key = pipeline.authenticate(c, startedAt);
    const raw: unknown = await c.req.json().catch(() => null);
    const parsed = requestSchema.safeParse(raw);
    if (!parsed.success) {
      const error = new HttpError(400, "invalid_request", z.prettifyError(parsed.error));
      pipeline.refused(c, key, raw, error, startedAt);
      throw error;
    }
    return pipeline.run(c, key, parsed.data, startedAt);
  };
}

function passHeaders(res: Response): Headers {
  const headers = new Headers();
  for (const name of ["content-type", "retry-after", REQUEST_ID]) {
    const value = res.headers.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

/** Maps any thrown error to the OpenAI-style envelope; Retry-After is derived where the cause knows it. */
export function toErrorResponse(error: unknown): {
  status: number;
  body: ReturnType<typeof errorBody>;
  headers: Record<string, string>;
} {
  if (error instanceof HttpError) {
    const headers: Record<string, string> = {};
    const retryAfter = error.extra?.retry_after;
    if (typeof retryAfter === "number") headers["retry-after"] = String(retryAfter);
    return {
      status: error.status,
      body: errorBody(error.code, error.message, error.extra),
      headers,
    };
  }
  return { status: 500, body: errorBody("internal_error", "Internal server error."), headers: {} };
}
