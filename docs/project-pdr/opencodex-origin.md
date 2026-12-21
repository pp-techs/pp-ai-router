# opencodex origin

Part of the provider layer is **adapted from [lidge-jun/opencodex](https://github.com/lidge-jun/opencodex)** (MIT licence). This page records what that project is, what was taken, what was left behind, and the rules for keeping the attribution correct.

## What opencodex is

Per its own README: a "universal provider proxy for OpenAI Codex & Claude Code". It is a local, single-user proxy (`ocx start`, dashboard on `localhost:10100`) that translates Codex's **Responses API** into whatever an upstream provider speaks, so Codex, Claude Code, Claude Desktop and Grok Build can run any LLM. It also manages a ChatGPT account pool for Codex auth. It is a CLI/desktop tool, not a hosted gateway.

## How pp-ai-router relates

|                 | opencodex                                 | pp-ai-router                                                                   |
| --------------- | ----------------------------------------- | ------------------------------------------------------------------------------ |
| Deployment      | Local proxy / desktop app for one user    | Self-hosted server (one Docker image, SQLite) for many clients                 |
| Client protocol | Codex Responses API (plus Claude Code)    | OpenAI `POST /v1/chat/completions` and Anthropic `POST /v1/messages`           |
| Client identity | The local user                            | Virtual keys (`sk-pp-…`) with limits and budgets                               |
| Upstream auth   | Local accounts, local `kiro-cli` database | Credentials pool per provider, encrypted with `MASTER_KEY`, admin-driven OAuth |
| Reused from it  | The upstream wire knowledge (below)       | Provider adapters that translate canonical chat-completions to each upstream   |

pp-ai-router is **not** a fork: the router, governance, pool, pricing, admin API and admin UI are original. Only the per-provider protocol translation was ported.

**Last synced with upstream**: opencodex `42c725fd5` on `dev` (2026-12-21) for the `anthropic`, `claude-subscription`, `antigravity`, `chatgpt-subscription` and `kiro` adapters; oh-my-pi compared at `4428cb0c56`, 2026-12-21; pi compared at `8c9aa787a` (1.10.0), 2026-12-21. Use these commits as the base for the next `git diff`.

**This sync** (2026-12-21): three upstream changes ported. (1) opencodex `a24b8fb96`: a `session` row of the Claude usage `limits[]` flagged `is_active: false` no longer publishes a `5h` window (the stale percentage could park an account whose 5-hour window is not running) and counts as a declared-inactive gate for `complete`; an inactive `weekly_all` still gates. (2) pi `ad224e730`: the Codex `User-Agent` now ends with pi's client token, `pi/1.10.0 (<platform>; <runtime>; <arch>) pi-ai`. (3) A correction found while diffing omp's bundle: `gpt-6.2-sol` has a 500k context window there (it was listed with the 272k fallback). Nothing else changed in the sign-in, refresh, header, request-body, model or error handling of the five adapters in the three upstreams. Not ported: opencodex's inactive scoped (`weekly_scoped`, `is_active: false`) rows (`937c8192f`, older than the previous base), Vertex orphan tool results, the `ChatGPT` account-id claim fallbacks (our `jwt.ts` follows omp/pi), the Kiro text-fallback retry snapshot; omp's `usage_limit_reached` reset suffix and `upstream_stream_truncated` retry code (the router has no in-process retry), its fast-mode and between-tools changes (never sent here) and the `credit balance is too low` rotation for the `anthropic` API-key provider; pi's OAuth landing-page and Radius changes.

## What was adapted

Every adapted file starts with an `// Adapted from … (MIT)` header naming its reference (51 files under `apps/server/src/providers/`: 33 opencodex, 18 oh-my-pi). The port target is the canonical OpenAI chat-completions shape used by `ProviderAdapter` (`providers/adapter.ts`), instead of opencodex's Responses-API front end.

| Provider               | Adapted files                                                                                                                                                                           | Reference behaviour kept                                                                                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `anthropic`            | `anthropic.ts`, `anthropic/{model-contract,request,response}.ts`                                                                                                                        | Messages API translation, thinking/adaptive effort rules, signed `thinking_blocks`, history repair                                                                       |
| `claude-subscription`  | `claude-subscription/{adapter,constants,oauth,quota,wire}.ts`                                                                                                                           | Claude Pro/Max PKCE paste login, refresh, usage windows, model discovery, Claude Code request identity. **Primary reference: oh-my-pi** (see below)                      |
| `antigravity`          | `antigravity/{adapter,constants,models,oauth,progress-history,quota,replay,request,stream,tool-schema,wire-compiler}.ts`                                                                | Cloud Code Assist `v1internal` wire format, model-name mapping, tool-schema reduction, thought-signature replay, PKCE paste login                                        |
| `chatgpt-subscription` | `chatgpt-subscription/{adapter,constants,errors,jwt,models,oauth,quota,request,stream,wire}.ts`                                                                                         | ChatGPT PKCE paste login and refresh, Responses request/SSE translation to chat completions, `wham/usage` windows. **Primary reference: oh-my-pi** (see below)           |
| `kiro`                 | `kiro/{adapter,errors,events,eventstream,models,oauth,quota,reasoning,request,stream,structured-output,structured-output-json,structured-output-schema,think-tags,tools,usage,wire}.ts` | CodeWhisperer streaming request/response mapping, AWS event-stream decoding, SSO OIDC device login, region fallback, token-usage heuristics, structured-output emulation |

Quota (`kiro/quota.ts` from `src/providers/kiro-usage.ts`, `antigravity/quota.ts` from `src/providers/quota/antigravity.ts`, `claude-subscription/quota.ts` from `src/providers/quota/vendor-probes-oauth.ts`) ports only the upstream calls and response parsing. The service around it (`src/quota/`: cache, parking in the pool, admin API, UI) is original.

**Primary reference for `claude-subscription` and `chatgpt-subscription`: [can1357/oh-my-pi](https://github.com/can1357/oh-my-pi) (MIT, `packages/ai`, compared at `4428cb0c56`, 2026-12-21)**. It tracks the real Claude Code and Codex CLI clients more closely than opencodex, so where the two differ these providers follow oh-my-pi, and opencodex is used only for what omp does not cover. Both providers follow omp for OAuth (client, scopes, exchange/refresh bodies, expiry skew, refusal classification), request identity (user agent, versions, betas, headers, `originator`), request body shaping, error mapping, usage/quota parsing and model data. Claude also follows omp for the billing block with the XXH64 `cch` attestation, the `You are Claude Code…` identity, `?beta=true`, `metadata.user_id`, the `_` tool prefix, `claude_code_version_too_old` adoption and the `claude_cli/bootstrap` identity fallback; ChatGPT for the `/codex/responses` path, `client_metadata`, tool-schema sanitising and call-id repair. omp has no recorded base commit of its own: the sha above is the release this sync compared against, so compare the next sync with omp's HEAD and update it. Divergences (no omp agent features, gateway, KDL rule engine, pools or fallback) are listed in the README section of each provider.

**[earendil-works/pi](https://github.com/earendil-works/pi) (MIT, `packages/ai`, compared at `8c9aa787a`, 2026-12-21) overrides oh-my-pi** for these parts: the `claude-subscription` sign-in and refresh (`auth/oauth/anthropic.ts`), and the `chatgpt-subscription` sign-in, refresh, request headers and request body (`auth/oauth/openai-codex.ts`, `api/openai-codex-responses.ts`, `api/openai-responses-shared.ts`, `utils/identity.ts`). A sync takes those from pi and must not re-apply omp's changes to them. The Claude request identity stays on oh-my-pi on purpose: pi warns that its Claude subscription requests draw from paid extra usage. `PI_VERSION` in `chatgpt-subscription/constants.ts` follows the pi-ai package version.

Not adapted (original to this repo): `quota/`, `providers/openai-compat.ts`, `providers/chunks.ts`, `providers/model-list.ts`, `providers/anthropic/json.ts`, `providers/antigravity/json.ts`.

## What was deliberately not ported

These exist in opencodex for its Codex/Responses front end or local-machine integration (details in `apps/server/README.md`, section Kiro):

- the private "final answer" completion tool and text-fallback retry
- Responses continuations and reasoning-blob replay (`signature` / `redactedContent` are dropped)
- per-conversation token calibration and image re-encoding
- the process-wide 429 throttle gate and connection-reset retries (the gateway's failover covers them)
- reading or rotating the local `kiro-cli` database, account leases/failover, quota-based routing rank, on-disk quota verdicts, passive quota observation, the pinned outbound transport for quota probes

## Rules for contributors

- **Keep the header.** New files derived from opencodex code get `// Adapted from lidge-jun/opencodex (MIT)`; a file ported from a specific reference path may add it (`kiro/models.ts` does: `src/providers/kiro-models.ts`). Do not strip it when refactoring an adapted file.
- **Diverge on purpose, document it.** When behaviour differs from the reference, say so in the provider's section of `apps/server/README.md` ("Not ported" / "like the reference").
- **Reference quirks are contract.** Model-name mappings, constants and heuristics (Kiro token estimates, Antigravity model ids) follow the reference; check upstream opencodex before "fixing" them, because they mimic undocumented vendor clients.
- **Licence.** opencodex is MIT. The repo currently has no `LICENSE` or `NOTICE` file; the per-file header is the only attribution besides the READMEs. [TBD: confirm with the maintainers whether a `NOTICE` with the upstream copyright line should be added.]
- **Not official APIs.** Kiro and Antigravity adapters mimic vendor clients; the vendors can change or block them at any time (stated in `apps/server/README.md`).
