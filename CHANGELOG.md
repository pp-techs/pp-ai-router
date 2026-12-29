# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

<!-- `bun run version-packages` adds each release's section from its changesets; edit it in the Version Packages PR. -->

## [0.40.0] — 2026-12-29

The admin UI takes bb-ui 0.10: new icons in one colour, neutral greys, smaller controls and clearer layers in dark mode.

## [0.39.0] — 2026-12-28

A lighter look for the admin UI with bb-ui 0.8: white cards with a fine edge, filled quiet buttons and fields, softer hints, rounder corners, and PP's own icons.

## [0.38.3] — 2026-12-27

Fix the "Allowed models" chip input saving models you did not enter: typing `gpt-6-mini` no longer adds `gpt-6` on the way when that is a suggestion, and pasting a list keeps the text already typed.

## [0.38.2] — 2026-12-27

"Allowed models" on API keys and key groups is now a chip input: each model id or glob is its own chip (add with Enter, comma or paste a list, remove with × or Backspace), with suggestions from your aliases and enabled models. The keys and groups tables also show one chip per model instead of a comma-separated string.

Sync subscription providers with opencodex, oh-my-pi and pi: the Codex user agent follows pi 1.12.0 (no `pi-ai` token any more), a Claude reply that ends with `schema_enforcement_failed` is reported as an error instead of a finished answer, one tool with a parameter name Claude refuses (such as `$filter`) no longer fails the whole request, a reasoning-only reply no longer wastes a Claude prompt-cache breakpoint, Kiro lists Claude Opus 5.6 and Sonnet 5.6, and Gemini tool schemas keep the type of a property that points at another one.

## [0.38.1] — 2026-12-23

Requests that turn thinking off no longer fail with a 400 on Claude Sonnet 5.6 and Opus 5.6, which refuse both `disabled` and `between_tools`: Sonnet 5.6 gets `low` effort instead, Opus 5.6 its default. A forced `tool_choice` on Opus 5.6 is now sent as `auto`, as on Opus 5.5.

## [0.38.0] — 2026-12-23

Audit entries of gateway requests now explain failures: every failed upstream attempt with its status, upstream's error message, request id and latency, network errors with their cause (timeout, DNS, connection refused), when a provider without a usable credential comes back, and a summary of the request (message and tool counts, size, parameter names). Requests rejected with 400, 404 or 422 are now audited too. The Audit page shows this in the event dialog. Prompts and answers are not stored, and credentials in error messages are masked.

## [0.37.4] — 2026-12-21

The admin console uses the kit's shared app shell, page header and status colours, so it matches Cloud Console, PP Base and PP Finance.

Sync subscription providers with opencodex, oh-my-pi and pi: a Claude subscription account whose 5-hour window is not running (`is_active: false` in its usage) is no longer parked on a stale 5-hour percentage, the Codex user agent now ends with pi's `pi-ai` client token, and GPT-6.2 Sol is listed with its 500k context window.

## [0.37.3] — 2026-12-17

The admin UI now uses the shared PP UI kit (`@pp-techs/bb-ui`) instead of its own copies of the shadcn components. Look and behaviour stay the same; toasts now come from `sonner` and dark mode from `next-themes` (the saved light, dark or system choice is kept). Installing and building needs a GitHub token with `read:packages` (`GITHUB_PACKAGES_TOKEN`).

## [0.37.2] — 2026-12-16

Stop reporting finished and abandoned requests as upstream errors. A stream the client hangs up on after the answer is complete (`[DONE]`, or a finish reason with its usage) now counts as `ok`. A client that leaves early is recorded `aborted` with status 499, also on non-stream requests. Requests that got no response (502, 503, 504 and 499) now appear in the audit log, and a broken response body is logged with its cause.

## [0.37.1] — 2026-12-14

Upgrade to Hono 5.

Update dependencies: vite-plus 1.10.0, TanStack Router and Query, ky, lucide-react, shadcn and the Geist font.

A credential refused for too many concurrent requests (HTTP 403 or 429) now cools down for a few seconds instead of being parked as forbidden.

## [0.37.0] — 2026-12-12

The admin UI now follows the PP design system: barely cool greys with one brand blue, Geist and Geist Mono, rounder compact controls (buttons, fields, menus, dialogs, tooltips, badges), filled fields, smaller headings and softer overlays. The logo tile stays monochrome.

Sync subscription providers with opencodex, oh-my-pi and pi: Kiro conversations are now cacheable (a cache point on the current turn), Claude subscription requests are resent without any `anthropic-beta` value Anthropic rejects, GPT-6.3 Astra is listed for ChatGPT and Kiro, and the Codex user agent reports pi 1.10.0.

## [0.36.0] — 2026-12-08

Add provider now opens a searchable grid of provider types, and there are 25 more API-key vendor types (SambaNova, DeepInfra, Novita, Nebius, SiliconFlow, Ollama Cloud, Kimi and GLM coding plans, Kilo, Cline and others).

## [0.35.0] — 2026-12-07

Bump lucide-react, recharts, shadcn, @tanstack/router-plugin, @vitejs/plugin-react, @changesets/cli and vite-plus (1.9.0, with vite-plus-core 8.4.0).

Add 18 vendor provider types (OpenAI, OpenRouter, Google Gemini, xAI, Groq, Cerebras, DeepSeek, Mistral, Together AI, Fireworks AI, Z.AI, Moonshot AI, MiniMax, Hugging Face, NVIDIA NIM, Vercel AI Gateway, Baseten, Xiaomi MiMo) with requests adjusted to each vendor (partly adapted from earendil-works/pi), and show provider logos in the admin UI. Messages clients now also receive reasoning that an upstream reports as `reasoning`, and Moonshot's cached tokens are counted. `openai-compat` providers send requests as before.

## [0.34.0] — 2026-12-07

Claude subscription quota is no longer wasted on uncached input. Clients that set no `cache_control` (OpenAI-style) now get cache breakpoints on the system prompt and the newest messages, and a Claude Code client's own billing and identity blocks are replaced instead of being sent a second time inside the cached prompt.

Subscription sign-in now follows the original pi agent (earendil-works/pi). Claude: sign-in shows a `code#state` to paste (no more dead `localhost` page), and the token endpoint is `platform.claude.com` with no scope on refresh; request shape is unchanged. ChatGPT: sign-in, headers and request body are pi's (`originator: pi`, zstd body, system prompts as developer items, `verbosity` defaults to `low`). Region-pinned ChatGPT workspaces must set `x-openai-internal-codex-residency` as a custom header.

## [0.33.0] — 2026-12-06

Smarter key groups. Add or remove many keys at once (Manage keys, or pick keys while creating a group; `PUT /admin/key-groups/:id/members`), and move a key to a group from its row menu. Limits can be edited in place (`PATCH /admin/limits/:id`). A group can restrict allowed models for all its keys on top of each key's own list. The keys table now shows what a key inherits: the group name, the group's allowed models, and the group's limits (an "each key" limit shows that key's own usage), and a key counts as limit-reached when a group limit is spent.

## [0.32.0] — 2026-12-06

Key group limits now have a `sharing` mode: `pool` (default, one total shared by every key in the group) or `each` (every member key gets the limit on its own usage). The group view shows the busiest key for an `each` limit; the 429 body and `/me/info` carry `sharing`.

## [0.31.0] — 2026-12-06

Key groups: put API keys in a named group and give the group limits that all its keys share. A group limit has the same metric, window, mode and model scope as a key limit, but counts the usage of every member key together; a request is refused when any of its key's own limits or its group's limits is exhausted. Manage groups on the API keys page (create, rename, add or remove limits, delete) and assign a key to a group when creating or editing it. Deleting a group keeps its keys, ungrouped. Admin API: `/admin/key-groups` (CRUD, `POST /key-groups/:id/limits`) and `group_id` on keys; limits now carry a `scope` (`key` or `group`), and `/me/info` includes the group's limits and its name.

Sync subscription providers with opencodex `110235d47` (no adapter changes) and oh-my-pi 19.4.5 (`8079c28c38`).

Claude subscription: the top-level `diagnostics` field is sent only to `api.anthropic.com`, so a provider with a custom base URL no longer gets a 400 from strict gateways.

ChatGPT subscription: the user agent is `omp/19.4.5`.

## [0.30.1] — 2026-12-04

Sync subscription providers with opencodex v2.100.13-11 (`49a023147`) and oh-my-pi 19.4.3 (`95ebe3e61d`).

Claude subscription: requests match Claude Code 2.1.336 (version, beta list and order, attribution headers and billing fields, `diagnostics`, `metadata.user_id` order); the usage probe sends only the OAuth beta.

Anthropic: a `server_timeout` stop is reported as `length`, and `reasoning_tokens` is read from compatible usage payloads.

ChatGPT subscription: replayed function calls keep `status: "completed"` so reasoning is not dropped, cache writes are counted from the per-TTL breakdown, and the user agent is `omp/19.4.3`.

Kiro: unspent bonus and free-trial credits keep an account from being parked, and bonus credits are shown as their own window.

## [0.30.0] — 2026-12-02

Keep the usage time range and filters in the URL, in both the admin and API key views, so they survive a reload and can be shared. Align the model search with the other filters.

## [0.29.0] — 2026-12-02

API key holders can sign in to the web UI with their own virtual key ("API key" on the login screen) and see a read-only dashboard of their usage at `/my-usage`: headline statistics, limits and how much of each is used, activity and per-model charts, a per-model summary and the request ledger. It is backed by new `/me/info`, `/me/usage`, `/me/usage/summary` and `/me/usage/timeline` endpoints, which are scoped to the calling key and leave out providers, credentials and upstream model names.

## [0.28.1] — 2026-12-01

`POST /v1/messages` to an OpenAI-compatible upstream: the Anthropic-only `thinking` types `adaptive` and `between_tools` (Claude Code sends `adaptive`) are no longer forwarded, so the upstream stops answering `400 invalid value adaptive`. The effort still reaches it as `reasoning_effort`; other `thinking` values are passed along as before.

## [0.28.0] — 2026-12-01

Claude Code model ids for every provider. `GET /v1/models` with an `anthropic-version` header (the Anthropic SDK, Claude Code's model discovery) answers in Anthropic's shape and offers each `provider/model` as `pp-claude-<provider>--<model>` (`/` in the model is written `~s`, `~` is `~t`), the spelling the `/model` picker keeps and Claude Code does not mistake for one of its own models. `POST /v1/messages` accepts those ids (and a trailing `[1m]`), routes them as `provider/model`, and answers with the id the client sent. Without the header, `/v1/models` is unchanged.

## [0.27.4] — 2026-12-01

`POST /v1/messages`: a `system` role message inside `messages` (Claude Code sends them mid-conversation) is accepted and kept in place as a canonical system message, instead of failing with `400 Unsupported message role "system"`.

Sync subscription providers with opencodex v2.100.12 (`740109d34`, no provider or OAuth commits for the ported adapters) and oh-my-pi 19.4.0 (`b28a3d938d`).

ChatGPT subscription: the user agent follows omp 19.4.0 (`omp/19.4.0`); the Codex client version (0.172.0), the request body, OAuth, usage rules and model list are unchanged.

Claude subscription, Antigravity and Kiro: no wire change. The four OAuth flows were re-verified and needed no change.

## [0.27.3] — 2026-11-29

Sync subscription providers with opencodex v2.100.6-148 (`5c350d013`, no provider or OAuth commits) and oh-my-pi 19.3.0 (`828ffec8b1`).

ChatGPT subscription: the presented Codex client version is 0.172.0 (the backend gates which models it serves on it) and the user agent follows omp 19.3.0 (`omp/19.3.0`); the request body, OAuth and usage rules are unchanged.

Claude subscription, Antigravity and Kiro: no wire change. The four OAuth flows were re-verified and needed no change.

## [0.27.2] — 2026-11-26

Bump hono, @hono/node-server, @tanstack/react-query, lucide-react, recharts and vite-plus (1.7.0, with vite-plus-core 8.3.8000).

Sync subscription providers with opencodex v2.100.6-52 (`9e0e298ef`, no new commits) and oh-my-pi 19.1.1 (`31ffee513f`).

ChatGPT subscription: a tool schema `pattern` (or `patternProperties` key) with an unescaped `[` inside a character class, such as `^[^[\]]*# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

, is now dropped like the lookaround patterns already were — OpenAI's validator reads it as a nested class and refuses the whole request; the user agent follows omp 19.1.1 (`omp/19.1.1`).

Claude subscription, Antigravity and Kiro: no wire change. The four OAuth flows were re-verified and needed no change.

Sync subscription providers with opencodex v2.100.6-111 (`8ef15263e`) and oh-my-pi 19.2.1 (`b55cd1bb66`).

Claude subscription: a token refresh now follows Claude Code as oh-my-pi 19.2 mirrors it — `POST https://platform.claude.com/v1/oauth/token` with axios's default `Accept` / `User-Agent: axios/1.15.2` (no SDK identity or beta), Claude Code's scope set in the request (a grant that predates one of those scopes is retried once without `scope` after `invalid_scope`), and a login is retired only when the endpoint answers `invalid_grant` with HTTP 400/401, except `account_on_hold` (a held account can appeal). Any other failure — an outage, another error code, a bare 401, "refresh token expired" wording — keeps the login and only cools the account down, where before such text could retire it. The code exchange at sign-in is unchanged.

Antigravity: `gemini-4-neon` (and its tiers) now has the stock Claude Code phrases that make Cloud Code Assist answer a bare 429 stripped or reworded, as 3.7 and 3.8 Flash already did: the Claude Code / Agent SDK identity paragraphs and two reworded sentences (opencodex `414faafff`).

ChatGPT subscription: the user agent follows omp 19.2.1 (`omp/19.2.1`). Kiro: no wire change. The ChatGPT, Antigravity and Kiro OAuth rules were re-verified and needed no change.

## [0.27.1] — 2026-11-23

Sync subscription providers with opencodex v2.100.6-52 (`9e0e298ef`) and oh-my-pi 19.1.0 (`a7135b8f31`).

ChatGPT subscription: the Codex session is identified by `session-id` alone — the legacy `session_id` and `conversation_id` headers are no longer sent, as in oh-my-pi 19.1.0 (`x-client-request-id` and the per-turn metadata are unchanged); the user agent follows omp 19.1.0 (`omp/19.1.0`).

Claude subscription, Antigravity and Kiro: no wire change. The four OAuth flows were re-verified and needed no change.

## [0.27.0] — 2026-11-20

Sync subscription/OAuth providers with opencodex `d61cca122` (v2.100.6-2) and oh-my-pi `725f8c6f34` (19.0.1).

Antigravity: a 429 `retry-after` hint accepts Go/protobuf compound durations (`1m30s`, `500ms`), prefers a typed `RetryInfo` over `quotaResetDelay` over untyped details, and falls back to a "retry after <duration>" phrase in the message; `UNEXPECTED_TOOL_CALL` and `MALFORMED_RESPONSE` finishes fail the turn only when nothing was delivered (afterwards `MALFORMED_RESPONSE` ends as `content_filter`, `UNEXPECTED_TOOL_CALL` as a normal stop); `IMAGE_SAFETY` and `IMAGE_PROHIBITED_CONTENT` map to `content_filter` (opencodex `45c512dbd`, `e73546464`).

Kiro: an upstream "Input is too long." body is reported as `context_length_exceeded` on any status, and the quota probe no longer marks an account exhausted while an unexpired purchased add-on has credit left (oh-my-pi `739d75821a`, `49e0bc63bf`, `9d3cb07936`, `39a516ad8d`).

ChatGPT subscription: user agent follows omp 19.0.1; the pinned Codex client version stays `0.169.0` (oh-my-pi `6dcf164d2c`). Anthropic and Claude subscription: upstream changes since the last sync do not touch their wire behaviour.

## [0.26.0] — 2026-11-20

Add a Breakdown chart to the Overview and Usage pages: cost, requests or tokens over time stacked by API key, provider or model, with a ranked share list. `GET /admin/usage/timeline` accepts `group_by=key|provider|model` and returns per-group buckets.

Richer usage insights: the Overview shows eight headline stats (requests and cost compared with the previous 24 hours, 30-day projection, tokens, error rate, average latency, cache hit rate, cost per 1M tokens), and summary tables gain cache hit, error rate and average latency columns. `GET /admin/usage/summary` now returns cached and reasoning tokens, failed requests and average/max latency per group, and the usage endpoints accept `until`.

## [0.25.1] — 2026-11-19

Sync subscription providers with opencodex v2.100.3-129 (`fc0816c29`) and oh-my-pi 19.0.0 (`57771ae562`).

ChatGPT subscription: the user agent follows omp 19.0.0 (`omp/19.0.0`); the Codex client version, OAuth rules and `wham/usage` parsing (including the Business/Enterprise `spend_control` cap) were unchanged or already ported.

Kiro: `gpt-6.2-sol` and `gpt-6.2-astra` are listed ahead of Kiro's catalog, with native `reasoning` effort like GPT-6.1 Sol (opencodex `c320932c1`); requests for them fail upstream until Kiro ships them.

Claude subscription and Antigravity: no wire change. The four OAuth flows were re-verified and needed no change.

## [0.25.0] — 2026-11-18

Sync subscription providers with opencodex v2.100.3-87 (`04304da28`) and oh-my-pi 18.22.2 (`e1ae2cc998`).

ChatGPT subscription: the Codex client version moves to 0.169.0 (user agent `omp/18.22.2`); the request body leads with `model` and `stream` ahead of `input`, and the base instructions travel as the leading `model.base_instructions` developer message of `input` with codex-rs's deterministic id instead of a top-level `instructions`, as codex-rs does since 0.161/0.162; a token refresh sends `refresh_reason` (`proactive_expiry`, or `unauthorized_recovery` after a 401); `gpt-6.2-astra` and `gpt-6.2-sol` are listed. `OAuthProvider.refresh` gains an optional `reason` the token manager fills in.

Claude subscription: the presented Claude Code version is 2.1.326; Fable and Mythos are metered by one model-scoped weekly counter, so the single row Anthropic reports (labelled Fable) now parks and heals both families' scopes, as oh-my-pi judges them; the usage probe and the identity bootstrap refuse redirects so the account's bearer cannot be sent to another host.

Kiro: `claude-opus-5.5` keeps the twelve schema keywords production traffic showed it accepts (`additionalProperties`, `pattern`, `format`, length/range bounds, `propertyNames`, `$schema`, ...) instead of only `pattern` and `maximum` (opencodex `74814bd69`).

Antigravity: no wire change; the README's account-suspension caution follows opencodex's new sign-in acknowledgement. The four OAuth flows were re-verified at both upstreams; the only drift was ChatGPT's `refresh_reason`.

## [0.24.0] — 2026-11-17

Sync subscription/OAuth providers with opencodex v2.100.2-156 (`43f97616c`) and oh-my-pi 18.20.0 (`8b1fd3233b`).

Kiro: native `output_config.effort` is now sent for Opus 4.8/4.7/4.6, Sonnet 5.5/5/4.6 and Haiku 5.5 (Opus/Sonnet 4.6 keep `xhigh` emulated, `minimal` stays emulated for these ids instead of being rejected); `ultra` is sent as `max` on native models. Tool and structured-output schemas keep the keywords Kiro was probed to accept for `claude-opus-4.5` (all) and `claude-opus-5.5`/`claude-sonnet-5.5` (`pattern`, `maximum`) and still strip them for every other id (opencodex `44efa741c`).

Antigravity: the CLI User-Agent gate also matches the `-xhigh` tier suffix on Gemini 4 wire ids (`gemini-4-<codename>-xhigh`, Hydrogen's top tier), which CCA 404s with the IDE agent (opencodex `7ae8f079b`, `585f048e8`).

ChatGPT subscription: user agent follows omp 18.20.0. Anthropic and Claude subscription: upstream changes since the last sync do not touch their wire behaviour.

ChatGPT subscription: user agent follows omp 18.20.2 (oh-my-pi `b7fe8c7f43`, `7c49c11aa5`); the pinned Codex client version stays `0.159.0`. Sync base moves to opencodex `1d10758fa` and oh-my-pi `7c49c11aa5`. Other upstream changes since the last sync do not touch ported behaviour: opencodex's combo hop on Anthropic's extra-usage refusal and its pool monthly-window retirement, oh-my-pi's Vertex thought-signature sentinel, Google response observers and the new antigravity-cli host.

## [0.23.0] — 2026-11-11

Sync subscription providers with opencodex v2.100.0-61 (`aaca968d7`) and oh-my-pi 18.18.8 (`679691a781`).

Claude subscription: a `claude_code_version_too_old` rejection is now judged against the Claude Code version the failed request actually presented, and the adopted minimum only ever moves forward. Concurrent first requests all sent the stale pin, so before this only the first retried and the rest failed (oh-my-pi `679691a781`).

Claude subscription quota: a usage payload that positively declares a shared window inactive — `five_hour: null` with no `session` row in `limits[]`, or `seven_day: null` with no `weekly_all` row — now counts as a complete reading, so a model-scope 429 cooldown can be lifted while that window is not running. A missing bucket field or a payload without `limits[]` still proves nothing (oh-my-pi `679691a781`).

Antigravity: every Gemini 4 codename wire id, bare or with a `-low`/`-medium`/`-high` suffix, is now sent with the Antigravity CLI User-Agent, because Cloud Code Assist answers 404 to the IDE User-Agent for those (Argon verified 2026-10-14, Carbon 2026-11-11). `gemini-4-carbon` and its three tiers are listed, mirroring Argon's mapping; only Argon keeps the extra `thinkingConfig.thinkingLevel` needed for its thought summaries (opencodex `5197322e2`).

## [0.22.0] — 2026-11-10

Sync subscription/OAuth providers with opencodex v2.100.0 (`0d691be83`) and oh-my-pi 18.18.6 (`9058ab9d2`).

Anthropic and Claude subscription: the Claude Code identity moves to the CLI 2.1.321 / SDK 0.128.0 fingerprint (`X-Stainless-Runtime-Version` v26.12.1), `mid-conversation-system-2026-04-07` is dropped from the agent, account and model-discovery betas because the mid-conversation system role is generally available, and the model contract learns the Mythos family (adaptive thinking, no sampling parameters, no thinking-off switch, no forced tool choice from 5) so `claude-mythos-5…` gets the same narrowed wire shape as Fable (oh-my-pi `9058ab9d2`; opencodex's automatic cache boundary, the `thinkingDisplay` knob and Claude CLI quota observation are not ported).

Antigravity: a real HTTP 400 from Cloud Code Assist now drops the session's replayed thought signatures, so a rejected signature is not resent until its TTL expires; Gemini 4 Argon requests that ask for thought summaries repeat the suffix tier in `thinkingConfig.thinkingLevel`, without which the backend answers 200 with no thought parts (opencodex `1d16d7932`, `3b23d46e7`).

ChatGPT subscription: a tool whose Chat request omitted `strict` is sent with `strict: false`, because the Responses wire reads an omitted flag as strict and would turn optional arguments into required ones; the `omp/18.18.6` user agent follows the reference (opencodex `036d0b201`).

Kiro: `response_format` `json_schema` / `json_object` is emulated through a private terminal tool instead of being refused — the caller still receives parsed JSON or an error, never prose, with whole-schema validation when `strict: true` and a pre-flight 400 for a strict schema the emulation cannot enforce; supplementary Han characters count as their two UTF-16 units in the token estimate; the model list gains the reference's preemptive GPT-6 / GPT-6.1 ids (opencodex `cd8d26d43`, `e5c9e3fc2`).

The four OAuth flows were re-verified at both upstreams and needed no change: client ids, scopes, endpoints, redirects, PKCE/state, token bodies, expiry skew and refresh-failure classification still match.

## [0.21.0] — 2026-11-09

Sync the OAuth flows with opencodex v2.99.0 (`667662903`) and oh-my-pi `21f1188cf8` (18.18.3).

Antigravity: a token is now treated as expired five minutes before Google says, at login and on refresh, as both references do (opencodex `REFRESH_SKEW_MS`, oh-my-pi `skew-ms=300000`). The account refreshes before the bearer's last five minutes instead of its last one.

Claude subscription, ChatGPT subscription and Kiro needed no change: client ids, scopes, endpoints, redirects, PKCE/state, token bodies, expiry skew, identity claims and refresh-failure classification still match their oh-my-pi rules (Claude, ChatGPT) or opencodex (Kiro). opencodex's OAuth commits since `cab7eb7d0` are credential-store locking, pool routing and public error mapping, which this gateway does not port; oh-my-pi changed no OAuth flow file. The adapter wire behaviour was not re-synced, so the recorded sync base is unchanged.

Usage dashboard: one filter bar now narrows the activity chart, summary and ledger together — API key, provider, status, streamed/buffered, unpriced, a model-name search and the time range. The chart gains a Failures metric, and the ledger follows the selected range instead of always showing all time.

The admin usage endpoints share those filters: `q` (requested or upstream model substring), `status` (one value or a comma list), `stream`, `unpriced` and `since` on `/admin/usage`, `/admin/usage/summary` and `/admin/usage/timeline`, and timeline buckets now include `failed_requests`.

## [0.20.1] — 2026-11-07

New logo (fan-out mark: input ring, three provider dots): favicon, apple-touch icon, sidebar and login brand mark. Logo files and usage guide live in `docs/brand`.

## [0.20.0] — 2026-11-06

Sync subscription/OAuth providers with opencodex v2.97.0 (`cab7eb7d0`) and oh-my-pi 18.17.0 (`660a31dc33`).

Antigravity: the quota summary is requested with the Antigravity CLI User-Agent so the Gemini 4 Argon windows show; the thought-signature session (and the `request.sessionId` sent upstream) is scoped by account, so one account's signatures are never replayed to another, and Google's `context_engineering_is_the_way_to_go` bypass token is never recorded as a signature; a 429 without `retry-after` takes it from the body's `RetryInfo.retryDelay` / `quotaResetDelay`; a login that finds no Cloud Code Assist project says why with content-free summaries of each discovery stage; a `MALFORMED_RESPONSE` finish fails the turn instead of looking complete (opencodex `c5c21962d`, `1d91861dc`, `f4a3312ff`, `6c49278cb`; oh-my-pi `7691313248`).

ChatGPT subscription: Codex requests no longer send `OpenAI-Beta: responses=experimental` (codex-rs and omp send it only on the WebSocket handshake), and a custom one is removed; user agent follows omp 18.17.0 (oh-my-pi `b0b02d1120`, `98e356cf99`).

Kiro: a turn refused by Kiro's safety filter (`CONTENT_FILTERED` / `GUARDRAIL_INTERVENED`) ends with `finish_reason: "content_filter"` even when Kiro sent no content, instead of failing as an empty stream and being retried or failed over only to be refused again (opencodex `086f0ab94`).

Anthropic and Claude subscription: a thinking block whose text or signature arrives on `content_block_start` (some Anthropic-compatible endpoints) keeps them, so the signed `thinking_blocks` needed to continue a tool loop are no longer lost; a later `signature_delta` replaces that signature (oh-my-pi `d3d77025b2`, `a405e525e9`). Claude Code identity, betas, OAuth, usage and models are unchanged: oh-my-pi's header/beta refactor is behaviour-identical.

## [0.19.2] — 2026-11-02

Fix Antigravity OAuth onboarding always requesting the `free-tier` instead of the account's actual default tier. `loadCodeAssist` now reads `allowedTiers` to find the entry with `isDefault: true` and passes that tier id to `onboardUser`; an account whose default allowed tier isn't free previously risked onboarding under the wrong tier.

## [0.19.1] — 2026-10-30

`UPSTREAM_TIMEOUT_MS` now defaults to 90s instead of 120s, and is a single deadline shared across every credential/target retry on one client-facing request instead of a fresh window per attempt. Previously a request that bounced through N credentials could hold a client connection open for up to N × 120s, and the default timeout matched Cloudflare's 100s "time to first byte" / 120s hard ceiling exactly, so slow upstreams surfaced as a bare Cloudflare 524 instead of a router-controlled error. Once the shared deadline passes, the router now stops retrying and returns `504 upstream_timeout` with a hint to use `stream: true` for long completions.

## [0.19.0] — 2026-10-28

ChatGPT subscription: a rate-limit 429 now takes its retry hint only from `error.resets_at` or a header window that is exhausted, not from a plan window that still has headroom; credit-billed seats are read from `spend_control.individual_limit` as a `Spend cap` window (no credit overage when the cap shows no headroom); array tool schemas without `items` get `items: true`; user agent follows omp 18.13.2; `gpt-6.1-terra` is listed (oh-my-pi `58da9df47f`, `d698106d95`, `9810521fa9`, `2ff15b2c21`, `b1ef4170c8`, `e00ec482ef`).

Antigravity: the `aicode` OAuth scope is requested, and in-band stream error frames keep their status and details in the error message (oh-my-pi `917a365890`, `e2f9f9b914`).

Kiro: `OVERAGE_REQUEST_LIMIT_EXCEEDED` is mapped to 429 `insufficient_quota` like `MONTHLY_REQUEST_COUNT`; `gpt-6.1-terra` gets the native reasoning effort field (opencodex `5ab431bec`, `2606f6f92`). Anthropic and Claude subscription: upstream changes since the last sync do not touch their wire behaviour.

## [0.18.0] — 2026-10-25

Anthropic and Claude subscription: a tool whose root schema is a `oneOf`/`anyOf`/`allOf` now keeps every declaration of a property that its variants declare differently (nested `anyOf`, `allOf` for a root `allOf`; a declaration also present on the root is combined with it under `allOf`) instead of the last one winning, and requires the keys every `anyOf`/`oneOf` variant requires (oh-my-pi `0d20eee217`). The opencodex changes since `994d15e8a` do not touch the Antigravity, Kiro or ChatGPT wire behaviour.

## [0.17.0] — 2026-10-20

The sign-in dialog no longer overflows its width when a long redirect URL is pasted: the field keeps the dialog's width and wraps the URL.

New provider `chatgpt-subscription` ("ChatGPT (Plus/Pro, Codex)"): OpenAI models (`gpt-6.1-sol`, `gpt-6-*`, `gpt-5.6-*`, `gpt-5.5`) billed to a signed-in ChatGPT Plus/Pro/Team account through the Codex backend. PKCE paste login against the Codex CLI client, chat-completions to Responses translation with SSE mapped back, `wham/usage` account quota with a separate Spark scope, and `x-codex-*` rate-limit headers observed per answer. Ported from opencodex v2.83.0-251; the Codex CLI identity and JWT claims follow oh-my-pi. Nothing was exercised against a live account.

Sync with opencodex v2.83.0-251 (`dd2bdd2fe`) and oh-my-pi (`9d5d4ac5b`). Antigravity: the Gemini 4 Argon quota group is shown as its own `Argon 5h` / `Argon weekly` windows instead of replacing the Gemini readings. Claude Subscription: `X-Stainless-Runtime-Version` is pinned to `v26.3.0` and the random `x-client-request-id` is no longer sent, as oh-my-pi does. Kiro and Anthropic (API key) needed no change.

Provider types and labels now follow the product names: `anthropic-subscription` is `claude-subscription` ("Claude (Pro/Max)"; migration 009 renames existing providers, so API clients that create or filter by that type must use the new one), and the labels read "Anthropic API", "OpenAI-compatible API" and "Kiro (AWS)".

`claude-subscription` and `chatgpt-subscription` now follow oh-my-pi (`9d5d4ac5b`) as the primary reference, opencodex secondary. Claude: model discovery sends omp's account-route betas, Messages requests pick the agent or utility beta set per request and carry `tools: []`, gzip `Accept-Encoding` and a 1h identity-block cache breakpoint, usage windows fall back to `session`/`weekly_all` and use the proxied API root, and OAuth tokens expire 5 minutes early; a token response without `expires_in` and refresh refusals other than the omp set (`invalid_grant`, `invalid_token`, `unauthorized_client`, `revoked`, expired, bare 401) no longer retire the account. ChatGPT: the request presents as omp (`originator: omp`, `omp/<version>` user agent, `client_metadata`, session/thread/window headers), default `base_url` is `https://chatgpt.com/backend-api` (`.../codex` keeps working), tool schemas are sanitised, `cyber_policy` answers become 403 so another account is tried, plain 429s are `rate_limit_exceeded`, and `gpt-5.5` left the static model list (any id still passes through).

## [0.16.0] — 2026-10-19

Sync subscription/OAuth providers with opencodex v2.83.0-220 (`6936d9885`). Antigravity: when a Gemini model replays an assistant turn that made tool calls, only the first sentence of its pre-call progress text is sent back to Google, so leaked planning text no longer compounds through the history (Claude and gpt-oss models and the client-facing response are unchanged). Kiro and Anthropic subscription needed no code change; the Anthropic README now records which upstream Responses-lane fixes are deliberately not ported.

## [0.15.1] — 2026-10-16

Dialogs no longer overflow their width or the viewport height (the Audit log details dialog included); long ids and payloads wrap or scroll. The Keys page now shows each key's ID, the Audit logs Actor column shows the key's name next to its ID, and the Actor filter accepts a key ID, name or prefix.

## [0.15.0] — 2026-10-16

Sync subscription/OAuth providers with opencodex v2.83.0-130 (`409026b1b`). Antigravity: new models `gemini-4-argon`, `claude-opus-5-5` and `claude-sonnet-5-5` (per-tier `-low/-medium/-high` wire ids, effort rides the suffix; the existing models stay listed). Gemini 4 Argon requests carry the Antigravity CLI User-Agent, which Cloud Code Assist serves it to exclusively; every other model keeps the IDE one. Kiro: a desktop-refresh answer of HTTP 401 with `{"message":"Bad credentials"}` is now a terminal refresh failure (`bad_credentials`), so the credential is marked dead instead of retried. Anthropic subscription needed no change (Claude Code 2.1.280 and SDK 0.112.1 already match opencodex and oh-my-pi).

## [0.14.0] — 2026-10-15

Custom models and model tests. Models page: "Add model" (toolbar or any provider group) creates a model by hand with every fact a listed model has (id, name, description, release date, context window, max output, input/output modalities, supported parameters); custom models are tagged, editable and deletable from the row menu, join the provider's list (so they survive refreshes, also on built-in lists) and are offered on `/v1/models`. Each row has "Test model" (and "Set price…"), each group and the toolbar have "Test all" (or "Test shown" while filtering) for the enabled models, run four at a time with progress and Stop, and a confirmation above ten; the last result (latency, or status and error) stays in a Test column. Server: `PUT|DELETE /admin/models/:provider/:model` for custom models (tables `custom_models`, `model_tests`), `POST /admin/model-tests {provider, model}` sends one tiny request through the provider's credentials without metering it or touching credential health, and the admin model lists carry `custom` and `last_test`.

## [0.13.0] — 2026-10-14

Models page: rows are one line (no description or release date; modalities and the parameter count are tags in their own column), provider groups collapse (with Collapse all / Expand all), and each group has Disable all / Enable all to switch a whole provider's list at once, e.g. everything on OpenRouter except a few models. With a search or status filter on, the buttons act on the models shown. Server: `PATCH /admin/models/:provider` `{enabled, models?}` switches many models in one call (`models` omitted = every model the provider lists).

## [0.12.0] — 2026-10-14

Custom upstream headers. A provider carries a `headers` map (JSON in the new `providers.headers`, `credentials.headers` columns) that every request to it sends — chat completions, the model-list fetch and the OAuth account-quota probe — and each credential carries its own map that overrides the provider's per name, so one API key can send a different value for a header than its siblings. The admin API validates both: names must be HTTP tokens, values single-line (at most 20 headers, 1000 characters each), and the headers that frame the request or the connection (`host`, `content-length`, hop-by-hop ones) are refused. An adapter applies the merge last, so a custom header can deliberately override one the adapter itself sets. Header values are stored unencrypted per provider/credential and never written to the audit log, only their names. The Add provider, Edit provider, Add API key and Edit credential dialogs edit them as name/value rows.

`PATCH /admin/providers/:id` no longer resets the fields a body leaves out: the request schema's defaults used to apply to a partial patch, so toggling a provider from the Providers page silently reset its `key_strategy`, `sticky_ttl_sec` and `max_key_attempts`.

Dialogs no longer let a form widen them past their max width: the shared dialog body is a single `minmax(0, 1fr)` column whose children may shrink, and the alias editor's target rows are `minmax(0, …)` tracks that stack on narrow screens instead of forcing the popup wider.

## [0.11.0] — 2026-10-12

Anthropic Subscription now presents the Claude Code request the way oh-my-pi does, which tracks the CLI more closely than opencodex. Requests go to `/messages?beta=true` with the CLI user agent, SDK version, `x-app`/`anthropic-dangerous-direct-browser-access` headers, the CLI beta set (`effort` added when the request thinks, `context-1m` never) and a `metadata.user_id` naming the device, a per-conversation session and the account. The system prompt starts with the signed billing block (`cc_version`, first-turn fingerprint, `cch` XXH64 attestation) and the `You are Claude Code…` identity. Client tools are wrapped with the `_` prefix instead of `custom_`. A `claude_code_version_too_old` rejection moves the presented version up and resends once. Sign-in asks for the six current scopes and records the organization (completed from `/api/claude_cli/bootstrap` when the token response omits it); refreshes send the SDK's OAuth headers. The usage probe uses the CLI's betas and reads Mythos weekly limits. Request bodies may now be sent as bytes (`PreparedRequest`) by a provider flavor.

The credential pool understands model scopes (`ProviderAdapter.modelScope`, `QuotaWindow.scope`, `Quota.complete`). For Anthropic Subscription, Opus, Sonnet, Fable and Mythos are scopes: a spent family window parks that family only, a Fable/Mythos 429 cools the account for that family only, and a complete usage reading lifts that cooldown early. Every Claude answer's `anthropic-ratelimit-unified-*` headers are read (`UpstreamCall.observe` → `QuotaService.observe`) and park the account, or the Fable scope, as soon as a window reads 100% instead of at the next probe.

## [0.10.0] — 2026-10-12

Per-model limits on API keys. A limit may carry a `model` glob (e.g. `openai/gpt-4o`, `claude-*`; null = every model) matched against the requested model: it only gates requests for matching models and counts only their usage, for any metric (USD, input/output/total tokens, requests) and window. Per-model usage is tracked in `usage_model_buckets` and seeded from the ledger on upgrade. The admin API and the 429 `limit_exceeded` error report the limit's `model`; the keys page can set it.

API keys can be rotated and edited from the Keys page. `POST /admin/keys/:id/rotate` issues a new secret for the same key (id, limits and usage history are kept; the old secret stops working at once, the new one is shown once). A new Edit dialog changes a key's name, allowed models and expiry.

## [0.9.0] — 2026-10-12

Subscription/OAuth providers synced with opencodex v2.83.0. Anthropic and Anthropic Subscription: Haiku 5.5 / Sonnet 5.5 model contracts, thinking-off handling per model, `response_format: json_schema` as `output_config.format`, `reasoning_tokens`, `refusal`/`error` stop reasons, more terminal refresh errors. Antigravity: one replay of a 400 that blames tool schemas or thinking config, model context windows and input modalities. Kiro: usage probe region from the profile ARN, per-minute rate limits no longer treated as spent quota, 400 expired-token mapped to 401, image token estimate from dimensions.

## [0.8.0] — 2026-10-10

Model lists now carry details: description, created, context window, max output tokens, input/output modalities and supported parameters, read from the upstream and filled in from OpenRouter's catalog where it is silent. Exposed on `GET /v1/models` (OpenRouter-style fields, `?verbose=1` for descriptions), the admin model lists (with `sources`), and the models page.

## [0.7.0] — 2026-10-10

Anthropic Subscription provider (`anthropic-subscription`), following opencodex: Claude models billed to a signed-in Claude Pro/Max account. Paste-flow PKCE sign-in and refresh, the Claude Code identity on every request (betas, headers, first system block, `custom_` tool-name wrapping), model discovery, and account quota (5-hour, weekly and per-model windows) that parks a spent account until it resets. The Messages translation is shared with the `anthropic` provider (`createAnthropicAdapter`).

## [0.6.0] — 2026-10-10

Add audit log and loggers feature for tracking administrative operations and gateway traffic events with dedicated audit log dashboard page.

## [0.5.0] — 2026-10-09

Models page: `/models` now lists every model all providers offer (group by provider or one flat list, search by provider/id/name, filter enabled/disabled) with a switch to turn each model off; aliases moved to a `/models/aliases` tab. Server: new `disabled_models` table, `GET /admin/models` (all providers' stored lists) and `PATCH /admin/models/:provider/:model` `{enabled}`. A disabled model is not routed to (404 `model_not_found`, skipped inside aliases so fallbacks still work) and is hidden from `/v1/models`; an alias disappears there when all its targets are disabled. Provider model lists now carry an `enabled` flag.

Server: price lookup now also tries other spellings of a model id when nothing matches exactly: `.` and `-` between version digits (`claude-sonnet-5.5` finds LiteLLM's `claude-sonnet-5-5`), a dropped `.0`, and the vendor prefix OpenRouter uses (`anthropic/…`, `openai/…`, `deepseek/deepseek-v3.2`). An exact id in any source still wins over a derived one, and overrides on the id as written win over both. Kiro's Claude 4.x/5.5 models and others that were billed as unpriced now get a price.

## [0.4.2] — 2026-10-08

Admin UI: select options show readable labels instead of raw ids (credential strategy "Round robin", limit windows "1 day", "Total", "Custom…", modes "Fixed (UTC)" / "Rolling"), and the select trigger is back to the plain Base UI `items` pattern. Server: Kiro model list adds `claude-sonnet-5.5` and `claude-opus-5.5` (1M context) and documents which announced ids are intentionally left out.

## [0.4.1] — 2026-10-08

Admin UI: scrollbars follow the app theme (light/dark toggle) instead of the OS preference and are thinner; select triggers always show the option label and never fall back to the raw value.

## [0.4.0] — 2026-10-08

Admin UI: migrate to TanStack Router with file-based routes, adopt the shadcn `sidebar-08` inset layout (collapsible sidebar, header breadcrumb, user menu), move global settings (pricing, appearance, account) into a `sidebar-13` settings dialog opened with `?settings=`, replace the flat per-row buttons in tables with a dropdown menu (API keys are now a table too), and add a usage chart (requests, tokens or cost over time) on the Usage and Overview pages. Server: `GET /admin/usage/timeline` returns usage bucketed by `bucket_ms`.

## [0.3.0] — 2026-10-08

Admin UI redesign following the Stitch design (shadcn base-nova, olive): a 240px sidebar with icons and a mobile nav sheet, breadcrumb page headers, status badges with a dot, empty states with icons and actions, a provider and alias filter, a totals row in the usage summary, and a restyled sign-in page.

## [0.2.0] — 2026-10-08

Account quota for OAuth providers (Kiro, Google Antigravity), following opencodex: `GET /admin/providers/:id/quota` and `GET /admin/credentials/:id/quota` report each account's remaining allowance (usage windows, Kiro credits, reset times), cached and re-read every `QUOTA_SYNC_INTERVAL_MINUTES` (default 30). An account whose allowance is spent is taken out of rotation until its quota resets, and a 429 from an OAuth account triggers a check so failover and parking happen immediately. The admin UI shows a Quota card on the provider page. The web unit tests now run in CI (`apps/web` gains a `test` script).

## [0.1.0] — 2026-10-08

Initial release: OpenAI- and Anthropic-compatible router with virtual keys, budgets, multi-credential pooling and model pricing; Anthropic, Kiro and Google Antigravity providers (adapted from [lidge-jun/opencodex](https://github.com/lidge-jun/opencodex)); admin UI and single-image Docker deployment.
