---
"server": minor
"web": minor
---

API key holders can sign in to the web UI with their own virtual key ("API key" on the login screen) and see a read-only dashboard of their usage at `/my-usage`: headline statistics, limits and how much of each is used, activity and per-model charts, a per-model summary and the request ledger. It is backed by new `/me/info`, `/me/usage`, `/me/usage/summary` and `/me/usage/timeline` endpoints, which are scoped to the calling key and leave out providers, credentials and upstream model names.
