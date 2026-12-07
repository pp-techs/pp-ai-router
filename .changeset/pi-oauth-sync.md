---
"server": minor
---

Subscription sign-in now follows the original pi agent (earendil-works/pi). Claude: sign-in shows a `code#state` to paste (no more dead `localhost` page), and the token endpoint is `platform.claude.com` with no scope on refresh; request shape is unchanged. ChatGPT: sign-in, headers and request body are pi's (`originator: pi`, zstd body, system prompts as developer items, `verbosity` defaults to `low`, `max_tokens` is now sent as `max_output_tokens`). Region-pinned ChatGPT workspaces must set `x-openai-internal-codex-residency` as a custom header.
