---
"server": patch
---

Sync subscription providers with opencodex v2.100.12 (`740109d34`, no provider or OAuth commits for the ported adapters) and oh-my-pi 19.4.0 (`b28a3d938d`).

ChatGPT subscription: the user agent follows omp 19.4.0 (`omp/19.4.0`); the Codex client version (0.172.0), the request body, OAuth, usage rules and model list are unchanged.

Claude subscription, Antigravity and Kiro: no wire change. The four OAuth flows were re-verified and needed no change.
