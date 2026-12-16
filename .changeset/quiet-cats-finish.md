---
"server": patch
---

Stop reporting finished and abandoned requests as upstream errors. A stream the client hangs up on after the answer is complete (`[DONE]`, or a finish reason with its usage) now counts as `ok`. A client that leaves early is recorded `aborted` with status 499, also on non-stream requests. Requests that got no response (502, 503, 504 and 499) now appear in the audit log, and a broken response body is logged with its cause.
