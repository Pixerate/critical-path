---
'@critical-path/mcp': minor
---

Add a `get_allowed_transitions { taskId }` tool (core toolset, read-only) that returns `{ taskId, status, allowedStatuses }`: the statuses the task's workflow allows from its current status. `update_task`'s `status` argument now points agents at it, and the server instructions route "which statuses can this task move to" questions to it.
