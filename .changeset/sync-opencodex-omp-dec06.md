---
"server": patch
---

Sync subscription providers with opencodex `110235d47` (no adapter changes) and oh-my-pi 19.4.5 (`8079c28c38`).

Claude subscription: the top-level `diagnostics` field is sent only to `api.anthropic.com`, so a provider with a custom base URL no longer gets a 400 from strict gateways.

ChatGPT subscription: the user agent is `omp/19.4.5`.
