# @critical-path/mcp

## 0.31.0

### Minor Changes

- c76e56c: Add MCP attachment tools (`list_attachments`, `get_attachment`, `add_attachment`), `attachments` metadata on `list_comments`, `GET /attachments/:id/content` in `@critical-path/server`, `getAttachmentContent` in `@critical-path/client`, and `readAttachmentBytes` in `@critical-path/core`.
  
  A file that is only an external link is no longer downloaded by the server unless its host is listed in the new `uploads.allowedDownloadHosts` option. This also applies to `readAttachmentText`: if your attachments keep an `https:` URL and no `storageKey`, list the host that serves them.

### Patch Changes

- Updated dependencies [c76e56c]
  - @critical-path/core@0.66.0
  - @critical-path/client@0.30.0

## 0.30.0

### Minor Changes

- 749095e: Add `ids`, `keys`, `isBlocked`, and `updatedSince` filters to `TaskQuery`, `TaskListQuerySchema`, `matchesTaskQuery`, `SQLiteStore.queryTasks`, and MCP `list_tasks`, applied before pagination.

### Patch Changes

- Updated dependencies [749095e]
  - @critical-path/core@0.65.0
  - @critical-path/client@0.29.6

## 0.29.1

### Patch Changes

- fcd1e4e: Include the resolved `workflow` (and its ordered `statuses`) in `get_project` MCP tool responses so agents can discover valid status keys in one call.

## 0.29.0

### Minor Changes

- a25fa6a: - **BREAKING** (`@critical-path/core`, `@critical-path/mcp`): require `zod@^4.6.7` to resolve `GHSA-mrhx-c7xc-m3w5` (Zod 3 is unpatched) and generate MCP tool JSON Schemas with Zod 4's built-in `z.toJSONSchema` instead of `zod-to-json-schema`.
  - (`@critical-path/server`): generate OpenAPI request/response schemas with Zod 4 `z.toJSONSchema` while preserving the `zod-to-json-schema` fallback for consumer plugins that still pass Zod 3 schemas.

### Patch Changes

- Updated dependencies [a25fa6a]
  - @critical-path/core@0.64.0
  - @critical-path/client@0.29.5

## 0.28.0

### Minor Changes

- 1f82673: Add a `get_allowed_transitions { taskId }` tool (core toolset, read-only) that returns `{ taskId, status, allowedStatuses }`: the statuses the task's workflow allows from its current status. `update_task`'s `status` argument now points agents at it, and the server instructions route "which statuses can this task move to" questions to it.

## 0.27.1

### Patch Changes

- Updated dependencies [f2ed1fd]
  - @critical-path/core@0.63.0
  - @critical-path/client@0.29.4

## 0.27.0

### Minor Changes

- aa0c63e: Add `onToolCall` to `registerWebMcpTools`, `createWebMcpState` and `useWebMCP`. It runs once for every WebMCP tool call after it settles, whether it succeeded or threw, with `toolName`, `input`, `status`, `durationMs`, `projectId`, and `result` or `error`. Apps can now record tool-call telemetry without wrapping each tool's `execute`. `onToolExecuted` is unchanged and still runs on success only.

## 0.26.3

### Patch Changes

- Updated dependencies [99ffbb3]
  - @critical-path/core@0.62.1
  - @critical-path/client@0.29.3

## 0.26.2

### Patch Changes

- Updated dependencies
  - @critical-path/core@0.62.0
  - @critical-path/client@0.29.2

## 0.26.1

### Patch Changes

- Updated dependencies [4cca8ea]
  - @critical-path/core@0.61.0
  - @critical-path/client@0.29.1

## 0.26.0

### Minor Changes

- bca1fda: Paginate task comments (#149).
  
  - `engine.queryComments({ taskId, limit, cursor })` returns `Page<Comment>`, oldest first, with keyset cursors like `queryTasks`. `SQLiteStore` pages in SQL on a new `(taskId, createdAt, id)` index.
  - `GET /comments?taskId=` and `GET /tasks/:taskId/comments` accept `limit` (default 100, max 500) and `cursor`, and return `nextCursor`.
  - Client: `getComments` follows every page; new `queryComments` returns one page.
  - MCP: `list_comments` takes `limit` and `cursor` and returns `{ comments, nextCursor }`.
  - **BREAKING (custom adapters):** `CommentRepository` includes `queryComments(query)`.
  - **BREAKING (HTTP API):** the comment list routes return at most 100 comments unless `limit` is set; follow `nextCursor` for the rest.

### Patch Changes

- Updated dependencies [bca1fda]
- Updated dependencies [c29f569]
  - @critical-path/core@0.60.0
  - @critical-path/client@0.29.0

## 0.25.0

### Minor Changes

- 049ff34: Schedule baselines, to track milestone and project slippage over time.
  
  - `engine.createBaseline(projectId, { name, ...analysis options })` freezes the current critical path analysis (`plan.manage`); `getBaselines`, `getBaseline`, `deleteBaseline` manage them, and they are deleted with their project. `baseline.created` / `baseline.deleted` events.
  - `calculateCriticalPath(projectId, { baselineId })` adds `baseline: { startVarianceHours, finishVarianceHours }` to each task and a `baseline` comparison to the analysis (`endVarianceHours`, `slippedTaskIds`, `addedTaskIds`, `removedTaskIds`), in working hours. `compareToBaseline` and `toBaselineTasks` are exported for direct use.
  - Routes: `GET | POST /projects/:projectId/baselines`, `GET | DELETE /baselines/:baselineId`, `?baselineId=` on `GET /projects/:projectId/critical-path`; matching client methods. MCP: `create_baseline`, `list_baselines`, and `baselineId` on `calculate_critical_path`; the `report-status` and `analyze-schedule` skills use them.
  - **BREAKING (custom adapters):** `StorageAdapter` includes `BaselineRepository` (`getBaselines`, `getBaseline`, `createBaseline`, `deleteBaseline`).
  - MCP instructions and tool-selection eval cases now cover `log_time`, `update_time_entry`, `delete_time_entry` and milestone tasks.

### Patch Changes

- Updated dependencies [049ff34]
  - @critical-path/core@0.59.0
  - @critical-path/client@0.28.0

## 0.24.1

### Patch Changes

- Updated dependencies [0ac16b5]
  - @critical-path/core@0.58.0
  - @critical-path/client@0.27.2

## 0.24.0

### Minor Changes

- 224ad51: One scheduling engine, start constraints and dependency lag.
  
  - **BREAKING:** project-calendar critical path analysis now runs on the same date-based passes as assignee mode (every task on the project calendar), so the two cannot drift. Offsets are unchanged; dates now show a successor starting at the next working moment after its predecessor finishes (09:00 the next morning rather than 17:00), and results include `overallocations` and `scheduleId` as in assignee mode. Without a start date the analysis has offsets only, as before.
  - New `Task.earliestStart`: start no earlier than this date (a date-only value is the start of that day). Applies in critical path analysis and levelling, and on a summary task to every leaf under it.
  - New `TaskDependency.lagHours`: working hours to wait after the predecessor finishes (negative for a lead), accepted by `addDependency`, `POST /tasks/:id/dependencies` and MCP `add_dependency`. Links that differ only in lag are separate dependencies; the longer wait applies.
  - Levelling orders its backward pass topologically over dependency and resource links, so leads cannot break slack.
  - MCP `create_task` / `update_task` accept `earliestStart`.

### Patch Changes

- Updated dependencies [224ad51]
  - @critical-path/core@0.57.0
  - @critical-path/client@0.27.1

## 0.23.0

### Minor Changes

- 42ecdb9: Clearing fields over HTTP, validated dates, and correctable time entries.
  
  - Update bodies accept `null` to remove an optional field (tasks, projects, deliverables, containers, iterations and time entries); parsing turns it into `undefined`, which every store treats as removal. Required fields (titles, names, task `status` and `priority`) still reject it. New `applyUpdate(record, updates)` applies payloads the same way for optimistic UI state; the React and Svelte task and deliverable state use it.
  - **BREAKING:** every date field in request bodies must be an ISO date or date-time (`400` otherwise). Free-text dates used to be stored and then broke levelling, metrics and the ladder.
  - Time entries can be corrected and deleted: `engine.getTimeEntry` / `updateTimeEntry` / `deleteTimeEntry`, `GET | PATCH | DELETE /time-entries/:id`, and the matching client methods. The task's hour totals move by the difference, and `time.updated` / `time.deleted` events are published. A new `time.manage` permission (project managers and admins) covers other people's entries; anyone with `time.log` can manage their own.
  - `logTime` always requires the task to exist (it used to store orphan entries when no policy was enforced), and logs inside a transaction where the store supports one.
  - **BREAKING (custom adapters):** `TimeEntryRepository` gains `getTimeEntry(id)` and `updateTimeEntry(id, updates)`.
  - `FirebaseStore` updates every document inside `runTransaction` when the db supports it and implements `incrementTaskHours`, so concurrent updates and time logs are no longer lost. Pass Firestore's `FieldValue` as the new `fieldValue` option to add hour totals with `FieldValue.increment` (atomic, no contention) instead of transactions.
  - MCP: new `update_time_entry` and `delete_time_entry` tools.

### Patch Changes

- Updated dependencies [42ecdb9]
  - @critical-path/core@0.56.0
  - @critical-path/client@0.27.0

## 0.22.0

### Minor Changes

- 5dbf25b: Effort and progress roll-ups agree, count subtasks once and leave canceled work out.
  
  - New `getTaskEstimateHours(task)` is the one place that reads an estimate (0 for milestones; an explicit 0 counts). Critical path analysis, workload, the ladder, metrics/EVM and deliverable summaries all use it, along with `getSummaryTaskIds` / `getLeafTasks`.
  - **BREAKING:** a task with subtasks is a summary task. Critical path analysis schedules only leaf tasks: dependencies and deadlines on a summary apply to every leaf under it, and the summary is reported as a roll-up (`isSummary: true`; not in `criticalTaskIds`). Workload, the ladder and deliverable summaries count effort from leaves only, so an epic's estimate no longer doubles its subtasks'.
  - **BREAKING:** canceled tasks leave estimate totals and progress denominators in the ladder and deliverable summaries (their logged hours still count), so a project can reach 100% and `completed`. Canceled tasks have zero planned and earned value in EVM. The ladder and deliverable summaries use inferred progress (`inferTaskProgress`) like task metrics.
  - Unestimated tasks are listed in `unestimatedTaskIds`, and the hours assumed for them are configurable: `defaultEstimateHours` per call (`?defaultEstimateHours=` over HTTP, client and MCP options) or `criticalPathDefaultEstimateHours` on the engine. Default 1, as before.

### Patch Changes

- Updated dependencies [5dbf25b]
  - @critical-path/core@0.55.0
  - @critical-path/client@0.26.0

## 0.21.0

### Minor Changes

- 1021eb5: Status, workflow and effort integrity.
  
  - **BREAKING:** a task's `status` must be one of its project's statuses (`statusDefinitions`, else the workflow's), on create and update (`400` otherwise). Unknown keys are no longer guessed from their spelling (`unfinished` was treated as completed); `resolveStatusDefinition` returns `not_started` for them.
  - **BREAKING:** derived task fields are rejected in request bodies and left out of `CreateTaskInput`: `semanticStatus`, `loggedHours`, `actualHours`, `billableHours`, `actualDurationSeconds`, `actualDurationMinutes`, `billableDurationMinutes`, `inProgressSince`, `blockedSince`, `blockedDurationSeconds`. `semanticStatus` is always derived from the status, so CPM, metrics and lifecycle agree. Hours come from time entries.
  - `actualHours` is no longer overwritten with wall-clock time when a task leaves in-progress (logged effort was being lost). Elapsed time stays in `actualDurationSeconds` / `actualDurationMinutes`.
  - **BREAKING:** changing a project's statuses (`workflowId`, `workflow` or `statusDefinitions`) requires `statusMapping` for every status its tasks are in that the project will no longer have (`engine.updateProject(id, updates, { statusMapping })`, or `statusMapping` in the `PATCH /projects/:id` body); tasks are moved in the same operation. Deleting a workflow that a project uses, or removing a status tasks are in, is refused with the new `ConflictError` (`409`).
  - New projects are pinned to the workflow they start with, so a later default does not move them.
  - MCP: new `log_time` tool; `update_task` no longer takes `loggedHours`.

### Patch Changes

- Updated dependencies [1021eb5]
  - @critical-path/core@0.54.0
  - @critical-path/client@0.25.4

## 0.20.1

### Patch Changes

- 6c3359f: Dependency types now mean the same thing everywhere, and manual blocks are no longer cleared automatically.
  
  - **BREAKING:** `TaskDependency.type` is `'blocking' | 'relates_to'`. New `blocked_by` dependencies are rejected (`400` over HTTP, `ValidationError` from the engine). Records already stored as `blocked_by` are still read in the right direction.
  - New `precedenceOf(dependency)` returns the scheduling edge (`{ before, after }`) or `null` for `relates_to`. The cycle check, the dependency graph, lifecycle state, auto-unblocking, critical path analysis, the ladder and MCP all use it. Before, the cycle check accepted `blocked_by` loops that the critical path then scheduled silently, and rejected harmless `relates_to` back-links as circular.
  - `relates_to` links are no longer upstream or downstream in `getTaskDependencyGraph`, and no longer make a task blocked.
  - `calculateCPM` reports tasks on a dependency cycle in `cyclicTaskIds` instead of scheduling them silently.
  - **BREAKING:** auto-unblocking no longer writes to downstream tasks. `task.unblocked` is published when a task's upstream work is all finished; `isBlocked` / `blockedReason` are a manual block that stays until cleared. Dependency blocking is reported by `getTaskLifecycleState` (`blockingTaskIds`).
  - Canceled upstream tasks count as satisfied in lifecycle state too, matching auto-unblocking and critical path analysis.
- Updated dependencies [6c3359f]
  - @critical-path/core@0.53.0
  - @critical-path/client@0.25.3

## 0.20.0

### Minor Changes

- da622c9: Milestones and deadlines.
  
  - Tasks take `isMilestone` (a zero-duration checkpoint: no duration or effort whatever its estimate) and `deadline` (latest acceptable finish; a date-only value means the end of that working day).
  - Critical path analysis caps each task's late finish at its `deadline`, so a missed deadline shows as negative slack on the task and every task driving it. Schedules report `isMilestone`, `deadlineDate` and `deadlineVarianceHours` per task, and the analysis lists `missedDeadlineTaskIds`. In project-calendar mode, deadlines need a project start date and are ignored without one.
  - Deadlines also feed levelling: work behind a tight deadline gets less slack, so it is placed first under the default `'slack'` rule.
  - **BREAKING:** `CriticalPathAnalysis.missedDeadlineTaskIds` is a required field; code that builds analysis objects (for example test fixtures) must add it.
  - **BREAKING:** on assignee calendars, a zero-duration task (a milestone, or a finished task) now sits at the moment its predecessors finish (for example 17:00) instead of the next working morning.
  - `Iteration.type` no longer suggests `'milestone'`: iterations are time boxes, and dated checkpoints are milestone tasks. Existing values still load.
  - MCP: `create_task` and `update_task` accept `deadline` and `isMilestone`; task and schedule outputs describe them. Deliverables are no longer described as milestones.

### Patch Changes

- Updated dependencies [da622c9]
  - @critical-path/core@0.52.0
  - @critical-path/client@0.25.2

## 0.19.0

### Minor Changes

- e2f997c: Help agents find and use the right tools.
  
  - **Toolsets:** tools are grouped into `core`, `collaboration`, `scheduling`, `analytics` and `guidance`. `createCriticalPathMcpServer`, `registerWebMcpTools`, `useWebMCP` and `createWebMcpState` accept `toolsets` and `readOnly` alongside `tools`; the CLI takes `--toolsets`, `--tools` and `--read-only`. `selectTools()` and `TOOLSETS` are exported.
  - **Server instructions:** the MCP server sends `instructions` on connect (data model, id flow, which tool fits which request, skill index), built from the exposed tools by `buildAgentInstructions()`. WebMCP returns them as `handle.instructions`; `useWebMCP` and `WebMcpState` expose `instructions`.
  - **Agent skills:** six bundled playbooks (`plan-project`, `triage-tasks`, `analyze-schedule`, `report-status`, `plan-capacity`, `investigate-task`) in the Agent Skills `SKILL.md` format. Agents load them with the new `get_skill` tool or the `criticalpath://skills/{name}` resources; `npx @critical-path/mcp skills install` writes them to `.claude/skills`. `SKILLS` and `getSkill()` are exported and the files ship in the package.
  - **Descriptions** for every tool say when to use it, what it returns and which sibling to use instead; every argument is described. Unit tests lint descriptions and skills, and `pnpm --filter @critical-path/mcp eval:tools` measures tool choice with Claude.
  - **Structured results:** every tool declares an `outputSchema` and returns `structuredContent`. Errors carry recovery hints (for example, find valid ids with `list_tasks`).
  - **Annotations:** tools send `readOnlyHint`, `destructiveHint`, `idempotentHint` and `openWorldHint`.
  - `useWebMCP` no longer re-registers its tools on every render when `tools` is passed as an inline array.
  
  **BREAKING:** `list_projects`, `list_deliverables` and `list_comments` return `{ projects }`, `{ deliverables }` and `{ comments }` instead of arrays. Lookups that find nothing throw instead of returning `null`. Unknown names in `tools` throw. `ToolDefinition.annotations` uses the standard MCP names (`requiresConfirmation` is now `destructiveHint`), and `defineTool` requires `toolset` and `outputZodSchema`. See UPGRADING.md.
- 202a61d: Agents can now order work. New `add_dependency` and `remove_dependency` tools (core toolset) make a task wait for another, identified by the two task ids; adding an existing link returns it, a link that would form a loop is refused with a recovery hint, and removing a missing link returns `{ removed: 0 }`. `get_task` takes `includeDependencies: true` to return `dependencies: { dependsOn, dependents }` with each linked task's id, title, status and link type. The `plan-project` skill now creates the dependencies in its plan instead of asking the user to add them, and `analyze-schedule` and `investigate-task` read them from `get_task`. Hosts that expose the `core` toolset get the two new tools.

## 0.18.1

### Patch Changes

- da8c69b: Packages now include `CHANGELOG.md`, so agents and developers can read breaking changes in `node_modules`. READMEs link the new upgrade guide (`UPGRADING.md`, also at /getting-started/upgrading/ on the docs site), which coding agents in consumer apps can follow to migrate on their own.
- Updated dependencies [da8c69b]
  - @critical-path/core@0.51.1
  - @critical-path/client@0.25.1

## 0.18.0

### Minor Changes

- a7e9f4a: Tool fixes for the CLI, client, MCP and analysis queries.
  
  - **BREAKING (server):** workload and ladder query parameters are validated with the new `WorkloadQuerySchema` and `LadderQuerySchema` (exported from core). Unknown or invalid values (e.g. `interval=fortnight`, `defaultWeeklyCapacityHours=abc`) return `400` instead of silently producing odd results.
  - CLI `block`, `clarify` and `deliverable` merge into a task's existing `customFields` instead of replacing them. `deliverable` no longer swallows API errors. `subtask list` asks the server for the parent's subtasks instead of downloading every task. The CLI warns when sending an API key over plain HTTP to a remote host.
  - CLI `propose` and `subtask`, `client.createSubtask` and MCP `create_task` no longer force `draft` or `todo`. New tasks use the project workflow's default status unless one is given.
  - MCP `list_tasks` filters by `deliverableId`, `containerId` and `parentId` (`'none'` for top-level tasks). Resources and prompts wait for `engine.ready` and include at most 200 tasks. WebMCP sends standard `readOnlyHint`/`destructiveHint` annotations and registers nothing when its signal is already aborted.

### Patch Changes

- Updated dependencies [a7e9f4a]
  - @critical-path/core@0.51.0
  - @critical-path/client@0.25.0

## 0.17.2

### Patch Changes

- Updated dependencies [7896d0d]
  - @critical-path/core@0.50.0
  - @critical-path/client@0.24.5

## 0.17.1

### Patch Changes

- fc9740b: Require `@modelcontextprotocol/sdk` ^1.32.1, which fixes a high-severity advisory, and refresh vulnerable transitive dependencies (`proxy-addr`, `ip-address`, `fast-uri`). CI and release workflows are hardened; there are no other package changes.

## 0.17.0

### Minor Changes

- bbc4305: `customFields` on every entity.
  
  - Projects, workflows, teams, containers, iterations, comments, attachments, time entries, dependencies and webhooks now accept and return an optional `customFields` JSON object, as tasks and deliverables already did. Because request bodies are strict, this is the supported place for your own data. Task custom fields remain validated against `customFieldDefinitions`; on other entities any JSON object is stored as-is, and updates replace the whole object.
  - `SQLiteStore` keeps it in each table's JSON `extra` column, which now exists on every table. The storage conformance suite round-trips `customFields` on every entity, so custom adapters must too.
  - `UpdateIterationSchema` and `UpdateCommentSchema` are now strict, so unknown keys get `400` instead of being silently dropped.
  - MCP `create_project`, `create_task`, `update_task`, `create_deliverable` and `add_comment` accept `customFields`.

### Patch Changes

- Updated dependencies [bbc4305]
  - @critical-path/core@0.49.0
  - @critical-path/client@0.24.4

## 0.16.3

### Patch Changes

- Updated dependencies [cb71e39]
  - @critical-path/core@0.48.1
  - @critical-path/client@0.24.3

## 0.16.2

### Patch Changes

- Updated dependencies [f151568]
  - @critical-path/core@0.48.0
  - @critical-path/client@0.24.2

## 0.16.1

### Patch Changes

- Updated dependencies [fde5883]
  - @critical-path/core@0.47.0
  - @critical-path/client@0.24.1

## 0.16.0

### Minor Changes

- d82d168: Remaining effort and hidden work in critical path analysis.
  
  - New `effort` option (`'estimate'` by default, or `'remaining'`), with a `criticalPathEffort` engine default. With `'remaining'`, in-progress tasks are scheduled for `max(0, estimate - loggedHours)`, divided by allocation. Available on both critical path methods, `?effort=`, the client and the MCP tools. `getTaskScheduledHours(task, effort)` takes the basis.
  - New `includeHiddenWork` option for `calculatePortfolioCriticalPath` (`?includeHiddenWork=true`, client, MCP). It requires `workspace.manage`. Every other project in the caller's tenant then counts toward people's and teams' capacity without appearing in the results. Tasks from projects the caller cannot read appear only as `'hidden'`, and over-allocations are reported only when they involve a task in the results. `calculatePortfolioCPM` project inputs accept `background: 'visible' | 'hidden'`.

### Patch Changes

- Updated dependencies [d82d168]
  - @critical-path/core@0.46.0
  - @critical-path/client@0.24.0

## 0.15.0

### Minor Changes

- 3c08dd9: Critical path analysis across projects, and finished tasks take no time.
  
  - New `engine.calculatePortfolioCriticalPath({ projectIds?, projectOrder?, ...options })` and `calculatePortfolioCPM`. They analyse several projects together. Each project keeps its own start and calendar, dependencies between projects are honoured, and with `calendars: 'assignee'` and `levelResources: true`, people and team pools are shared, so nobody is booked above capacity across projects. `projectOrder` ranks projects for levelling. The result has one analysis per project, the latest end, and the combined `overallocations`.
  - Only projects the caller can read are included. Without `projectIds`, unreadable projects are left out; unreadable or unknown ids are rejected. Runs above `portfolioTaskLimit` (engine config, default 5000 tasks) are rejected.
  - REST: `GET /portfolio/critical-path?projectIds=...&projectOrder=...`. Client: `calculatePortfolioCriticalPath`. MCP: `calculate_portfolio_critical_path`.
  - **BREAKING (behaviour):** completed and canceled tasks now take no time in all critical path analysis and occupy nobody when levelling, so durations and dates reflect remaining work. New helpers: `isTaskFinished` and `getTaskScheduledHours`.

### Patch Changes

- Updated dependencies [3c08dd9]
  - @critical-path/core@0.45.0
  - @critical-path/client@0.23.0

## 0.14.2

### Patch Changes

- Updated dependencies [b3ef9c6]
  - @critical-path/core@0.44.0
  - @critical-path/client@0.22.3

## 0.14.1

### Patch Changes

- Updated dependencies [867cdae]
  - @critical-path/core@0.43.1
  - @critical-path/client@0.22.2

## 0.14.0

### Minor Changes

- efa342f: Partial task allocation.
  
  - New `Task.allocation`, in (0, 1], default 1: the share of the assignee's time a task takes. Estimates are effort, so in critical path analysis (every mode) a task spans `effort / allocation` working hours. Results report `allocation` per task, and `durationHours` is the elapsed span. New helpers: `getTaskAllocation` and `getTaskElapsedHours`.
  - Resource levelling uses capacity. Each assignee has 100% at any moment, so fractional tasks can run side by side and others wait for enough capacity. Slack links only tasks that cannot overlap.
  - Assignee-mode results include `overallocations`: periods where an assignee is booked above 100%, with the total and the tasks involved. Empty after levelling.
  - Fix: `createTask` stored only an explicit list of fields; it now keeps `allocation`.
  - MCP `create_task` and `update_task` accept `allocation`.

### Patch Changes

- Updated dependencies [efa342f]
  - @critical-path/core@0.43.0
  - @critical-path/client@0.22.1

## 0.13.0

### Minor Changes

- f548659: Resource levelling for critical path analysis.
  
  - `calculateCriticalPath(id, { calendars: 'assignee', levelResources: true })`, or `criticalPathLevelResources` on the engine, schedules each assignee on one task at a time. Tasks are placed in priority order at the earliest time their predecessors are done and their assignee is free on their own calendar. Tasks are not split, and unassigned tasks are unconstrained.
  - `levelingPriority`: `'slack'` (default: least unlevelled slack, then task priority), `'priority'`, `'dueDate'` or `'order'`.
  - Slack and critical tasks are recomputed over dependencies plus each assignee's task sequence. Tasks report `levelingDelayHours` and `waitingOn`; the analysis reports `leveled` and `unleveledProjectEndDate`.
  - REST: `?levelResources=true&levelingPriority=...` (400 for invalid values, or for levelling without `calendars=assignee`). Client options and MCP arguments to match.

### Patch Changes

- Updated dependencies [f548659]
  - @critical-path/core@0.42.0
  - @critical-path/client@0.22.0

## 0.12.1

### Patch Changes

- Updated dependencies [65044e3]
  - @critical-path/core@0.41.0
  - @critical-path/client@0.21.1

## 0.12.0

### Minor Changes

- cfd3215: Critical path analysis can schedule each task on its assignee's calendar.
  
  - `calculateCriticalPath(projectId, { calendars: 'assignee' })`, or `criticalPathCalendars: 'assignee'` on the engine, schedules each task on the assignee's `schedule` (from `users`), then the task team's schedule, then the project calendar. Passes run on dates, so a Friday-off assignee pushes their successors to Monday. Slack is measured in each task's own working hours, and each task reports the `scheduleId` it used. Without a project start date, assignee mode starts today (UTC midnight). Calendars are evaluated in UTC.
  - The default `'project'` mode is unchanged.
  - REST: `GET /projects/:id/critical-path?calendars=assignee` (unknown values return 400). Client: `calculateCriticalPath(id, { calendars })`. MCP: a `calendars` argument on `calculate_critical_path`.
  - New calendar helpers `nextWorkingTime` and `previousWorkingTime`, and `resolveTaskSchedule`.

### Patch Changes

- Updated dependencies [cfd3215]
  - @critical-path/core@0.40.0
  - @critical-path/client@0.21.0

## 0.11.11

### Patch Changes

- Updated dependencies [c7ad4d4]
  - @critical-path/core@0.39.0
  - @critical-path/client@0.20.9

## 0.11.10

### Patch Changes

- Updated dependencies [8e52679]
  - @critical-path/core@0.38.0
  - @critical-path/client@0.20.8

## 0.11.9

### Patch Changes

- Updated dependencies [d4477b1]
  - @critical-path/core@0.37.0
  - @critical-path/client@0.20.7

## 0.11.8

### Patch Changes

- 85d9bb5: Publish only what consumers need.
  
  - Packages no longer ship compiled tests or TypeScript sources (`files: ["dist", "!dist/**/*.test.*"]`). `@critical-path/core` goes from 330 files to 146.
  - `exports` maps list `types` first, as TypeScript's resolution expects.
- Updated dependencies [85d9bb5]
  - @critical-path/core@0.36.1
  - @critical-path/client@0.20.6

## 0.11.7

### Patch Changes

- Updated dependencies [810d8d1]
  - @critical-path/core@0.36.0
  - @critical-path/client@0.20.5

## 0.11.6

### Patch Changes

- Updated dependencies [b13f7c4]
  - @critical-path/core@0.35.0
  - @critical-path/client@0.20.4

## 0.11.5

### Patch Changes

- Updated dependencies [1cc0d4c]
  - @critical-path/core@0.34.0
  - @critical-path/client@0.20.3

## 0.11.4

### Patch Changes

- Updated dependencies [aa94129]
  - @critical-path/core@0.33.0
  - @critical-path/client@0.20.2

## 0.11.3

### Patch Changes

- Updated dependencies [a3fe03d]
  - @critical-path/core@0.32.0
  - @critical-path/client@0.20.1

## 0.11.2

### Patch Changes

- Updated dependencies [40e5958]
  - @critical-path/core@0.31.0
  - @critical-path/client@0.20.0

## 0.11.1

### Patch Changes

- Updated dependencies [b453472]
  - @critical-path/client@0.19.0

## 0.11.0

### Minor Changes

- cdb300a: Task filtering and pagination.
  
  **@critical-path/core**
  - New `engine.queryTasks(query)` and `engine.queryActivities(query)` return `Page<T>` (`{ items, nextCursor }`).
    - Tasks are ordered oldest first, activities newest first, using keyset cursors on `createdAt` then `id`.
    - Task filters: `status[]`, `priority[]`, `assigneeId` (also matches `assignees`), `iterationId`, `deliverableId`, `containerId`, `parentId` (`null` means top-level), `projectIds`.
    - Results are limited to projects the actor can read.
  - **BREAKING (storage adapters):** `queryTasks` and `queryActivities` are required. `SQLiteStore` filters and pages in SQL and adds indexes for tasks, activities, comments and dependencies. Helpers (`paginate`, `matchesTaskQuery`, cursors, `DEFAULT_PAGE_SIZE` / `MAX_PAGE_SIZE`) are exported for custom adapters.
  
  **@critical-path/server**
  - **BREAKING:** `GET /tasks` and `GET /activities` are paginated (default 100, max 500) and return `nextCursor`. `GET /tasks` accepts the filters above as query parameters. Unknown parameters return `400`.
  
  **@critical-path/client**
  - `getTasks` and `getActivities` follow pagination and still return everything. New `queryTasks` and `queryActivities` return single pages.
  
  **@critical-path/mcp**
  - **BREAKING:** `list_tasks` returns `{ tasks, nextCursor }` and accepts `iterationId`, `limit` and `cursor`. It now filters in the store instead of loading every task.

### Patch Changes

- Updated dependencies [cdb300a]
  - @critical-path/core@0.30.0
  - @critical-path/client@0.18.0

## 0.10.4

### Patch Changes

- Updated dependencies [a019d37]
  - @critical-path/core@0.29.0
  - @critical-path/client@0.17.0

## 0.10.3

### Patch Changes

- 4fbbc40: Complete the plugin system.
  
  **@critical-path/core**
  - `plugin.init(engine)` now runs at startup. `engine.ready` resolves after seeding and every plugin's `init`; init failures reject `ready`.
  - **BREAKING:** `customFieldTypes` is now `CustomFieldType[]` (`{ type, label?, validate(value, definition) }`), not unused definitions. Projects may use registered types in `customFieldDefinitions`; unknown types are rejected on project create and update. New `validateCustomFieldDefinitions`, and `validateCustomFieldValues` accepts the registered types.
  - **BREAKING:** before-hook output is now validated (workflow transitions, custom fields) like caller input. Hooks cannot change a task's `projectId` (rejected on create, ignored on update), `id` or `createdAt`.
  - After-hook errors are logged with the plugin id instead of failing an already-stored write.
  - **BREAKING:** `beforeTaskDelete` and `afterTaskDelete` receive the task as a second argument.
  - **BREAKING:** required custom fields are enforced even when `customFields` is omitted.
  - New plugin `routes` and `middleware` types (`PluginRoute`, `PluginMiddleware`, `PluginRequestContext`).
  
  **@critical-path/server**
  - Serves plugin `routes` (with `:param` patterns) before built-in routes, and runs plugin `middleware` around every routed request after authentication. Handlers receive the caller's `withActor` engine.
  - Awaits `engine.ready` before handling requests.
  
  **@critical-path/mcp**
  - Awaits `engine.ready` before running tools.
- Updated dependencies [4fbbc40]
  - @critical-path/core@0.28.0
  - @critical-path/client@0.16.1

## 0.10.2

### Patch Changes

- Updated dependencies [1a516bd]
  - @critical-path/core@0.27.0
  - @critical-path/client@0.16.0

## 0.10.1

### Patch Changes

- 719e844: Role-based authorization and multi-tenancy.
  
  **@critical-path/core**
  - New `authorize` engine option and `createRolePolicy()`:
    - Project roles (`viewer`, `contributor`, `project_manager`, `admin`) come from `project.members`.
    - Workspace superusers come from `actor.roles`.
    - Authors manage their own comments and attachments.
    - Checks run on `withActor` views. Unreadable or cross-tenant projects behave as not found, denied actions throw the new `ForbiddenError`, and lists are filtered.
  - `Actor` gains `tenantId` and `roles`. Projects, workflows and teams gain `tenantId`, stamped from the actor and never accepted from payloads. Reads are scoped to the actor's tenant, including the default-workflow fallback.
  - **BREAKING:** `Project.members` is now `{ userId, role }[]` (was `string[]`). Project creators become `admin` members.
  - New `engine.getActivities()` and `engine.getTimeEntries()`, which respect authorization.
  - **BREAKING:** on views, presigned uploads require `projectId` and are confined to `projects/<projectId>/`. The presign request schema now requires `projectId`.
  - `SQLiteStore` persists `tenantId` (migrated automatically).
  
  **@critical-path/server**
  - `RequestContext` gains `tenantId` and `roles`, which are passed to the actor. `ForbiddenError` maps to `403`. Activities and time entries are read through the engine.
  
  **@critical-path/client / @critical-path/mcp**
  - Rebuilt for the new presign `projectId` requirement and project member shape.
- Updated dependencies [719e844]
  - @critical-path/core@0.26.0
  - @critical-path/client@0.15.1

## 0.10.0

### Minor Changes

- fd79762: **BREAKING:** strict request bodies, no identity in payloads, and CORS off by default.
  
  **@critical-path/core**
  - Request schemas are strict: unknown keys, server-assigned fields and identity fields are rejected instead of stripped.
  - Identity is never read from payloads. `updateTask` no longer reads `actorId`/`actorName`/`actorType`/`actor` from the update object; pass them as the third `options` argument or use `withActor`. `addComment`, `addCommentReaction`, `removeCommentReaction` and `createAttachment` take the actor from `withActor`, falling back to an optional `authorId`/`userId`/`uploaderId`, then `'system'`.
  - Schemas export request body types (`CreateTaskBody`, `UpdateTaskBody`, ...).
  
  **@critical-path/server**
  - Bodies containing unknown, server-assigned or identity fields return `400`.
  - Every request runs as the `getContext` user, or `ANONYMOUS_ACTOR` (`anonymous`). Authors of comments, reactions, attachments and time entries are no longer accepted from bodies.
  - `DELETE /comments/:id/reactions` takes `?emoji=` only.
  - CORS is off by default (`cors: false`). Pass `cors: { origins: [...] }` to allow cross-origin browsers.
  
  **@critical-path/client**
  - Method parameters use the server's body types, so identity fields no longer type-check. `addCommentReaction`/`removeCommentReaction` take `{ emoji }`; `addTodo`/`toggleTodo` drop the actor options argument.
  - New `updateProject`, `deleteProject` and `addDependency`. `uploadAttachmentFile` base64-encodes binary data (previously it sent unusable JSON for `Uint8Array`/`ArrayBuffer`).
  - CLI: `--author`, `--actor-id`, `--actor-name`, `--agent-name` and `CRITICAL_PATH_AUTHOR_ID`/`ACTOR_ID`/`AGENT_NAME` are removed; identity comes from the `--key` token via the server's `getContext`.
  
  **@critical-path/mcp**
  - Tool arguments are strict: undeclared arguments return an `isError` result.
  - `add_comment` no longer takes `authorId`. With an `engine`, writes are attributed to the new `actor` server option (default `DEFAULT_MCP_ACTOR`).
  
  **@critical-path/react / @critical-path/svelte**
  - `addReaction`/`removeReaction` take `(commentId, emoji)`; comment and attachment inputs no longer accept `authorId`/`uploaderId`. Task, comment and deliverable update parameters use the schema body types.

### Patch Changes

- Updated dependencies [fd79762]
  - @critical-path/core@0.25.0
  - @critical-path/client@0.15.0

## 0.9.0

### Minor Changes

- b54e22c: Validate request bodies with shared zod schemas and publish an OpenAPI document.
  
  **@critical-path/core**
  - New `@critical-path/core/schemas` subpath with create/update schemas for every resource and `parsePayload(schema, data)`. Kept off the package root so browser bundles do not include zod. `zod` is now a dependency of core.
  - `ValidationError` carries an optional `issues: { path, message }[]`.
  
  **@critical-path/server**
  - All request bodies are validated. Invalid bodies return `400` with `issues`. Server-assigned fields (`id`, `createdAt`, `updatedAt`, task `key`, owning `projectId` on updates) and unknown keys are stripped, so a `PATCH` can no longer move a task to another project.
  - Comments, reactions and attachments require an author unless `getContext` resolves the caller. Attachment `mimeType` and `sizeBytes` default to `application/octet-stream` and `0` for linked files.
  - New `GET /openapi.json` and `buildOpenApiDocument()` (OpenAPI 3.1, request bodies generated from the validation schemas).
  
  **@critical-path/mcp**
  - Tool `inputSchema`s are generated from their zod schemas via the new `defineTool`, removing the hand-written JSON copies.
  
  **@critical-path/svelte**
  - Rebuilt with the bundled `@critical-path/mcp` changes.

### Patch Changes

- Updated dependencies [b54e22c]
  - @critical-path/core@0.24.0
  - @critical-path/client@0.14.9

## 0.8.0

### Minor Changes

- 6dd5529: Add request context, authentication hooks and actor attribution.
  
  **@critical-path/core**
  - New `engine.withActor(actor)` returns a per-request view that attributes every mutation (activity log, comment authors, reactions, time entries, attachment uploaders, task reporters) to the actor and ignores identity fields supplied in payloads. New exported `Actor` type.
  
  **@critical-path/server**
  - New router options, accepted by all adapters as a second argument: `getContext` (resolve the caller per request), `requireAuth` (401 without a user), `basePath` (exact mount path), and `cors` (origin allow-list, credentials, or `false`).
  - With a resolved user, identity fields in request bodies (`actorId`, `authorId`, `userId`, `uploaderId`) are ignored. Reaction routes no longer require `userId` in the body when a user is resolved.
  - `createSvelteKitHandler` options take `getContext(event)` so `event.locals` is available; `configOrRouter` is now optional.
  - New `createUniversalHandler(config, options)` for Workers, Deno, Bun and Hono.
  - `handleRequest(request, { getContext })` lets custom adapters supply a per-request resolver.
  
  **@critical-path/mcp**
  - CLI `--api` mode reads `CRITICAL_PATH_API_TOKEN` (sent as a Bearer token) and accepts repeatable `--header "Name: value"`, warning when credentials would go over plain http to a remote host.

### Patch Changes

- Updated dependencies [6dd5529]
  - @critical-path/core@0.23.0
  - @critical-path/client@0.14.8

## 0.7.0

### Minor Changes

- b243a37: Fix correctness and safety issues found in a code audit.
  
  **@critical-path/core**
  - `SQLiteStore` now loads `node:sqlite` via `process.getBuiltinModule`, fixing `require is not defined` when constructed from a filename in plain Node ESM.
  - Removed the unused `better-sqlite3` runtime dependency.
  - `engine.addDependency` now detects indirect cycles (e.g. A → B → C → D → A), not just cycles between direct neighbours.
  - Fixed `generateKeyBetween` returning out-of-range, duplicate keys after repeated inserts after the same item. It now throws a `RangeError` when `a >= b`.
  - Added `engine.deleteProject(id)`, which deletes a project's tasks through `deleteTask` and publishes a new `project.deleted` event and webhook.
  - Added exported `ValidationError` and `NotFoundError` classes. `logTime` now rejects non-numeric hours.
  
  **@critical-path/server**
  - `DELETE /projects/:id`, `POST /tasks/:id/dependencies` and `POST /time-entries` now go through the engine, so cycle checks, hour validation, roll-ups, events and webhooks apply.
  - Added `PATCH /projects/:id`.
  - `DELETE` on a resource that does not exist now returns `404` instead of `200 { success: false }`.
  - Malformed JSON returns `400`, validation errors `400`, `NotFoundError` `404`, and dependency cycles `409`. Unexpected errors return a generic `500` message outside development.
  - `OPTIONS` preflight requests return `204` with CORS headers.
  - New router/adapter options: `onError(error, request)` to report unexpected errors or return a custom response, and `exposeErrors` to include real messages in 500 responses (defaults to on only when `NODE_ENV === 'development'`).
  - `createNextHandler` returns a callable handler that also exposes per-method properties, so `export { handler as GET }` works as documented.
  
  **@critical-path/mcp**
  - Tools excluded via the `tools` option can no longer be called by name.
  - Tool arguments are validated with each tool's zod schema; undeclared fields are stripped.
  - Tool listings include `title` and MCP `readOnlyHint` / `destructiveHint` annotations.
  
  **@critical-path/svelte**
  - Rebuilt with the bundled `@critical-path/mcp` WebMCP argument validation.
  
  **@critical-path/client**
  - Delete methods resolve to `false` when the server returns `404`, keeping their boolean contract with the new server behaviour.

### Patch Changes

- Updated dependencies [b243a37]
  - @critical-path/core@0.22.0
  - @critical-path/client@0.14.7

## 0.6.9

### Patch Changes

- Updated dependencies [f3301bf]
  - @critical-path/core@0.21.0
  - @critical-path/client@0.14.6

## 0.6.8

### Patch Changes

- Updated dependencies [8acf018]
  - @critical-path/client@0.14.5

## 0.6.7

### Patch Changes

- Updated dependencies [b8a68dd]
  - @critical-path/core@0.20.2
  - @critical-path/client@0.14.4

## 0.6.6

### Patch Changes

- Updated dependencies [500b353]
  - @critical-path/core@0.20.1
  - @critical-path/client@0.14.3

## 0.6.5

### Patch Changes

- Updated dependencies [c83235b]
  - @critical-path/core@0.20.0
  - @critical-path/client@0.14.2

## 0.6.4

### Patch Changes

- Updated dependencies [f816145]
  - @critical-path/core@0.19.1
  - @critical-path/client@0.14.1

## 0.6.3

### Patch Changes

- Updated dependencies [f539a11]
  - @critical-path/client@0.14.0

## 0.6.2

### Patch Changes

- Updated dependencies [1c85472]
  - @critical-path/client@0.13.1

## 0.6.1

### Patch Changes

- Updated dependencies [b86b6fc]
  - @critical-path/client@0.13.0

## 0.6.0

### Minor Changes

- 31a6dde: Promote task blocking state (`isBlocked: boolean` and `blockedReason: string | null`) to first-class fields on `Task`, `CreateTaskInput`, and `UpdateTaskInput`.
  
  - **Domain Events**: Introduced `TaskBlockedEvent` (`task.blocked`) and updated `TaskUnblockedEvent` (`task.unblocked`) to support explicit unblocking.
  - **Lifecycle Derivation**: Updated `deriveTaskStatus` and `deriveTaskLifecycleState` to reflect `task.isBlocked` directly alongside upstream dependency checks.
  - **Engines & Storage**: Added `isBlocked` and `blockedReason` persistence to `SQLiteStore`, `FirebaseStore`, and `InMemoryStore`.
  - **MCP Server**: Added `isBlocked` and `blockedReason` parameter options to `create_task` and `update_task` tool schemas.

### Patch Changes

- Updated dependencies [31a6dde]
- Updated dependencies [31a6dde]
  - @critical-path/core@0.19.0
  - @critical-path/client@0.12.1

## 0.5.0

### Minor Changes

- adf44f6: Add headless workload and capacity distribution engine for streamgraphs, stacked area charts, and team capacity planning. Features include contiguous calendar bucketing (`day`, `week`, `month`), multi-dimension grouping (`assignee`, `team`, `taskType`, `priority`, `status`), effort metric distribution (`scheduled`, `logged`, `remaining`, `blended`), tabular zero-filled series matrix for D3 stack layouts, and capacity/utilization thresholds.

### Patch Changes

- Updated dependencies [adf44f6]
  - @critical-path/core@0.18.0
  - @critical-path/client@0.12.0

## 0.4.0

### Minor Changes

- 9c31e8d: Introduce comprehensive Task Metrics, Inferred Actuals, Progress Inference, Earned Value Management (EVM), and Time-Series Progress History Curve Profiling.
  - **Inferred Actuals**: Automatic start/completion auto-stamping on workflow transitions with fallback inference from activity logs, plus automatic completion timestamp clearing on task re-open.
  - **Reality Delta**: Multi-dimensional variance analysis comparing planned estimates to logged hours (`effortVarianceHours`, `durationVarianceHours`, `accuracyRatio`, `isOverdue`, `isOverEstimate`).
  - **Progress Inference**: Deterministic priority waterfall resolving completion progress across explicit values, checklist/todo completion ratios, logged effort, and elapsed schedule time.
  - **Earned Value Management (EVM)**: Task-level PV, EV, AC, CV, SV, CPI, and SPI calculations.
  - **Time-Series History & Curve Shapes**: Historical timeline reconstruction from activity logs with piecewise interpolation curve classification (`linear`, `s_curve`, `early_surge`, `late_rush`, `stalled`).
  - **Full-Stack Integration**: REST endpoints (`/tasks/:id/metrics`, `/tasks/:id/progress-history`), Client SDK methods, React `useTaskMetrics` hook, Svelte 5 `TaskMetricsState`, and MCP tools (`get_task_metrics`, `get_task_progress_history`).

### Patch Changes

- Updated dependencies [9c31e8d]
  - @critical-path/core@0.17.0
  - @critical-path/client@0.11.0

## 0.3.1

### Patch Changes

- b4b2c98: Generalize tool descriptions for timeline ladder of abstraction tools.

## 0.3.0

### Minor Changes

- e2a7eef: Introduce Ladder of Abstraction and Critical Path Method (CPM) timeline synthesis to the framework data model:
  - **Core Domain**: Multi-scale timeline synthesis model across Macro phase rollups, Standard CPM Gantt schedule (early/late bounds, float/slack calculation, bottleneck identification), and Concrete grounding (deliverables, file attachments, daily effort distribution, and reality deltas). Added `calculateCriticalPath`, `getTimelineLadder`, and `getTaskLadder` to `CriticalPathEngine`.
  - **Server Router**: HTTP endpoints `GET /projects/:id/critical-path`, `GET /projects/:id/ladder`, and `GET /tasks/:id/ladder`.
  - **Client SDK**: `CriticalPathClient` methods `calculateCriticalPath`, `getTimelineLadder`, and `getTaskLadder`.
  - **MCP**: New AI tools `calculate_critical_path`, `get_timeline_ladder`, and `get_task_ladder`.
  - **React**: Custom hooks `useTimelineLadder`, `useCriticalPath`, and `useTaskLadder`.
  - **Svelte 5**: Svelte 5 Runes state classes `TimelineLadderState` and `CriticalPathState`.

### Patch Changes

- Updated dependencies [e2a7eef]
  - @critical-path/core@0.16.0
  - @critical-path/client@0.10.0

## 0.2.0

### Minor Changes

- ed51060: Add Model Context Protocol (MCP) server and client-side WebMCP support:
  - New `@critical-path/mcp` package providing standard MCP server (`createCriticalPathMcpServer`, stdio transport, resources, prompts) and CLI (`npx @critical-path/mcp`).
  - Client-side WebMCP browser integration (`registerWebMcpTools`) adhering to W3C WebML CG specification with ambient project scoping.
  - First-class React hook `useWebMCP` in `@critical-path/react`.
  - First-class Svelte 5 runes state `WebMcpState` and `createWebMcpState` in `@critical-path/svelte`.
