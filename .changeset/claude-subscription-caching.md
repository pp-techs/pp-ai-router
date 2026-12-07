---
"server": patch
---

Claude subscription quota is no longer wasted on uncached input. Clients that set no `cache_control` (OpenAI-style) now get cache breakpoints on the system prompt and the newest messages, and a Claude Code client's own billing and identity blocks are replaced instead of being sent a second time inside the cached prompt.
