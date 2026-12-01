---
"server": minor
---

Claude Code model ids for every provider. `GET /v1/models` with an `anthropic-version` header (the Anthropic SDK, Claude Code's model discovery) answers in Anthropic's shape and offers each `provider/model` as `pp-claude-<provider>--<model>` (`/` in the model is written `~s`, `~` is `~t`), the spelling the `/model` picker keeps and Claude Code does not mistake for one of its own models. `POST /v1/messages` accepts those ids (and a trailing `[1m]`), routes them as `provider/model`, and answers with the id the client sent. Without the header, `/v1/models` is unchanged.
