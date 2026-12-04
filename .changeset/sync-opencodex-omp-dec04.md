---
"server": patch
---

Sync subscription providers with opencodex v2.100.13-11 (`49a023147`) and oh-my-pi 19.4.3 (`95ebe3e61d`).

Claude subscription: requests match Claude Code 2.1.336 (version, beta list and order, attribution headers and billing fields, `diagnostics`, `metadata.user_id` order); the usage probe sends only the OAuth beta.

Anthropic: a `server_timeout` stop is reported as `length`, and `reasoning_tokens` is read from compatible usage payloads.

ChatGPT subscription: replayed function calls keep `status: "completed"` so reasoning is not dropped, cache writes are counted from the per-TTL breakdown, and the user agent is `omp/19.4.3`.

Kiro: unspent bonus and free-trial credits keep an account from being parked, and bonus credits are shown as their own window.
