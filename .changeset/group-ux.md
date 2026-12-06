---
"server": minor
"web": minor
---

Smarter key groups. Add or remove many keys at once (Manage keys, or pick keys while creating a group; `PUT /admin/key-groups/:id/members`), and move a key to a group from its row menu. Limits can be edited in place (`PATCH /admin/limits/:id`). A group can restrict allowed models for all its keys on top of each key's own list. The keys table now shows what a key inherits: the group name, the group's allowed models, and the group's limits (an "each key" limit shows that key's own usage), and a key counts as limit-reached when a group limit is spent.
