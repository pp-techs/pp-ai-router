---
"server": minor
"web": minor
---

Audit entries of gateway requests now explain failures: every failed upstream attempt with its status, upstream's error message, request id and latency, network errors with their cause (timeout, DNS, connection refused), when a provider without a usable credential comes back, and a summary of the request (message and tool counts, size, parameter names). Requests rejected with 400, 404 or 422 are now audited too. The Audit page shows this in the event dialog. Prompts and answers are not stored, and credentials in error messages are masked.
