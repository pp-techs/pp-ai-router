---
"server": patch
---

Sync subscription providers with opencodex v2.100.6-148 (`5c350d013`, no provider or OAuth commits) and oh-my-pi 19.3.0 (`828ffec8b1`).

ChatGPT subscription: the presented Codex client version is 0.172.0 (the backend gates which models it serves on it) and the user agent follows omp 19.3.0 (`omp/19.3.0`); the request body, OAuth and usage rules are unchanged.

Claude subscription, Antigravity and Kiro: no wire change. The four OAuth flows were re-verified and needed no change.
