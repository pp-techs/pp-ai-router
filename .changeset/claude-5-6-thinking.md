---
"server": patch
---

Requests that turn thinking off no longer fail with a 400 on Claude Sonnet 5.6 and Opus 5.6, which refuse both `disabled` and `between_tools`: Sonnet 5.6 gets `low` effort instead, Opus 5.6 its default. A forced `tool_choice` on Opus 5.6 is now sent as `auto`, as on Opus 5.5.
