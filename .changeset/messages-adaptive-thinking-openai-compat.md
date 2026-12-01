---
"server": patch
---

`POST /v1/messages` to an OpenAI-compatible upstream: the Anthropic-only `thinking` types `adaptive` and `between_tools` (Claude Code sends `adaptive`) are no longer forwarded, so the upstream stops answering `400 invalid value adaptive`. The effort still reaches it as `reasoning_effort`; other `thinking` values are passed along as before.
