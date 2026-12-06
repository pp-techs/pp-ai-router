---
"server": minor
"web": minor
---

Key group limits now have a `sharing` mode: `pool` (default, one total shared by every key in the group) or `each` (every member key gets the limit on its own usage). The group view shows the busiest key for an `each` limit; the 429 body and `/me/info` carry `sharing`.
