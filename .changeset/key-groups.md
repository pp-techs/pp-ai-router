---
"server": minor
"web": minor
---

Key groups: put API keys in a named group and give the group limits that all its keys share. A group limit has the same metric, window, mode and model scope as a key limit, but counts the usage of every member key together; a request is refused when any of its key's own limits or its group's limits is exhausted. Manage groups on the API keys page (create, rename, add or remove limits, delete) and assign a key to a group when creating or editing it. Deleting a group keeps its keys, ungrouped. Admin API: `/admin/key-groups` (CRUD, `POST /key-groups/:id/limits`) and `group_id` on keys; limits now carry a `scope` (`key` or `group`), and `/me/info` includes the group's limits and its name.
