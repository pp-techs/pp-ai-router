---
"server": patch
---

`POST /v1/messages`: a `system` role message inside `messages` (Claude Code sends them mid-conversation) is accepted and kept in place as a canonical system message, instead of failing with `400 Unsupported message role "system"`.
