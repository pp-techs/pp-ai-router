# web

## 0.40.0

### Minor Changes

- 6fd2207: The admin UI takes bb-ui 0.10: new icons in one colour, neutral greys, smaller controls and clearer layers in dark mode.

## 0.39.0

### Minor Changes

- 6667ae1: A lighter look for the admin UI with bb-ui 0.8: white cards with a fine edge, filled quiet buttons and fields, softer hints, rounder corners, and PP's own icons.

## 0.38.3

### Patch Changes

- 974da53: Fix the "Allowed models" chip input saving models you did not enter: typing `gpt-6-mini` no longer adds `gpt-6` on the way when that is a suggestion, and pasting a list keeps the text already typed.

## 0.38.2

### Patch Changes

- 07566a0: "Allowed models" on API keys and key groups is now a chip input: each model id or glob is its own chip (add with Enter, comma or paste a list, remove with × or Backspace), with suggestions from your aliases and enabled models. The keys and groups tables also show one chip per model instead of a comma-separated string.

## 0.38.1

No changes in this release.

## 0.38.0

### Minor Changes

- 385e06f: Audit entries of gateway requests now explain failures: every failed upstream attempt with its status, upstream's error message, request id and latency, network errors with their cause (timeout, DNS, connection refused), when a provider without a usable credential comes back, and a summary of the request (message and tool counts, size, parameter names). Requests rejected with 400, 404 or 422 are now audited too. The Audit page shows this in the event dialog. Prompts and answers are not stored, and credentials in error messages are masked.

## 0.37.4

### Patch Changes

- 2f0c557: The admin console uses the kit's shared app shell, page header and status colours, so it matches Cloud Console, PP Base and PP Finance.

## 0.37.3

### Patch Changes

- 61f9ee9: The admin UI now uses the shared PP UI kit (`@pp-techs/bb-ui`) instead of its own copies of the shadcn components. Look and behaviour stay the same; toasts now come from `sonner` and dark mode from `next-themes` (the saved light, dark or system choice is kept). Installing and building needs a GitHub token with `read:packages` (`GITHUB_PACKAGES_TOKEN`).

## 0.37.2

No changes in this release.

## 0.37.1

### Patch Changes

- 41ec59d: Update dependencies: vite-plus 1.10.0, TanStack Router and Query, ky, lucide-react, shadcn and the Geist font.

## 0.37.0

### Minor Changes

- b63381c: The admin UI now follows the PP design system: barely cool greys with one brand blue, Geist and Geist Mono, rounder compact controls (buttons, fields, menus, dialogs, tooltips, badges), filled fields, smaller headings and softer overlays. The logo tile stays monochrome.

## 0.36.0

### Minor Changes

- e8f502a: Add provider now opens a searchable grid of provider types, and there are 25 more API-key vendor types (SambaNova, DeepInfra, Novita, Nebius, SiliconFlow, Ollama Cloud, Kimi and GLM coding plans, Kilo, Cline and others).

## 0.35.0

### Minor Changes

- 7b7e57d: Add 18 vendor provider types (OpenAI, OpenRouter, Google Gemini, xAI, Groq, Cerebras, DeepSeek, Mistral, Together AI, Fireworks AI, Z.AI, Moonshot AI, MiniMax, Hugging Face, NVIDIA NIM, Vercel AI Gateway, Baseten, Xiaomi MiMo) with requests adjusted to each vendor (partly adapted from earendil-works/pi), and show provider logos in the admin UI. Messages clients now also receive reasoning that an upstream reports as `reasoning`, and Moonshot's cached tokens are counted. `openai-compat` providers send requests as before.

## 0.34.0

No changes in this release.

## 0.33.0

### Minor Changes

- c2f0a0a: Smarter key groups. Add or remove many keys at once (Manage keys, or pick keys while creating a group; `PUT /admin/key-groups/:id/members`), and move a key to a group from its row menu. Limits can be edited in place (`PATCH /admin/limits/:id`). A group can restrict allowed models for all its keys on top of each key's own list. The keys table now shows what a key inherits: the group name, the group's allowed models, and the group's limits (an "each key" limit shows that key's own usage), and a key counts as limit-reached when a group limit is spent.

## 0.32.0

### Minor Changes

- 05c21f5: Key group limits now have a `sharing` mode: `pool` (default, one total shared by every key in the group) or `each` (every member key gets the limit on its own usage). The group view shows the busiest key for an `each` limit; the 429 body and `/me/info` carry `sharing`.

## 0.31.0

### Minor Changes

- f5eb9e6: Key groups: put API keys in a named group and give the group limits that all its keys share. A group limit has the same metric, window, mode and model scope as a key limit, but counts the usage of every member key together; a request is refused when any of its key's own limits or its group's limits is exhausted. Manage groups on the API keys page (create, rename, add or remove limits, delete) and assign a key to a group when creating or editing it. Deleting a group keeps its keys, ungrouped. Admin API: `/admin/key-groups` (CRUD, `POST /key-groups/:id/limits`) and `group_id` on keys; limits now carry a `scope` (`key` or `group`), and `/me/info` includes the group's limits and its name.

## 0.30.1

No changes in this release.

## 0.30.0

### Minor Changes

- 643edd9: Keep the usage time range and filters in the URL, in both the admin and API key views, so they survive a reload and can be shared. Align the model search with the other filters.

## 0.29.0

### Minor Changes

- fcb020d: API key holders can sign in to the web UI with their own virtual key ("API key" on the login screen) and see a read-only dashboard of their usage at `/my-usage`: headline statistics, limits and how much of each is used, activity and per-model charts, a per-model summary and the request ledger. It is backed by new `/me/info`, `/me/usage`, `/me/usage/summary` and `/me/usage/timeline` endpoints, which are scoped to the calling key and leave out providers, credentials and upstream model names.

## 0.28.1

No changes in this release.

## 0.28.0

No changes in this release.

## 0.27.4

No changes in this release.

## 0.27.3

No changes in this release.

## 0.27.2

No changes in this release.

## 0.27.1

No changes in this release.

## 0.27.0

No changes in this release.

## 0.26.0

### Minor Changes

- e799111: Add a Breakdown chart to the Overview and Usage pages: cost, requests or tokens over time stacked by API key, provider or model, with a ranked share list. `GET /admin/usage/timeline` accepts `group_by=key|provider|model` and returns per-group buckets.
- e799111: Richer usage insights: the Overview shows eight headline stats (requests and cost compared with the previous 24 hours, 30-day projection, tokens, error rate, average latency, cache hit rate, cost per 1M tokens), and summary tables gain cache hit, error rate and average latency columns. `GET /admin/usage/summary` now returns cached and reasoning tokens, failed requests and average/max latency per group, and the usage endpoints accept `until`.

## 0.25.1

No changes in this release.

## 0.25.0

No changes in this release.

## 0.24.0

No changes in this release.

## 0.23.0

No changes in this release.

## 0.22.0

No changes in this release.

## 0.21.0

### Minor Changes

- b88f254: Usage dashboard: one filter bar now narrows the activity chart, summary and ledger together — API key, provider, status, streamed/buffered, unpriced, a model-name search and the time range. The chart gains a Failures metric, and the ledger follows the selected range instead of always showing all time.

  The admin usage endpoints share those filters: `q` (requested or upstream model substring), `status` (one value or a comma list), `stream`, `unpriced` and `since` on `/admin/usage`, `/admin/usage/summary` and `/admin/usage/timeline`, and timeline buckets now include `failed_requests`.

## 0.20.1

### Patch Changes

- c3e9716: New logo (fan-out mark: input ring, three provider dots): favicon, apple-touch icon, sidebar and login brand mark. Logo files and usage guide live in `docs/brand`.

## 0.20.0

No changes in this release.

## 0.19.2

No changes in this release.

## 0.19.1

No changes in this release.

## 0.19.0

No changes in this release.

## 0.18.0

No changes in this release.

## 0.17.0

### Patch Changes

- 94bf42a: The sign-in dialog no longer overflows its width when a long redirect URL is pasted: the field keeps the dialog's width and wraps the URL.

## 0.16.0

No changes in this release.

## 0.15.1

### Patch Changes

- 48cdd81: Dialogs no longer overflow their width or the viewport height (the Audit log details dialog included); long ids and payloads wrap or scroll. The Keys page now shows each key's ID, the Audit logs Actor column shows the key's name next to its ID, and the Actor filter accepts a key ID, name or prefix.

## 0.15.0

No changes in this release.

## 0.14.0

### Minor Changes

- 5008d39: Custom models and model tests. Models page: "Add model" (toolbar or any provider group) creates a model by hand with every fact a listed model has (id, name, description, release date, context window, max output, input/output modalities, supported parameters); custom models are tagged, editable and deletable from the row menu, join the provider's list (so they survive refreshes, also on built-in lists) and are offered on `/v1/models`. Each row has "Test model" (and "Set price…"), each group and the toolbar have "Test all" (or "Test shown" while filtering) for the enabled models, run four at a time with progress and Stop, and a confirmation above ten; the last result (latency, or status and error) stays in a Test column. Server: `PUT|DELETE /admin/models/:provider/:model` for custom models (tables `custom_models`, `model_tests`), `POST /admin/model-tests {provider, model}` sends one tiny request through the provider's credentials without metering it or touching credential health, and the admin model lists carry `custom` and `last_test`.

## 0.13.0

### Minor Changes

- e79ed58: Models page: rows are one line (no description or release date; modalities and the parameter count are tags in their own column), provider groups collapse (with Collapse all / Expand all), and each group has Disable all / Enable all to switch a whole provider's list at once, e.g. everything on OpenRouter except a few models. With a search or status filter on, the buttons act on the models shown. Server: `PATCH /admin/models/:provider` `{enabled, models?}` switches many models in one call (`models` omitted = every model the provider lists).

## 0.12.0

### Minor Changes

- deb5fcb: Custom upstream headers. A provider carries a `headers` map (JSON in the new `providers.headers`, `credentials.headers` columns) that every request to it sends — chat completions, the model-list fetch and the OAuth account-quota probe — and each credential carries its own map that overrides the provider's per name, so one API key can send a different value for a header than its siblings. The admin API validates both: names must be HTTP tokens, values single-line (at most 20 headers, 1000 characters each), and the headers that frame the request or the connection (`host`, `content-length`, hop-by-hop ones) are refused. An adapter applies the merge last, so a custom header can deliberately override one the adapter itself sets. Header values are stored unencrypted per provider/credential and never written to the audit log, only their names. The Add provider, Edit provider, Add API key and Edit credential dialogs edit them as name/value rows.

  `PATCH /admin/providers/:id` no longer resets the fields a body leaves out: the request schema's defaults used to apply to a partial patch, so toggling a provider from the Providers page silently reset its `key_strategy`, `sticky_ttl_sec` and `max_key_attempts`.

  Dialogs no longer let a form widen them past their max width: the shared dialog body is a single `minmax(0, 1fr)` column whose children may shrink, and the alias editor's target rows are `minmax(0, …)` tracks that stack on narrow screens instead of forcing the popup wider.

## 0.11.0

No changes in this release.

## 0.10.0

### Minor Changes

- 38964b7: API keys can be rotated and edited from the Keys page. `POST /admin/keys/:id/rotate` issues a new secret for the same key (id, limits and usage history are kept; the old secret stops working at once, the new one is shown once). A new Edit dialog changes a key's name, allowed models and expiry.

## 0.9.0

No changes in this release.

## 0.8.0

### Minor Changes

- 634241f: Model lists now carry details: description, created, context window, max output tokens, input/output modalities and supported parameters, read from the upstream and filled in from OpenRouter's catalog where it is silent. Exposed on `GET /v1/models` (OpenRouter-style fields, `?verbose=1` for descriptions), the admin model lists (with `sources`), and the models page.

## 0.7.0

### Minor Changes

- 35707c5: Anthropic Subscription provider (`anthropic-subscription`), following opencodex: Claude models billed to a signed-in Claude Pro/Max account. Paste-flow PKCE sign-in and refresh, the Claude Code identity on every request (betas, headers, first system block, `custom_` tool-name wrapping), model discovery, and account quota (5-hour, weekly and per-model windows) that parks a spent account until it resets. The Messages translation is shared with the `anthropic` provider (`createAnthropicAdapter`).

## 0.6.0

### Minor Changes

- e9b031f: Add audit log and loggers feature for tracking administrative operations and gateway traffic events with dedicated audit log dashboard page.

## 0.5.0

### Minor Changes

- 90360b9: Models page: `/models` now lists every model all providers offer (group by provider or one flat list, search by provider/id/name, filter enabled/disabled) with a switch to turn each model off; aliases moved to a `/models/aliases` tab. Server: new `disabled_models` table, `GET /admin/models` (all providers' stored lists) and `PATCH /admin/models/:provider/:model` `{enabled}`. A disabled model is not routed to (404 `model_not_found`, skipped inside aliases so fallbacks still work) and is hidden from `/v1/models`; an alias disappears there when all its targets are disabled. Provider model lists now carry an `enabled` flag.

### Patch Changes

- 90360b9: Server: price lookup now also tries other spellings of a model id when nothing matches exactly: `.` and `-` between version digits (`claude-sonnet-5.5` finds LiteLLM's `claude-sonnet-5-5`), a dropped `.0`, and the vendor prefix OpenRouter uses (`anthropic/…`, `openai/…`, `deepseek/deepseek-v3.2`). An exact id in any source still wins over a derived one, and overrides on the id as written win over both. Kiro's Claude 4.x/5.5 models and others that were billed as unpriced now get a price.

## 0.4.2

### Patch Changes

- 1925772: Admin UI: select options show readable labels instead of raw ids (credential strategy "Round robin", limit windows "1 day", "Total", "Custom…", modes "Fixed (UTC)" / "Rolling"), and the select trigger is back to the plain Base UI `items` pattern. Server: Kiro model list adds `claude-sonnet-5.5` and `claude-opus-5.5` (1M context) and documents which announced ids are intentionally left out.

## 0.4.1

### Patch Changes

- 97ff8c1: Admin UI: scrollbars follow the app theme (light/dark toggle) instead of the OS preference and are thinner; select triggers always show the option label and never fall back to the raw value.

## 0.4.0

### Minor Changes

- 6a8b9a3: Admin UI: migrate to TanStack Router with file-based routes, adopt the shadcn `sidebar-08` inset layout (collapsible sidebar, header breadcrumb, user menu), move global settings (pricing, appearance, account) into a `sidebar-13` settings dialog opened with `?settings=`, replace the flat per-row buttons in tables with a dropdown menu (API keys are now a table too), and add a usage chart (requests, tokens or cost over time) on the Usage and Overview pages. Server: `GET /admin/usage/timeline` returns usage bucketed by `bucket_ms`.

## 0.3.0

### Minor Changes

- 83f1865: Admin UI redesign following the Stitch design (shadcn base-nova, olive): a 240px sidebar with icons and a mobile nav sheet, breadcrumb page headers, status badges with a dot, empty states with icons and actions, a provider and alias filter, a totals row in the usage summary, and a restyled sign-in page.

## 0.2.0

### Minor Changes

- c1e1f3b: Account quota for OAuth providers (Kiro, Google Antigravity), following opencodex: `GET /admin/providers/:id/quota` and `GET /admin/credentials/:id/quota` report each account's remaining allowance (usage windows, Kiro credits, reset times), cached and re-read every `QUOTA_SYNC_INTERVAL_MINUTES` (default 30). An account whose allowance is spent is taken out of rotation until its quota resets, and a 429 from an OAuth account triggers a check so failover and parking happen immediately. The admin UI shows a Quota card on the provider page. The web unit tests now run in CI (`apps/web` gains a `test` script).

## 0.1.0

### Minor Changes

- 89c95f7: Initial release: OpenAI- and Anthropic-compatible router with virtual keys, budgets, multi-credential pooling and model pricing; Anthropic, Kiro and Google Antigravity providers (adapted from [lidge-jun/opencodex](https://github.com/lidge-jun/opencodex)); admin UI and single-image Docker deployment.
