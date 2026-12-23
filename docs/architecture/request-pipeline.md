# Request pipeline

Both client endpoints share one pipeline (`createPipeline` in `apps/server/src/gateway/chat.ts`) that speaks canonical OpenAI chat-completions.

```mermaid
flowchart TD
  C1["POST /v1/chat/completions"] --> P
  C2["POST /v1/messages"] -->|"Anthropic -> OpenAI"| P
  P["authenticate virtual key"] --> M["model allowed? (allowed_models globs)"]
  M --> L["limits check (UsageMeter: key + key-group limits)"]
  L --> R["Registry.resolve: alias targets or provider/model"]
  R --> T["next target"]
  T --> A["CredentialPool.acquire (lease)"]
  A --> K["TokenManager.resolve (API key or fresh OAuth token)"]
  K --> U["adapter.call -> upstream"]
  U -->|"2xx"| Z["respond + Accounting.record"]
  U -->|"401 oauth"| F["refreshNow, retry once"] --> U
  U -->|"429/5xx/403/network"| D["lease.fail -> cooldown, next credential"] --> A
  D -->|"attempts exhausted"| T
```

## Steps and failure behaviour

1. **Auth**: `Authorization: Bearer sk-pp-…` or `x-api-key`; unknown/disabled/expired -> 401 `invalid_api_key`.
2. **Model allow-list**: 403 `model_not_allowed`.
3. **Limits**: first exceeded limit that governs the requested model (a limit's optional `model` glob; null = all models) -> 429 `limit_exceeded` with `resets_at`/`retry_after`.
4. **Route**: aliases expand to ordered targets (later = fallback); `provider/model` addresses one provider; targets whose model is disabled (`disabled_models`) are skipped, so an alias falls back past them; nothing left -> 404 `model_not_found` ("is disabled" when the model exists but is switched off).
5. **Per target**: price lookup (`UNPRICED_MODELS=reject` skips unpriced targets), then up to `max_key_attempts` credentials chosen by the pool, excluding ones already tried. Sticky key = `x-session-id`, `prompt_cache_key` or `user`.
6. **Upstream call** with `UPSTREAM_TIMEOUT_MS` (time to headers) combined with the client abort signal. Streaming adds `stream_options.include_usage`. The call carries the provider's custom headers merged with the chosen credential's overrides (see [provider-adapters.md](provider-adapters.md)).
7. **Classification** (`classify`): 429 rate-limited, 5xx server error, 403 forbidden (a 403 or 429 naming a concurrent-request limit is a few seconds of rate limiting instead, `pool/concurrent-limit.ts`), 401 auth; others (400/404/422) are the caller's fault and are returned without retry.
8. **Response**: `x-router-provider` header added; streams are tapped to capture usage and release the lease at the end. An answer is complete once `[DONE]`, or the usage plus a `finish_reason` for every requested choice, has passed; a client hanging up after that is `ok`, though upstream still holds the connection open. Leaving earlier is `aborted`, a broken upstream body is `error` (logged as `upstream body failed`), and a complete answer without usage is `no_usage`.
9. **Exhaustion**: 502 `upstream_error` (last upstream status/message), 422 `model_unpriced`, or 503 `no_available_credential` with `retry_after`.
10. **Audit**: a request upstream answered is recorded with status 200 (`ok`), 499 (`aborted`) or 502 (`error`, `no_usage`). Requests that end without a response (502, 503, 504 `upstream_timeout`, 499) are audited too, but stay out of the usage ledger and limits. So are caller faults with 400/404/422, whether upstream answered them (`upstream_rejected`) or the router did (`invalid_request`, `model_not_found`, `model_unpriced`). A bad API key (401), a model the key may not use (403) and a spent limit (429) are not.
11. **Diagnostics** (`gateway/trace.ts`), in the entry's `details`: `attempts` lists every upstream attempt that failed (also when a later one succeeded) with its status, upstream's error text, upstream's request id and latency, plus providers that had no credential to try and when one comes back (`retry_at`). A request that did not end `ok` also gets `request`: message and tool counts, output cap, body size and the names of the other parameters. Prompts, tool definitions and answers are never stored. Error text has credentials masked and is cut to 1,000 characters; upstream may quote a fragment of the request in it.

## `/v1/messages` (Anthropic inbound)

`gateway/messages.ts` translates the Anthropic request to the canonical body, runs the same pipeline against **any** provider type, and translates the result and errors back (`{type:"error",error:{type,message}}`). `top_k` and `thinking` are forwarded as extra fields.

## Error envelope

`HttpError` (`errors.ts`) -> `{ error: { message, type, code, ...extra } }`, shared by gateway and admin API. `app.onError` maps thrown errors via `toErrorResponse`.
