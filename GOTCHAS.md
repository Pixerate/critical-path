# Critical Path - Gotchas & Workarounds

This document tracks known issues, pitfalls, non-obvious quirks, and their solutions or workarounds across the Critical Path repository. AI agents and contributors must consult this document when debugging or encountering unexpected behavior and update it whenever a new gotcha or workaround is discovered.

---

## Template for New Entries

```markdown
### [Short Description of Issue / Pitfall]
- **Area / Package**: (e.g. `@critical-path/core`, `@critical-path/server`, CI/CD, SQLiteStore)
- **Symptom / Behavior**: Describe what fails or behaves unexpectedly.
- **Root Cause**: Explain why it happens.
- **Solution / Workaround**: Step-by-step instructions or code snippets to fix or work around the problem.
```

---

## Known Gotchas

### Importing `@critical-path/mcp` in Browser Bundlers (Vite, Next.js client, SvelteKit)
- **Area / Package**: `@critical-path/mcp`, `@critical-path/react`, `@critical-path/svelte`
- **Symptom / Behavior**: Vite or client-side bundler warns `Module "node:process" has been externalized for browser compatibility` or attempts to bundle `@modelcontextprotocol/sdk/server/stdio.js`.
- **Root Cause**: The root entrypoint `@critical-path/mcp` exports both the standard server (which imports Node stdio transports) and the WebMCP client.
- **Solution / Workaround**: Client-side UI code or hooks should import from the dedicated `@critical-path/mcp/web` subpath export:
  ```ts
  import { registerWebMcpTools } from '@critical-path/mcp/web';
  ```
  Both `@critical-path/react` (`useWebMCP`) and `@critical-path/svelte` (`createWebMcpState`) already use this subpath internally.

### Publishing New Scoped Packages via npm Trusted Publishing / Changesets
- **Area / Package**: CI/CD, `@critical-path/mcp`, `.changeset`
- **Symptom / Behavior**: `changeset publish` in GitHub Actions fails with `Package @critical-path/<pkg> was not found in the registry` and `ENEEDAUTH: This command requires you to be logged in to https://registry.npmjs.org/`.
- **Root Cause**: npm Trusted Publishing (OIDC Provenance) requires the package to already exist on npmjs.com with Trusted Publisher configured in its settings, or requires an `NPM_TOKEN` secret for initial creation. Additionally, scoped packages default to private unless `"publishConfig": { "access": "public" }` is explicitly present in the package's `package.json`.
- **Solution / Workaround**:
  1. Always add `"publishConfig": { "access": "public" }` to new package `package.json` files.
  2. For the very first publish of a brand new scoped package name, either provide `NPM_TOKEN` with write permission in GitHub Actions secrets, or manually publish version `0.1.0` once with `npm publish --access public` and configure the GitHub repository as a Trusted Publisher on npmjs.com.

### Firebase App Hosting Deployment Requires `apps/docs/package-lock.json` Sync
- **Area / Package**: `apps/docs`, Firebase App Hosting, Cloud Build
- **Symptom / Behavior**: Cloud Build step 3 fails with `npm error code EUSAGE: npm ci can only install packages when your package.json and package-lock.json are in sync. Missing: <pkg> from lock file`.
- **Root Cause**: Firebase App Hosting runs in `apps/docs` and uses `npm ci` rather than `pnpm install`. Modifying `apps/docs/package.json` with `pnpm` updates `pnpm-lock.yaml`, but leaves `apps/docs/package-lock.json` outdated.
- **Solution / Workaround**: Whenever adding or updating dependencies in `apps/docs`, always regenerate `apps/docs/package-lock.json`:
  ```bash
  cd apps/docs && npm install --package-lock-only
  ```

### Greedy Subpath Stripping in Server Router with Repeated Route Names
- **Area / Package**: `@critical-path/server`, `CriticalPathRouter`
- **Symptom / Behavior**: Requests to endpoints such as `/api/critical-path/projects/:id/critical-path` return 404 Not Found even though the subresource route handler is defined.
- **Root Cause**: The router stripped the route prefix using a greedy regular expression `pathname.replace(/^.*\/critical-path\/?/, '')`. When the pathname contains the prefix substring again deeper in the route path (e.g. `/api/critical-path/.../critical-path`), the greedy `.*` consumed everything up to the second occurrence, resulting in an empty or corrupt subpath.
- **Solution / Workaround**: Use a non-greedy wildcard `^.*?\/critical-path\/?` so only the base route prefix is stripped, leaving subsequent path segments intact:
  ```ts
  const subpath = pathname.replace(/^.*?\/critical-path\/?/, '').replace(/^\/+/, '');
  ```

### Continuous Stacked Layouts & Streamgraphs Require Tabular Zero-Filling
- **Area / Package**: `@critical-path/core`, `@critical-path/react`, `@critical-path/svelte`, D3 (`d3.stack`, `d3.stackOffsetWiggle`)
- **Symptom / Behavior**: Streamgraph or stacked area SVG path `d` attributes evaluate to `NaN` or fail to render entirely when certain series (assignees, teams, task types) have no activity in particular time buckets.
- **Root Cause**: D3 baseline offset algorithms (notably `d3.stackOffsetWiggle` and `d3.stackOffsetSilhouette`) calculate weighted baselines across all layers simultaneously. If any key in `seriesKeys` is `undefined` in any bucket `values`, D3 arithmetic results in `NaN`, which poisons the entire path calculation.
- **Solution / Workaround**: In `calculateWorkloadDistribution`, the engine collects all unique `seriesKeys` across the entire queried timeline upfront and initializes every bucket's `values` dictionary with `0` for every key. When writing custom aggregators for continuous stacked visualizations, always ensure every series key is explicitly zero-filled in every bucket.

### Deterministic Reference Dates in Task Progress & EVM Domain Tests
- **Area / Package**: `@critical-path/core`, `reconstructTaskProgressHistory`, `calculateTaskEVM`
- **Symptom / Behavior**: Tests asserting curve profiles (`linear`, `s_curve`, `early_surge`, `late_rush`) intermittently or suddenly fail with `expected 'stalled'` days after being authored.
- **Root Cause**: `reconstructTaskProgressHistory` and `calculateTaskEVM` evaluate stalls and schedule durations relative to `referenceDate ?? new Date()`. If unit test fixtures hardcode historical activity dates without specifying `referenceDate`, real time elapsing causes `now - lastActivity > stallThresholdMs` (5 days), misclassifying normal progress as `'stalled'`.
- **Solution / Workaround**: Always supply an explicit, deterministic `referenceDate` in unit test options when verifying time-sensitive progress curves or EVM calculations:
  ```ts
  const referenceDate = new Date('2026-09-09T12:00:00Z');
  const history = reconstructTaskProgressHistory(task, activities, { referenceDate });
  ```

### Daylight Saving Time (DST) & Cross-Timezone Drift in Working Hour Calculations
- **Area / Package**: `@critical-path/core`, `calendar.ts`, `cpm.ts`, `workload.ts`
- **Symptom / Behavior**: Calculating working hour durations across Daylight Saving Time (DST) clock change weekends or comparing dates across client/server timezones causes 1-hour schedule drifts or off-by-one errors when using local time methods (`getHours()`, `getDate()`) or naive millisecond offsets `(end - start) / 86400000`.
- **Root Cause**: Local time objects shift clocks by $\pm 1$ hour on DST transitions, making a 24-hour day 23 or 25 hours. When servers and browsers run in different local timezones, string parses like `new Date('2026-09-01')` shift calendar days backwards or forwards based on local UTC offset.
- **Solution / Workaround**: The calendar engine never uses the host's local time. Day iteration uses ISO `YYYY-MM-DD` date keys and UTC day arithmetic (`Date.UTC(y, m, d)`). A schedule's `timezone` is applied explicitly via `Intl`: each local day's working windows are converted to absolute instants, so offsets and DST changes come out right on any server. Inside the calendar module, pass date keys (not UTC-midnight `Date` objects) to day-level helpers, since a `Date` is read as an instant and moved to its local date in the schedule's zone.

### Firebase App Hosting Default Domain vs Custom Domain in Astro Sitemaps
- **Area / Package**: `apps/docs`, Astro Starlight, Firebase App Hosting
- **Symptom / Behavior**: `sitemap.xml` returns 200 on the live deployment (e.g. `*.uchiage.app`), but search crawlers fail because `<loc>` points to sub-sitemaps on an unconfigured custom domain returning HTTP 404.
- **Root Cause**: Astro's sitemap generation relies on `site` defined in `astro.config.mjs`. If set to a custom domain before DNS/domain verification completes in Firebase App Hosting, the generated sitemap index directs bots to 404s.
- **Solution / Workaround**: Configure `site: process.env.DOCS_SITE_URL || 'https://criticalpath.uchiage.app'` in `astro.config.mjs` and sync scripts generating `robots.txt`, `sitemap.xml`, and `llms.txt` so default builds produce valid URLs for the active deployment host.

### Optimistic Temporary Task IDs (`temp_...`) in In-Flight Updates & Deletions
- **Area / Package**: `@critical-path/svelte`, `@critical-path/react`, `@critical-path/core`
- **Symptom / Behavior**: When a user rapidly edits or deletes a task immediately after creating it, server requests fail with `404 Task not found: "temp_171..."`.
- **Root Cause**: The client assigns a temporary ID (e.g. `temp_${Date.now()}_...`) optimistically. If an edit or delete action fires before the server's `createTask` HTTP POST resolves, the client sends the unresolved `temp_` ID to `updateTask` or `deleteTask` REST endpoints.
- **Solution / Workaround**: Both `@critical-path/svelte` (`TaskState`) and `@critical-path/react` (`useTasks`) maintain internal `pendingCreations` promise tracking and a `tempToRealIdMap`. Updates to a temporary task immediately mutate local optimistic state, but await the in-flight creation promise before dispatching to the server, substituting the confirmed server-assigned ID. If the creation fails or the task is purely local, unresolvable temp IDs are never sent to the network. Use `isTempTaskId(id)` from `@critical-path/core` to detect temporary IDs.

### Timestamp Reset & Parity across In-Memory and SQLite Storage Adapters
- **Area / Package**: `@critical-path/core`, `InMemoryStore`, `SQLiteStore`, `CriticalPathEngine`
- **Symptom / Behavior**: Reopening a completed task clears `actualEndDate` and `completedAt`. In unit tests or client state, asserting `.toBeUndefined()` fails if the store assigns `null`.
- **Root Cause**: Relational backends like SQLite store missing fields as SQL `NULL`, whereas JavaScript in-memory objects omit properties or use `undefined`. If engine updates set `actualEndDate: null`, `InMemoryStore` stores `null` directly, causing `toBeUndefined()` checks to fail. Conversely, SQLite queries return `null` unless mapped.
- **Solution / Workaround**: In the engine, clearing completion timestamps uses `undefined`:
  ```ts
  actualEndDate: undefined,
  completedAt: undefined,
  ```
  In `SQLiteStore.updateTask`, fields are bound with `val || null` and mapped on read with `row.completedAt || undefined`, ensuring consistent `undefined` semantics across both in-memory and persistent SQLite adapters.

### Lexical Collation in Fractional Indexing (`generateKeyBetween`)
- **Area / Package**: `@critical-path/core`, `fractional-index.ts`
- **Symptom / Behavior**: Ordering items using standard fractional numbers (like floats or floats formatted as strings) produces precision loss after ~50 inserts or collates incorrectly under standard ASCII string comparison.
- **Root Cause**: JavaScript floats suffer IEEE 754 precision exhaustion. Furthermore, naive decimal string midpointing produces trailing zeros or length mismatches that fail standard string sorting (`'a0' < 'a'`).
- **Solution / Workaround**: Use `generateKeyBetween(a, b)` from `@critical-path/core`. It utilizes Base-62 digits (`0-9A-Za-z`) with variable-length integer prefix encoding, guaranteeing strictly monotonic lexicographical ordering without rounding errors or array shifts.

### `eval("require(...)")` Works Under Vitest but Fails in Plain Node ESM
- **Area / Package**: `@critical-path/core`, `SQLiteStore`, `@critical-path/mcp` CLI (`--db`)
- **Symptom / Behavior**: `new SQLiteStore({ filename })` throws `Failed to load node:sqlite module: require is not defined` in a real Node process, while every unit test passes.
- **Root Cause**: The packages are `"type": "module"`, so `require` does not exist at runtime. Vitest transforms modules and injects a `require` into scope, hiding the failure in tests.
- **Solution / Workaround**: Load Node built-ins with `process.getBuiltinModule('node:sqlite')` (Node 22.3+). It is synchronous, needs no `require`, and keeps `node:*` imports out of browser bundles of core. `sqlite.test.ts` includes a smoke test that runs the built `dist/` in a child Node process, so this class of bug is caught outside vitest. Run `pnpm run build` before tests to exercise it.

### Next.js Route Exports Must Be Functions
- **Area / Package**: `@critical-path/server`, `createNextHandler`, Next.js App Router
- **Symptom / Behavior**: `export { handler as GET, ... }` fails at request time when `handler` is an object rather than a function.
- **Root Cause**: `createNextHandler` previously returned a plain `{ GET, POST, ... }` object, while the docs and scaffolder exported the whole object as each method.
- **Solution / Workaround**: `createNextHandler` now returns a callable handler that also has `GET`, `POST`, `PUT`, `PATCH`, `DELETE` and `OPTIONS` properties, so both `export { handler as GET }` and `export const { GET, POST } = createNextHandler(...)` work. The example app tests now invoke the exported handlers instead of only checking they are defined.

### MCP Tool `zodSchema` and `inputSchema` Must Stay in Sync
- **Area / Package**: `@critical-path/mcp`, `tools/definitions.ts`
- **Symptom / Behavior**: A tool argument advertised to the model is silently dropped before the tool runs.
- **Root Cause**: Tool arguments are parsed with `zodSchema` (via `parseToolArgs`), which strips undeclared keys. `inputSchema` is a hand-written JSON Schema copy shown to clients. If a field is added to one and not the other, it is either rejected or stripped.
- **Solution / Workaround**: Update both schemas together. `src/tools/definitions.test.ts` asserts that their property names and required fields match for every tool.

### Fractional Index Keys Must Treat Missing Digits as `'0'`
- **Area / Package**: `@critical-path/core`, `fractional-index.ts`
- **Symptom / Behavior**: Repeatedly inserting directly after the same item (e.g. dragging cards to "second place") produced, after about six inserts, a key that sorted after its upper bound, duplicating earlier keys and scrambling order.
- **Root Cause**: The midpoint helper fell back to appending `'V'` when the lower suffix was shorter than the upper one and their next digits were adjacent (e.g. between `""` and `"1"`).
- **Solution / Workaround**: The midpoint compares digits with missing lower digits treated as `'0'` (the standard fractional-indexing approach), so `between("a0", "a01")` yields `"a00V"`. `generateKeyBetween(a, b)` now throws a `RangeError` when `a >= b` instead of returning an out-of-range key.

### `engine.withActor` Views Are Per-Request Prototypes
- **Area / Package**: `@critical-path/core`, `@critical-path/server`
- **Symptom / Behavior**: Code that spreads or clones an engine (`{ ...engine }`) loses its methods, and setting an actor on the shared engine would leak one request's identity into concurrent requests.
- **Root Cause**: `withActor(actor)` returns `Object.create(engine)` with a frozen `actor` property. Methods and state (store, plugins, events) are inherited from the base engine, so the view is cheap and isolated, but it is not a standalone copy.
- **Solution / Workaround**: Create a view per request (`engine.withActor(...)`), pass the view around instead of copying it, and never assign `actor` on a shared engine. Inside the engine, use `this` (not a captured base-engine reference) so internal calls such as `deleteProject → deleteTask` keep the actor. Explicit `updateTask(id, updates, { actorId })` options still override the view's actor for trusted automation.

### SvelteKit `getContext` Receives the Event, Other Adapters the Request
- **Area / Package**: `@critical-path/server`, `createSvelteKitHandler`
- **Symptom / Behavior**: `event.locals` is undefined inside `getContext`, or a `Request` has no `locals`.
- **Root Cause**: SvelteKit puts the session on `event.locals` (populated in `hooks.server.ts`), which a bare `Request` does not carry. The SvelteKit adapter therefore calls `getContext(event)`, while `createNextHandler`, `createUniversalHandler` and `CriticalPathRouter` call `getContext(request)`.
- **Solution / Workaround**: Use `event.locals` in SvelteKit and headers/cookies elsewhere. Custom adapters can pass a per-request resolver with `router.handleRequest(request, { getContext: () => ... })`.

### New Entity Fields Must Be Added to `@critical-path/core/schemas`
- **Area / Package**: `@critical-path/core` (`schemas/index.ts`), `@critical-path/server`
- **Symptom / Behavior**: A field added to a domain type (e.g. `Task`) is rejected by the REST API with `Unrecognized key`, or `tsc --build` fails in `schemas.test.ts` with `missingFromSchema: "<field>"`.
- **Root Cause**: The router parses bodies with strict zod schemas, so a field missing from the schema is rejected with `400 Unrecognized key`. `schemas.test.ts` compares schema keys to the domain types at compile time to catch this.
- **Solution / Workaround**: Add the field to the matching create/update schema in `packages/core/src/schemas/index.ts`. If the field is server-assigned or an identity field, add it to the `Omit<>` in the test instead. Keep schemas on the `@critical-path/core/schemas` subpath and never export them from the core root, or zod will be bundled into browser apps.

### Documenting New Routes in the OpenAPI Route Table
- **Area / Package**: `@critical-path/server` (`openapi.ts`)
- **Symptom / Behavior**: `openapi.test.ts` fails with `Route not found` or a missing response property.
- **Root Cause**: `CriticalPathRouter` is an if-chain, so the OpenAPI document is built from a hand-maintained `ROUTES` table. The test calls every documented route against seeded data to keep the table honest.
- **Solution / Workaround**: When adding or changing a route, update its `ROUTES` entry (path, method, body schema, `responseKey`). Undocumented new routes are not detected automatically, so add them in the same change.

### Unauthenticated API Writes Are Attributed to `anonymous`
- **Area / Package**: `@critical-path/server`, `@critical-path/client` CLI, `@critical-path/mcp`
- **Symptom / Behavior**: Comments, activity entries and reactions created over HTTP show `anonymous` as the author, or requests that include `authorId` / `actorId` / `userId` / `uploaderId` fail with `400 Unrecognized key`.
- **Root Cause**: Request bodies never carry identity. The router runs every request through `engine.withActor(...)` as the user resolved by `getContext`, or as `ANONYMOUS_ACTOR` when there is none.
- **Solution / Workaround**: Configure `getContext` on the router to map your session or API token to a user. Agents using the `critical-path` CLI or `@critical-path/mcp --api` authenticate with a token (`CRITICAL_PATH_KEY` / `CRITICAL_PATH_API_TOKEN`) that `getContext` maps to the agent's identity; the old `--author` / `CRITICAL_PATH_AUTHOR_ID` options no longer exist. A local MCP server using an `engine` attributes writes to its `actor` option (default `mcp-agent`).

### Authorization Only Applies to `withActor` Views, and `engine.store` Bypasses It
- **Area / Package**: `@critical-path/core` (`authorize`, `createRolePolicy`), `@critical-path/server`, `@critical-path/mcp`
- **Symptom / Behavior**: A policy appears to have no effect, or an MCP server/agent is denied everything after a policy is enabled.
- **Root Cause**: Checks run only on views from `engine.withActor(actor)`. The base engine is trusted, and `engine.store` never checks anything. Engine-backed MCP servers act as their `actor` option (default `mcp-agent`), which has no project memberships.
- **Solution / Workaround**: Call the engine through a view for anything user-driven (the router and MCP server already do). Read data via engine methods (`getActivities`, `getTimeEntries`) rather than `engine.store`. Give MCP servers an explicit `actor` with memberships or `roles: ['admin']` (and a `tenantId` when multi-tenant). Inside the engine, cascades that are already authorized use the private `elevated()` view so they are not re-checked per child record.

### Tenant Ids Are `undefined`, Never `null`
- **Area / Package**: `@critical-path/core` (`SQLiteStore`, tenancy checks)
- **Symptom / Behavior**: Single-tenant projects stop finding their default workflow, or tenant checks fail for records without a tenant.
- **Root Cause**: Tenancy compares `tenantId` values with `===`. SQLite returns `NULL` columns as `null`, while in-memory and Firestore records omit the field (`undefined`).
- **Solution / Workaround**: `SQLiteStore` maps `tenantId` with `row.tenantId ?? undefined`. Custom adapters must do the same for any tenant-scoped entity (projects, workflows, teams).

### `Project.members` Entries Are `{ userId, role }` or `{ teamId, role }`
- **Area / Package**: `@critical-path/core`, storage adapters, request schemas
- **Symptom / Behavior**: Existing data or clients that stored `members` as a list of user ids fail validation, or members get no permissions.
- **Root Cause**: Role-based authorization needs a role per member, so `members` changed from `string[]` to `ProjectMember[]`.
- **Solution / Workaround**: Migrate stored projects to `members: ids.map((userId) => ({ userId, role: 'contributor' }))` (or the role you intend) and send the new shape from clients. Team entries give every user in `team.memberIds` the role; memberships are cached per engine and refreshed on `team.*` events, so update teams through the engine rather than `engine.store`.

### Webhook Deliveries Are In-Process and Not Durable by Default
- **Area / Package**: `@critical-path/core` (`WebhookDispatcher`, `InProcessWebhookQueue`)
- **Symptom / Behavior**: Webhooks that were waiting for a retry never arrive after a deploy or crash. Tests that assert on deliveries are flaky.
- **Root Cause**: The default queue schedules attempts with in-memory timers (unref'd so they never keep the process alive). Deliveries are also asynchronous, so they complete after the mutation returns.
- **Solution / Workaround**: In tests, `await engine.webhooks.idle()` before asserting. For durable delivery, pass `new OutboxWebhookQueue(store)` as `webhookDelivery.queue` and call `start()` (or `processDue()`). With `SQLiteStore` as both the engine store and the outbox, jobs are written inside the mutation's transaction, so they are in the store as soon as the call returns, and a failing outbox write makes the mutation throw; it is at-least-once, so deduplicate on `X-CriticalPath-Delivery`. Alternatively, pass a queue backed by your job system that calls `engine.webhooks.deliver(job)`. Note that `engine.events.clear()` also removes the webhook subscription.

### Webhooks Mirror Domain Events, So One Change Can Send Several Deliveries
- **Area / Package**: `@critical-path/core` webhooks
- **Symptom / Behavior**: A status change triggers both `task.status_changed` and `task.updated` deliveries for webhooks subscribed to both (or `'*'`), and project deletion sends `task.deleted` for each task before `project.deleted`.
- **Root Cause**: Webhooks are driven by the domain event bus, so every published event is delivered.
- **Solution / Workaround**: Subscribe only to the events you need, and deduplicate on `X-CriticalPath-Delivery`, which is stable across retries.

### Webhook Deliveries Resolve DNS and Refuse Private Targets
- **Area / Package**: `@critical-path/core` (`assertWebhookUrl`, `assertPublicWebhookHost`)
- **Symptom / Behavior**: `http://localhost:3000/hook` is rejected in development. A webhook on a public name that resolves to a private IP fails every attempt with "resolves to private address". Tests that create webhooks hang or retry because they perform real DNS lookups.
- **Root Cause**: Registration rejects private literals and local names. Each delivery attempt resolves the host (via `node:dns` when available) and fails if any address is private. The check and the connection resolve separately, so DNS rebinding with a tiny TTL is not fully prevented. Edge runtimes without `node:dns` only get the literal check.
- **Solution / Workaround**: Set `webhookDelivery.allowPrivateUrls: true` for local development. In tests, pass `resolveHost: async () => ['93.184.215.14']` together with a mock `fetch`. In production, also restrict egress at the network level.

### Plugin Hooks Are Validated, Isolated, and Cannot Move Tasks
- **Area / Package**: `@critical-path/core` (`PluginRegistry`, `CriticalPathEngine`)
- **Symptom / Behavior**: A `beforeTaskUpdate` hook that sets `status` now fails with `WorkflowValidationError`, a hook that changes `projectId` is rejected (create) or ignored (update), or an `afterTask*` hook error no longer reaches the caller.
- **Root Cause**: Hooks used to run after validation, so their output bypassed workflow and custom-field rules; after-hook errors failed writes that had already been stored.
- **Solution / Workaround**: Have hooks produce valid transitions only. Handle integration failures inside after-hooks (they are logged with the plugin id). Use `engine.ready` before serving traffic, since plugin `init` runs asynchronously; `@critical-path/server` and the MCP server already await it.

### Custom Field Types Must Be Registered Before Projects Use Them
- **Area / Package**: `@critical-path/core` (`customFieldTypes`, `validateCustomFieldDefinitions`)
- **Symptom / Behavior**: Creating or updating a project fails with `has unknown type "<type>"`.
- **Root Cause**: Project `customFieldDefinitions` may only use built-in types or types registered by a plugin, so fields that could never validate are caught at configuration time.
- **Solution / Workaround**: Register the plugin providing the type in `plugins` on every engine instance (including MCP servers and workers) that reads or writes those projects.

### Deletes Cascade, Atomically Only on Stores with `transaction`
- **Area / Package**: `@critical-path/core` (`deleteTask`, `deleteProject`, `deleteContainer`, `deleteIteration`, `deleteDeliverable`, `StorageAdapter.transaction`)
- **Symptom / Behavior**: Deleting a task removes its subtasks, comments, attachments (and files), dependencies and time entries; deleting a project removes all its planning records. On `InMemoryStore`, `FirebaseStore` and adapters without `transaction`, a crash or a throwing `beforeTaskDelete` hook mid-cascade leaves some records deleted and others not. On `SQLiteStore`, the whole cascade rolls back.
- **Root Cause**: Cascades run as a series of individual deletes (child records first, the parent last). The engine wraps them in `store.transaction` only when the adapter provides it, deferring events, after-hooks and file deletions until commit.
- **Solution / Workaround**: Implement `transaction` in custom adapters (use a dedicated connection, so concurrent requests stay out of it). Without it, re-run the delete to finish an interrupted cascade; it is idempotent, skipping missing records. Use `deleteTask(id, { subtasks: 'detach' })` to keep subtasks. Activity log entries are intentionally kept.

### SQLiteStore Is a Proxy That Serializes Around Transactions
- **Area / Package**: `@critical-path/core` (`SQLiteStore`)
- **Symptom / Behavior**: `new SQLiteStore()` returns a Proxy. While a cascade transaction is open, unrelated store calls wait for it to finish.
- **Root Cause**: Every request shares one synchronous `DatabaseSync` connection, so a write from another request could otherwise land inside an open transaction and be rolled back with it. Calls made inside the transaction's async context (found via `AsyncLocalStorage`) join it, so plugin hooks that read through the engine do not deadlock.
- **Solution / Workaround**: Nothing to do in normal use. Code that starts work inside a `beforeTaskDelete` hook and waits for it from a different async context (for example, a queue that calls back into the engine) will wait for the transaction; avoid blocking on such work inside hooks.

### Storage Adapters Must Return Unset Optional Fields as Absent, and Must Be Able to Clear Them
- **Area / Package**: `@critical-path/core` (`SQLiteStore`, `FirebaseStore`, custom adapters)
- **Symptom / Behavior**: After clearing a field (e.g. `parentId`, `iterationId`, `completedAt` set to `undefined`), SQLite returned `null` while other adapters returned nothing, and Firestore kept the old value.
- **Root Cause**: SQLite yields `NULL` columns as `null`. Firestore `set(..., { merge: true })` ignores fields that were stripped because they were `undefined`.
- **Solution / Workaround**: `SQLiteStore` drops `null` values in every row mapper (`dropNulls`). `FirebaseStore` update methods write the complete merged record without `merge`, so cleared fields are removed. Custom adapters should behave the same way. Run `runStorageAdapterConformance` from `@critical-path/core/testing` against them. `SQLiteStore` keeps fields without a dedicated column in a JSON `extra` column, so new entity fields round-trip without a schema change.

### List Endpoints Are Paginated; Order Ties Break by Id
- **Area / Package**: `@critical-path/server` (`GET /tasks`, `GET /activities`), `@critical-path/core` (`queryTasks`, `queryActivities`), `@critical-path/mcp` (`list_tasks`)
- **Symptom / Behavior**: `GET /tasks` returns at most 100 tasks, and tasks created within the same millisecond come back in a different order than they were created.
- **Root Cause**: Lists use keyset pagination ordered by `createdAt` then `id`. Ids are random, so they only break ties, not creation order within a millisecond.
- **Solution / Workaround**: Follow `nextCursor` (the client's `getTasks` / `getActivities` already do), or raise `limit` up to 500. Don't rely on sub-millisecond creation order; sort by your own field (e.g. a fractional `orderIndex`) for user-defined ordering. `FirebaseStore` only pushes the project filter down to Firestore and filters the rest in memory, so very large projects should prefer SQLite or a custom adapter until Firestore composite-index queries are added.

### Client Cancellation Uses `AbortSignal.any` and `AbortSignal.timeout`
- **Area / Package**: `@critical-path/client`
- **Symptom / Behavior**: `AbortSignal.any is not a function` in older runtimes when combining `with({ signal })` and `timeoutMs`.
- **Root Cause**: The client combines caller signals with timeouts using `AbortSignal.any` (Node 20.3+, browsers from 2023) and `AbortSignal.timeout`.
- **Solution / Workaround**: Use a supported runtime (the repo targets Node 24), or polyfill `AbortSignal.any`. Retries apply only to GET requests and stop as soon as the signal aborts.

### `S3StorageAdapter` Needs Your AWS SDK Client, Commands and Presigner
- **Area / Package**: `@critical-path/core` (`S3StorageAdapter`)
- **Symptom / Behavior**: `cannot upload: configure "client" and "commands"` or `cannot presign uploads`.
- **Root Cause**: Core has no AWS dependency, so it cannot construct S3 commands or SigV4 signatures itself. The old adapter silently "succeeded" without a client and returned unsigned URLs as "presigned".
- **Solution / Workaround**: Pass `client` (`new S3Client(...)`), `commands: { PutObjectCommand, DeleteObjectCommand, GetObjectCommand }` from `@aws-sdk/client-s3`, and `presign: (command, { expiresIn }) => getSignedUrl(client, command, { expiresIn })` from `@aws-sdk/s3-request-presigner`. Set `signedDownloads: true` for private buckets.

### Presigned Uploads Take a Filename; Registered Storage Keys Must Be in the Project Prefix
- **Area / Package**: `@critical-path/core`, `@critical-path/server` (`POST /attachments/presign`, `POST /attachments`)
- **Symptom / Behavior**: Requests sending `storageKey` to `/attachments/presign` fail with `Unrecognized key`, or registering an attachment fails with `storageKey must be under "projects/<projectId>/"`.
- **Root Cause**: Deleting an attachment deletes its file, so a caller who could choose any key could overwrite or delete other projects' files.
- **Solution / Workaround**: Send `{ projectId, filename, contentType }` to `/attachments/presign`, upload to the returned URL with the returned headers, then `POST /attachments` with the returned `storageKey` and the same `projectId`. Uploads through `/attachments/upload` are always stored under `projects/<projectId>/`.

### Users Come from Your App, Not the Store
- **Area / Package**: `@critical-path/core` (`users` config, `getUsers`, workload)
- **Symptom / Behavior**: Workload charts show raw user ids and a 40h default capacity.
- **Root Cause**: Critical Path has no user table. Names, `weeklyCapacityHours` and per-user `schedule` come from the `users` engine option (plus `initialData.users`). Before this option existed, `initialData.users` was ignored.
- **Solution / Workaround**: Pass `users: User[]` or `users: (actor) => Promise<User[]>` to load them from your auth system, per tenant if needed. Critical-path (CPM) uses these schedules only with `calendars: 'assignee'` (per call or `criticalPathCalendars` on the engine); the default is one project-wide calendar.

### Stores Return Copies; In-Memory Copies Use `structuredClone`
- **Area / Package**: `@critical-path/core` (`InMemoryStore`, `InMemoryFirestoreMock`, custom adapters)
- **Symptom / Behavior**: Code that relied on mutating a record returned by `InMemoryStore` (e.g. pushing to `task.tags` without calling `update*`) no longer changes stored state. Storing values `structuredClone` cannot copy (functions, class instances with private fields) throws `DataCloneError`.
- **Root Cause**: `InMemoryStore` (and the Firestore test mock) deep-copy every argument and result, so they behave like real databases. Earlier versions returned live references.
- **Solution / Workaround**: Call `update*` to change records. Keep entity fields plain JSON-compatible data. Custom adapters should also return copies; the conformance suite checks this.

### Demo Apps Are the Scaffolder Templates
- **Area / Package**: `examples/*`, `create-critical-path`
- **Symptom / Behavior**: A change to an example app appears in newly scaffolded projects; files like `*.test.ts`, `vitest.config.ts` and build output do not.
- **Root Cause**: `create-critical-path`'s build copies `examples/nextjs-demo` and `examples/sveltekit-demo` into `dist/templates` (excluding tests, test config, `node_modules` and build output) and records current package versions. At scaffold time, `workspace:*` ranges become `^<latest published version>` (bundled versions when offline). `.gitignore` is stored as `_gitignore` because npm strips `.gitignore` from published packages.
- **Solution / Workaround**: Keep the examples free of monorepo-only configuration (relative imports and plain `next.config.mjs`), so they build both in the workspace and as standalone projects. CI builds both examples on every PR.

### SvelteKit 3: Config Lives in the Vite Plugin, `$lib` Is Gone, and the CLI Crashes on Node 25
- **Area / Package**: `examples/sveltekit-demo`
- **Symptom / Behavior**: `svelte.config.js is no longer used`, `$lib has been removed`, `tsconfig.json should extend $app/tsconfig`, or `ERR_INVALID_ARG_VALUE ... Received 'grey'` after a successful build.
- **Root Cause**: SvelteKit 3 takes options via `sveltekit({ adapter, ... })` in `vite.config.ts`, replaced `$lib` with `#lib`, and ships its tsconfig as `$app/tsconfig`. Its CLI prints with `util.styleText('grey')`, which Node 25 rejects; Node 24 (used by CI) is fine. Vitest 3 cannot load the SvelteKit 3 plugin (it needs Vite 8), so the demo has a plugin-free `vitest.config.ts` for its API tests.
- **Solution / Workaround**: Use Node 24 locally (`nvm use 24`), or preload a shim that maps `'grey'` to `'gray'` in `util.styleText` (`NODE_OPTIONS="--import ./grey-shim.mjs"`). The shim must call `syncBuiltinESMExports()` from `node:module` after patching, because SvelteKit uses a named `import { styleText } from 'node:util'`, which otherwise keeps the unpatched function.

### Published Packages Contain Only `dist` (Without Tests)
- **Area / Package**: all `packages/*`
- **Symptom / Behavior**: A new file needed at runtime is missing from the published package, or source maps point at `src/` files that are not published.
- **Root Cause**: Each package sets `"files": ["dist", "!dist/**/*.test.*"]`, so only build output (minus compiled tests) is published. Anything outside `dist/` must be listed explicitly.
- **Solution / Workaround**: Emit runtime assets into `dist/` (as `create-critical-path` does with its templates) or add them to `files`. Check with `npm pack --dry-run` in the package directory.


### The Firestore Mock Is Not Firestore
- **Area / Package**: `@critical-path/core` (`InMemoryFirestoreMock`, `FirebaseStore`)
- **Symptom / Behavior**: A `FirebaseStore` change passes `pnpm run test` but fails against real Firestore, for example because the mock ignores query operators it does not implement or accepts `undefined` values.
- **Root Cause**: The mock implements only the subset of the Firestore API that `FirebaseStore` uses, with simplified semantics.
- **Solution / Workaround**: Run `pnpm --filter @critical-path/core test:firestore` (Java plus `npm i -g firebase-tools`). It starts the emulator and runs the conformance suite against it. CI runs it in the `firestore-emulator` job. The test is skipped unless `FIRESTORE_EMULATOR_HOST` is set. `firebase.json` also holds the docs site's App Hosting config, so edit it rather than replacing it.

### Release Run Fails with `E409 Cannot publish over previously staged` but the Package Is Published
- **Area / Package**: Release workflow (`changeset publish` with Trusted Publishing)
- **Symptom / Behavior**: "Release & Publish Packages" fails with `409 Conflict ... Cannot publish over previously staged` for one package, yet `npm view <pkg> version` shows the new version as `latest`, with provenance and its git tag.
- **Root Cause**: npm stages and then finalizes publishes. The registry can answer 409 while a publish is still finalizing (seen on 2026-10-07 for `@critical-path/mcp@0.11.10`, which appeared about 30 seconds later).
- **Solution / Workaround**: Before re-running, check `npm view @critical-path/<pkg>@<version> dist-tags dist.attestations` and `git ls-remote --tags origin`. If the version and tag exist, nothing is missing. Otherwise re-run the workflow; `changeset publish` skips versions that are already published.

### Assignee-Calendar CPM Works in Dates
- **Area / Package**: `@critical-path/core` (`calculateCPM`, `calculateCriticalPath`, `calendars: 'assignee'`)
- **Symptom / Behavior**: In assignee mode, a project without `startDate` gets dates from today, and results change from day to day. Slack differs between tasks with the same span.
- **Root Cause**: Working-hour offsets are only comparable on one calendar, so assignee mode schedules on real dates and needs an anchor. Without a project start it uses today at UTC midnight. Slack is counted in each task's own calendar. Each calendar is evaluated in its own `timezone`.
- **Solution / Workaround**: Set `project.startDate` (or pass `projectStartDate`) for stable results. Numeric offsets (`earlyStart` and the others) are project-calendar hours from the start; use the `*Date` fields for per-task timing.

### Schedule Time Zones Change Results, and Schedules Are Cached by Identity
- **Area / Package**: `@critical-path/core` (`calendar.ts`, `WorkSchedule.timezone`)
- **Symptom / Behavior**: After upgrading, schedules with `timezone: 'America/New_York'` (previously informational) produce dates shifted by the zone's offset. Date-times without an offset (`'2026-10-05T09:00'`) no longer depend on the server's local zone. Mutating a schedule object after it has been used, such as pushing a holiday onto `DEFAULT_WORK_SCHEDULE.holidays`, has no effect on later calculations.
- **Root Cause**: Hours, weekdays and holidays are wall-clock rules in the schedule's zone. Offset-less inputs are read in that zone (UTC by default) instead of being passed to `new Date()`. Per-day working windows are cached in a `WeakMap` keyed by the schedule object, and zone offsets are cached per 15-minute slot, which keeps zoned CPM about as fast as UTC.
- **Solution / Workaround**: Remove `timezone`, or set it to `'UTC'`, to keep the old results. Treat schedules as immutable: build a new object (`{ ...schedule, holidays: [...] }`) instead of mutating one. Engine and store reads already return fresh objects.

### Levelled Critical Paths Can Include Tasks with No Dependencies
- **Area / Package**: `@critical-path/core` (`calculateCPM` with `levelResources`)
- **Symptom / Behavior**: With `levelResources: true`, a standalone task with no dependents shows `isCritical: true` and zero slack. The end date moves later than without levelling. Changing `levelingPriority` changes the end date.
- **Root Cause**: Tasks of one assignee that cannot run side by side (allocations summing above 1) are linked in scheduled order, so delaying one pushes back that person's next task, which may be on the dependency critical path. With several fractional tasks, only pairs are checked, so slack can be slightly generous when three or more tasks together would exceed 100%. Levelling uses a priority heuristic (serial scheduling), not an exact optimizer, so the order chosen affects the result. Only tasks in the analysed project are considered.
- **Solution / Workaround**: Read `waitingOn` and `levelingDelayHours` to see why a task moved, and compare `projectEndDate` with `unleveledProjectEndDate` for the cost of the people constraint. Try another `levelingPriority` if the default order is not what you want. Team-only tasks are constrained by their team's pool (`headcount`, default member count); a team with no members and no `headcount` leaves them unconstrained. Levelling needs `calendars: 'assignee'`; requesting it in project mode is a validation error.

### `allocation` Stretches Durations, Even Without Levelling
- **Area / Package**: `@critical-path/core` (`Task.allocation`, `getTaskElapsedHours`, critical path analysis)
- **Symptom / Behavior**: Setting `allocation: 0.5` on a 16h task doubles its span to 32 working hours in every critical path result, in project mode as well. `durationHours` in the analysis no longer equals `estimatedHours`. Workload charts and the ladder still use the plain estimate.
- **Root Cause**: Estimates are treated as effort, and elapsed time is effort ÷ allocation. Workload and ladder roll-ups measure effort, so they deliberately ignore allocation.
- **Solution / Workaround**: Use `allocation` only for tasks that genuinely share the assignee's time. For a task that is simply long, raise `estimatedHours` instead. Each person's capacity is fixed at 100%; model part-time people with their schedule.

### New Task Fields Silently Dropped by `engine.createTask`
- **Area / Package**: `@critical-path/core`, `CriticalPathEngine.createTask`
- **Symptom / Behavior**: A field accepted by `CreateTaskSchema` (e.g. `todos`, previously `allocation`) validates fine but is missing from the created task.
- **Root Cause**: `createTask` built the stored task from a hand-written list of fields, so any schema field not added to that list was discarded.
- **Solution / Workaround**: `createTask` now copies every key of `CreateTaskSchema.shape` (hook output over caller input) and only overrides computed/defaulted fields. When adding a task field, add it to `taskFields` in `packages/core/src/schemas/index.ts` and give it a sample value in `packages/core/src/engine/create-task.test.ts` (the test won't compile without one). `SQLiteStore` keeps non-column fields in its extra JSON and `FirebaseStore` writes the whole document, but run the round-trip test to confirm a new field survives.

### Team Pools Count Members' Own Work, Once per Team
- **Area / Package**: `@critical-path/core` (levelling, `Team.headcount`, `overallocations`)
- **Symptom / Behavior**: Team-only tasks wait even though the team has free members in another project. A person in two teams makes both look busier. An over-allocation entry names a `teamId` rather than an `assigneeId`.
- **Root Cause**: A team is a pool of `headcount` people (default: `memberIds.length`). Team-only tasks and every task assigned to a member use it, and only tasks in the analysed project are seen. A member's own task is counted against each team they belong to. Pools use the team's calendar.
- **Solution / Workaround**: Set `headcount` to the number of people actually available for the team's work in this project, or remove members who are not. `Overallocation.assigneeId` is optional now; check `teamId` as well.

### Finished Tasks Take No Time in Critical Path Analysis
- **Area / Package**: `@critical-path/core` (`calculateCPM`, `calculatePortfolioCPM`, `getTaskScheduledHours`)
- **Symptom / Behavior**: `totalDurationHours` dropped after upgrading, and a task after a `done` predecessor now starts at the project start. Ladder `criticalPathDurationHours` changed the same way.
- **Root Cause**: Completed and canceled tasks (by `semanticStatus`, else the `done`/`canceled` status keys) are scheduled with zero duration and book no capacity. Before, they were scheduled as if still to do, which also blocked people when levelling across projects.
- **Solution / Workaround**: This is intended: dates reflect remaining work. For a retrospective view of the full plan, compute it from `estimatedHours` directly. A custom status with `semanticStatus: 'in_progress'` still counts, whatever its key.

### Portfolio Analysis Only Sees Projects the Caller Can Read
- **Area / Package**: `@critical-path/core` (`calculatePortfolioCriticalPath`), `GET /portfolio/critical-path`
- **Symptom / Behavior**: A levelled portfolio shows someone free even though they are busy on another project. Requesting that project by id fails with `403`/`404`. Large workspaces fail with "above the limit".
- **Root Cause**: Without `projectIds`, unreadable projects are left out entirely, so their work is not counted and nothing about them leaks. Results can therefore be optimistic for people who work on projects you cannot see. Runs are capped at `portfolioTaskLimit` (default 5000 tasks).
- **Solution / Workaround**: Pass `includeHiddenWork: true` as an actor with `workspace.manage`: unreadable projects then count toward capacity and appear only as `'hidden'`. Alternatively, run as an actor who can read every relevant project (for example, a service account with viewer access), or accept the optimistic result. Pass `projectIds` to stay under the limit, or raise `portfolioTaskLimit` if the server can afford it.

### `effort: 'remaining'` Trusts Logged Hours
- **Area / Package**: `@critical-path/core` (`getTaskScheduledHours`, `criticalPathEffort`)
- **Symptom / Behavior**: With `effort: 'remaining'`, an in-progress task with lots of logged time finishes immediately, pulling dates in, while one with nothing logged keeps its full estimate.
- **Root Cause**: Remaining effort is `max(0, estimate - loggedHours)` for in-progress tasks only; logged time that was not really progress still counts.
- **Solution / Workaround**: Use it where time tracking is reliable. Keep `'estimate'` (the default) otherwise, or re-estimate tasks that run over.

### The Router Only Dispatches Exact Routes and JSON Bodies
- **Area / Package**: `@critical-path/server` (`CriticalPathRouter`)
- **Symptom / Behavior**: A request that used to work now gets `404`, `405` or `415`. Typical causes: a path with an extra segment, a method the route doesn't support, or a POST/PATCH sent without `Content-Type: application/json` (for example `fetch(url, { method: 'POST', body: JSON.stringify(x) })`, which sends `text/plain`).
- **Root Cause**: Built-in routes used to match on leading segments, so `DELETE /tasks/:id/anything` fell through to `DELETE /tasks/:id` and deleted the task. Bodies were parsed as JSON whatever their type, which allowed cross-site form posts. Now only paths in `ROUTES` (openapi.ts) or `ROUTE_ALIASES` reach handlers, and non-empty bodies must be JSON.
- **Solution / Workaround**: Send `Content-Type: application/json` (the client SDK always does). When adding a built-in route, add it to `ROUTES`, otherwise the router returns `404` for it. Plugin routes are matched first and are unaffected.

### Member Changes That Touch Admins Need `project.manage_admins`
- **Area / Package**: `@critical-path/core` (`updateProject`, `createRolePolicy`, custom policies)
- **Symptom / Behavior**: A project manager gets `403` when saving members, or a custom policy that used to allow member edits now rejects some of them.
- **Root Cause**: `project.manage_members` alone let managers grant any role, including `admin` to themselves, and then delete the project. Adding, removing or changing an `admin` entry now also requires `project.manage_admins` (granted to the `admin` role and superusers).
- **Solution / Workaround**: Have an admin make admin changes, and keep the existing admin entries unchanged when a manager edits other members. Custom policies must grant `project.manage_admins` where admin changes should be allowed.

### Task Parents Are Validated
- **Area / Package**: `@critical-path/core` (`createTask`, `updateTask`)
- **Symptom / Behavior**: Setting `parentId` fails with "was not found in this project", "cannot be its own parent", or "cannot be its parent".
- **Root Cause**: Parents must exist in the same project, and a task cannot become a subtask of itself or of its own descendant. Before this check, a cycle made `deleteTask` recurse until the process ran out of memory. Deletes now also skip tasks already being deleted in the same cascade, so cycles stored earlier can still be removed.
- **Solution / Workaround**: Detach or move the descendant first. Data with existing cycles can be cleaned up by deleting either task in the cycle.

### Use `customFields` for Your Own Data on Any Entity
- **Area / Package**: `@critical-path/core` schemas and storage adapters
- **Symptom / Behavior**: Adding your own key to a project, comment, time entry or other entity is rejected with `400 Unrecognized key`.
- **Root Cause**: Request bodies are strict, so unknown keys are never silently stored or dropped.
- **Solution / Workaround**: Put the data in `customFields`, a JSON object every entity accepts. An update replaces the whole object, so merge client-side to change one key. Only task custom fields are validated (against `customFieldDefinitions`). Custom storage adapters must round-trip `customFields` on every entity; `runStorageAdapterConformance` checks this.

### CI Requires Each PR to Add Its Own Changeset; Releases Push Before Publishing
- **Area / Package**: `.github/workflows/ci.yml`, `release-and-publish.yml`
- **Symptom / Behavior**: A PR fails "Check this PR adds a changeset" even though `.changeset/` has files. Or a release run fails at "Commit and push version bumps" and publishes nothing.
- **Root Cause**: The old check only counted files in `.changeset/`, and a stale changeset for the private docs package meant it could never fail. CI now diffs against the base branch and requires a changeset added by the PR (empty changesets are fine). Releases now push the version commit before `changeset publish`, so a failed push stops the run instead of leaving npm ahead of main. If publishing fails after the push, the next release run publishes the missing versions. Third-party actions are pinned to commit SHAs; Dependabot keeps them current.
- **Solution / Workaround**: Run `pnpm changeset` in every PR (choose no packages for CI/docs-only changes). If a release push is rejected (for example by branch protection), allow the release bot to push to `main` and re-run the workflow.

### CLI and MCP Leave a New Task's Status to the Workflow
- **Area / Package**: `@critical-path/client` (CLI `propose`, `subtask`, `createSubtask`), `@critical-path/mcp` (`create_task`)
- **Symptom / Behavior**: Tasks proposed by agents are no longer `draft`, and subtasks are no longer forced to `todo`. They start in the project workflow's default status.
- **Root Cause**: Forcing `draft` or `todo` created tasks in statuses many workflows don't have; a `draft` task had no allowed transitions and was stuck. Without a status, the engine applies the workflow's `defaultStatusKey`.
- **Solution / Workaround**: Pass `--status <key>` (CLI) or `status` (client, MCP) when a specific status is wanted. Agent proposals are still marked with `customFields.proposedByAgent`. CLI commands that set custom fields (`block`, `clarify`, `deliverable`) now merge into the task's existing `customFields` instead of replacing them.

### Engine Checks References and Owners Even Without a Policy
- **Area / Package**: `@critical-path/core` (`createTask`, `createContainer`, `createIteration`, `createDeliverable`, `addDependency`, `createProject`/`updateProject`, `update*`)
- **Symptom / Behavior**: Code that worked against a bare engine now fails with `NotFoundError` (unknown `projectId` or dependency task) or `ValidationError` (a `workflowId` from another tenant or one that does not exist). Updates that included `projectId`, `taskId` or `authorId` silently keep the original values.
- **Root Cause**: Without an `authorize` policy or tenant, access checks returned early and existence was never checked, which allowed orphaned records, duplicate dependency edges and cross-tenant workflows. Only the HTTP schemas stripped ownership fields, so plugin routes and direct callers could move records between projects.
- **Solution / Workaround**: Create the project first and use ids that exist. `createWorkflow` assigns a new id, so reference the returned workflow's `id`, not a constant's `id`. To move a record, create it in the new project. Adding an existing dependency again returns the existing one.

### MCP Output Schemas Are Only Checked After `listTools`, and Must Allow Extra Fields
- **Area / Package**: `@critical-path/mcp`, `@modelcontextprotocol/sdk`
- **Symptom / Behavior**: A test calling tools through the SDK `Client` passes even though a tool's result does not match its `outputSchema`; or, in a real client, a tool call fails with `Structured content does not match the tool's output schema`.
- **Root Cause**: The SDK `Client` caches output validators when it lists tools, so `callTool` without a prior `listTools()` validates nothing. Real clients always list first, and they reject any result with a field the schema forbids: a plain `z.object()` becomes `additionalProperties: false`.
- **Solution / Workaround**: Call `await client.listTools()` before `callTool` in tests (see `src/agent-discovery.test.ts`, which calls every tool). Build output schemas with the `obj()` helper in `src/tools/outputs.ts` (`z.object().passthrough()`), mark fields that can be missing or `null` with `opt()`, and return objects, never arrays or `null` (`runTool` turns `null` into a not-found error).

### Bundled Agent Skills Are Generated Into Source
- **Area / Package**: `@critical-path/mcp`, `skills/*/SKILL.md`
- **Symptom / Behavior**: After editing a `SKILL.md`, the `bundles every skills/<name>/SKILL.md unchanged` test fails, or `get_skill` still returns the old text.
- **Root Cause**: Skills are served from `src/skills/catalog.generated.ts` (so the browser build needs no file access), which `scripts/generate-skills.mjs` writes from the `SKILL.md` files.
- **Solution / Workaround**: Run `pnpm --filter @critical-path/mcp build` (or `generate:skills`) after editing a skill and commit the regenerated catalog. A skill's folder name must match its `name` frontmatter, and its description must be one line.


### Dependabot Minor Bumps of 0.x Docs Dependencies Break the Astro Build
- **Area / Package**: `apps/docs`, Dependabot, `@astrojs/starlight`
- **Symptom / Behavior**: `pnpm run build` fails in `apps/docs` with `The requested module 'astro/zod' does not provide an export named 'locales'` or missing exports in `@astrojs/mdx`.
- **Root Cause**: Dependabot groups "minor" updates, but for 0.x packages a minor bump is breaking (e.g. `@astrojs/starlight` 0.43 requires Astro ^7 and `@astrojs/starlight-tailwind` 5.x with Tailwind v4).
- **Solution / Workaround**: Starlight is on `^0.43.2` with Astro `^7.4.13` and `@astrojs/starlight-tailwind` `^5.0.0` (Tailwind v4 via `@tailwindcss/vite`), and `.github/dependabot.yml` ignores Starlight `>=0.44.0`. Upgrade Astro and Starlight together by hand, then update both `pnpm-lock.yaml` and `apps/docs/package-lock.json` (`cd apps/docs && npm install --package-lock-only`).

### Date Constraints Are Ignored in Project-Calendar Mode Without a Start Date
- **Area / Package**: `@critical-path/core` (`calculateCPM`, `Task.deadline`, `Task.earliestStart`)
- **Symptom / Behavior**: A task with a `deadline` that is clearly missed shows positive slack, no `deadlineDate`, and is absent from `missedDeadlineTaskIds`; an `earliestStart` has no effect; results have no dates.
- **Root Cause**: Without `project.startDate` (or `projectStartDate`) there is no date to place the schedule on, so project mode reports working-hour offsets only and skips deadlines and start constraints. Lag still applies (it is a duration). Assignee mode always works in dates (today when no start is set).
- **Solution / Workaround**: Set the project's `startDate`, pass `projectStartDate`, or use `calendars: 'assignee'`.

### `dueDate` and `deadline` Are Different
- **Area / Package**: `@critical-path/core` (`Task`, critical path analysis)
- **Symptom / Behavior**: A task past its `dueDate` still shows positive slack.
- **Root Cause**: `dueDate` is informational (it only orders levelling under `levelingPriority: 'dueDate'`). Only `deadline` constrains the backward pass. A date-only `deadline` means the end of that working day on the task's calendar, so `2026-10-05` is 17:00 on the default schedule, not midnight.
- **Solution / Workaround**: Set `deadline` for dates the schedule must hold. Milestones (`isMilestone: true`) are zero-duration, so their estimates are ignored everywhere (all roll-ups read estimates through `getTaskEstimateHours`).

### `task.unblocked` Does Not Change the Task, and Manual Blocks Stay
- **Area / Package**: `@critical-path/core` (auto-unblocking, `isBlocked`, `getTaskLifecycleState`)
- **Symptom / Behavior**: After upgrading to 0.53, a task with `isBlocked: true` stays blocked when its upstream work finishes, and `task.unblocked` fires for tasks that were never marked blocked.
- **Root Cause**: Blocking has two sources. Dependency blocking is derived from the graph (`blockingTaskIds` in the lifecycle state) and never stored. `isBlocked` / `blockedReason` are a manual block, for reasons the graph does not know, and only people or your code clear them. Before 0.53 auto-unblocking cleared manual blocks, which silently dropped reasons such as "waiting on client sign-off". `task.unblocked` now means "every upstream task is finished, this one is free to start".
- **Solution / Workaround**: Read `getTaskLifecycleState(id).isBlocked` (either source) or `.blockingTaskIds` (dependencies only) instead of `task.isBlocked`. Do not set `isBlocked` to mirror dependencies. If your app used to set `isBlocked` when adding a dependency, stop: the lifecycle state already reports it.

### Dependency Direction: Use `precedenceOf`
- **Area / Package**: `@critical-path/core` (`TaskDependency`, `domain/graph.ts`)
- **Symptom / Behavior**: Code that reads `dependency.taskId` / `dependsOnTaskId` directly treats `relates_to` links as blocking, or reads legacy `blocked_by` records backwards.
- **Root Cause**: Only `blocking` dependencies are scheduling edges. Records stored before 0.53 may still have `type: 'blocked_by'`, which is the same edge with the ids swapped. Before 0.53 the cycle check, the dependency graph and lifecycle state ignored the type while the critical path respected it, so they disagreed.
- **Solution / Workaround**: Use `precedenceOf(dependency)` (returns `{ before, after }` or `null` for informational links) wherever you need direction. To clean up legacy data, swap the ids of `blocked_by` records and set `type: 'blocking'`.

### Statuses Must Exist in the Project's Workflow
- **Area / Package**: `@critical-path/core` (`createTask`, `updateTask`, `resolveStatusDefinition`)
- **Symptom / Behavior**: After 0.54, creating or moving a task to a status such as `qa` or `blocked` fails with `400 Status "qa" is not in this project's workflow`. Data written straight to a store with an unknown key now counts as `not_started`, where an older release may have called it completed or in progress.
- **Root Cause**: Statuses were never checked, and unknown keys were classified by substring (`unfinished`, `not_done` and `final_draft` counted as completed). Now the key must be in the project's `statusDefinitions` (else its workflow's statuses), and unknown keys are not guessed.
- **Solution / Workaround**: Add the status to the workflow (or the project's `statusDefinitions`) with the right `category`, or use an existing key. For data written around the engine, move tasks to real statuses.

### Switching Workflows Needs a Status Mapping; Workflows in Use Cannot Be Deleted
- **Area / Package**: `@critical-path/core` (`updateProject`, `updateWorkflow`, `deleteWorkflow`)
- **Symptom / Behavior**: `PATCH /projects/:id` with a new `workflowId` returns `409`. `DELETE /workflows/:id` returns `409`. Removing a status from a workflow returns `409`.
- **Root Cause**: Tasks left in a status the project no longer has had no allowed transitions and were stuck. Deleting a workflow silently moved its projects to another one.
- **Solution / Workaround**: Pass `statusMapping` (old key -> new key) with the project update; the engine moves the tasks in the same operation. Move tasks out of a status before removing it, and switch projects to another workflow before deleting one. New projects are pinned to their starting workflow (`workflowId` is filled in), so marking another workflow `isDefault` later does not move them; projects created before 0.54 without a `workflowId`, or created while their tenant had no stored workflows (they use the built-in software workflow), still follow the tenant default and move when one is added. Set `workflowId` on those projects to pin them.

### Hours Are Effort from Time Entries; `actualDuration*` Is Elapsed Time
- **Area / Package**: `@critical-path/core` (`Task.loggedHours`, `actualHours`, `actualDurationSeconds`)
- **Symptom / Behavior**: `400 Unrecognized key "loggedHours"` when sending hours in a task body. `actualHours` no longer changes when a task leaves in-progress.
- **Root Cause**: `actualHours` had two writers: time entries (effort) and the in-progress timer (wall-clock), so marking a task done replaced logged effort with elapsed time. Derived fields were also writable over the API, so totals could disagree with time entries.
- **Solution / Workaround**: Log time with `engine.logTime`, `POST /time-entries` or MCP `log_time`. Read elapsed time from `actualDurationSeconds`. Server code that must correct a derived field can still call `engine.updateTask` directly.

### Parent Tasks Are Summaries of Their Subtasks
- **Area / Package**: `@critical-path/core` (critical path analysis, ladder, workload, deliverable summaries)
- **Symptom / Behavior**: After 0.55, a parent task's estimate no longer adds to totals, the parent appears in analysis results with `isSummary: true` and is missing from `criticalTaskIds`, and its dates span its subtasks.
- **Root Cause**: Parents were summed and scheduled like any other task, so an epic of 40h with two 20h subtasks counted 80h and ran alongside its subtasks in CPM.
- **Solution / Workaround**: Estimate subtasks, not their parents. Put dependencies and deadlines on whichever level reads best: on a parent they apply to every leaf under it. To find what drives a summary, look at its leaves (`isCritical`, `totalSlack`).

### Unestimated Tasks Take 1 Hour (and Are Listed)
- **Area / Package**: `@critical-path/core` (`getTaskDurationHours`, `CPMOptions.defaultEstimateHours`)
- **Symptom / Behavior**: A plan with many unestimated tasks finishes suspiciously soon; the ladder's estimated hours are lower than the CPM duration.
- **Root Cause**: CPM must give every task a duration, so an unfinished task with no estimate and no logged effort takes `defaultEstimateHours` (default 1). Roll-ups of estimated effort (ladder, deliverable summaries, EVM) count such tasks as 0, because nobody estimated them.
- **Solution / Workaround**: Read `unestimatedTaskIds` and estimate those tasks, or set `defaultEstimateHours` (`criticalPathDefaultEstimateHours` on the engine) to a realistic size for unestimated work.

### `null` Clears a Field in Update Bodies; Optimistic State Should Use `applyUpdate`
- **Area / Package**: `@critical-path/core/schemas`, `@critical-path/react`, `@critical-path/svelte`, custom UIs
- **Symptom / Behavior**: A UI that spreads an update payload into local state (`{ ...task, ...updates }`) shows `dueDate: null` until the server responds, or TypeScript complains that `null` is not assignable.
- **Root Cause**: JSON has no `undefined`, so update schemas accept `null` for optional fields and parse it to `undefined`, which the engine and stores treat as "remove". `UpdateTaskBody` and the other update body types therefore allow `null`.
- **Solution / Workaround**: Apply payloads with `applyUpdate(record, updates)` from `@critical-path/core`, which removes fields set to `null` (the built-in React and Svelte state already do). Required fields (titles, names, task `status` and `priority`) still reject `null`. `blockedReason` keeps `null` as its value.

### Custom Adapters Need `getTimeEntry` and `updateTimeEntry`
- **Area / Package**: `@critical-path/core` (`StorageAdapter`, `TimeEntryRepository`)
- **Symptom / Behavior**: After 0.56 a custom adapter fails to compile against `StorageAdapter`, or the conformance suite fails on time entries.
- **Root Cause**: Time entries can now be corrected and deleted through the engine (`updateTimeEntry`, `deleteTimeEntry`, which move the task's hour totals by the difference), which needs lookups by id.
- **Solution / Workaround**: Implement `getTimeEntry(id)` (return `null` when missing) and `updateTimeEntry(id, updates)` (merge, remove fields set to `undefined`, keep `id` and `taskId`, return `null` when missing). Implement `incrementTaskHours` atomically so concurrent logs and corrections are never lost.

### Successors Start the Next Working Morning in Project Mode Too
- **Area / Package**: `@critical-path/core` (`calculateCPM`, project-calendar mode)
- **Symptom / Behavior**: After 0.57, a task after one that finishes at 17:00 has `earlyStartDate` 09:00 the next working day instead of 17:00 the same day, and project-mode results include `overallocations` and `scheduleId`.
- **Root Cause**: Project mode used to be a separate offset-based implementation. Both modes now run the same date-based passes, so they cannot drift; working-hour offsets (`earlyStart`, `totalDurationHours`) are unchanged.
- **Solution / Workaround**: Read dates as "when work can begin". Compare offsets if you need to match older results.

### Deliverable Statuses Are a Configurable Set; `format` and `specs` Are Custom Fields
- **Area / Package**: `@critical-path/core` (`Deliverable`, `Project.deliverableStatusDefinitions`)
- **Symptom / Behavior**: After 0.58, `createDeliverable` / `updateDeliverable` with `client_review`, `approved` or `in_production` fails with `400 Deliverable status ... is not one of this project's`. `format` and `specs` are rejected in request bodies.
- **Root Cause**: Deliverables used to have a fixed creative-production status list with no categories, so other domains inherited film statuses and roll-ups could not tell when a deliverable was done. They now follow the task status model: a configurable set with semantic categories, defaulting to `planned`, `in_progress`, `in_review`, `delivered`, `canceled`.
- **Solution / Workaround**: For creative projects, set `deliverableStatusDefinitions: CREATIVE_DELIVERABLE_STATUSES` on the project (or your own set). Put formats and specs in `customFields`; `SQLiteStore` surfaces values from the old `format` / `specs` columns there automatically. `deliveredAt` is now set on the first completed status, so `approved` sets it in the creative preset.

### `assigneeId` Is the Primary Assignee
- **Area / Package**: `@critical-path/core` (`Task.assigneeId`, `Task.assignees`)
- **Symptom / Behavior**: A task with several `assignees` only books one person when levelling; setting `assigneeId` to someone not in `assignees` fails with `400`.
- **Root Cause**: Scheduling, levelling and workload use one person's calendar and capacity per task: `assigneeId`. `assignees` lists everyone involved (people, agents, teams) for display and filtering.
- **Solution / Workaround**: Set `assigneeId` to the person whose time the task takes, and include them in `assignees` when you use it. Split work that needs several people's time into a task per person.

### Custom Adapters Need a `BaselineRepository`
- **Area / Package**: `@critical-path/core` (`StorageAdapter`, baselines)
- **Symptom / Behavior**: After 0.59 a custom adapter no longer compiles against `StorageAdapter`; `createBaseline` fails.
- **Root Cause**: Baselines (saved analyses to measure slippage against) are stored entities: `getBaselines(projectId)` (oldest first), `getBaseline`, `createBaseline` (assign `id` and `createdAt`), `deleteBaseline`.
- **Solution / Workaround**: Implement the four methods. A baseline is written once and read whole, so storing it as one JSON document per row is enough (that is what `SQLiteStore` does). The engine deletes a project's baselines with the project.

### Compare Like with Like Against a Baseline
- **Area / Package**: `@critical-path/core` (`calculateCriticalPath({ baselineId })`)
- **Symptom / Behavior**: Every task shows a large variance right after taking a baseline.
- **Root Cause**: The baseline froze an analysis made with some options (`calendars`, `levelResources`, `effort`); comparing with an analysis made with different options measures the difference between the modes, not slippage.
- **Solution / Workaround**: Pass the same options to `createBaseline` and to the analyses you compare. Variances are working hours on the project calendar; dated analyses compare dates, undated ones offsets.

### Vitest 4+ Does Not Exclude `dist/` by Default
- **Area / Package**: `packages/*`, `create-critical-path`, Vitest 5
- **Symptom / Behavior**: After `pnpm run build`, running `vitest run` executes both `src/**/*.test.ts` and `dist/**/*.test.js` in parallel, doubling test runs and causing `ENOENT` / `Unexpected end of JSON input` races in `create-critical-path` when two workers regenerate `dist/templates` simultaneously.
- **Root Cause**: `tsc --build` compiles `src/**/*.test.ts` into `dist/` (and `files` excludes `!dist/**/*.test.*` on publish). Vitest 4+ removed `'**/dist/**'` from `defaultExclude`.
- **Solution / Workaround**: Scope package test scripts to `src` (`"test": "vitest run src"`).

### Zod 4 `z.toJSONSchema` Requires `.strict()` for Closed Input Objects
- **Area / Package**: `@critical-path/mcp`, `@critical-path/server`, `zod` 4
- **Symptom / Behavior**: Passing a Zod 4 schema to `zod-to-json-schema` returns an empty schema (`{}`), and calling `z.toJSONSchema(z.object(...))` on a non-strict object omits `"additionalProperties": false`.
- **Root Cause**: `zod-to-json-schema` only inspects Zod 3 `_def` shapes, and Zod 4's native `z.toJSONSchema` only emits `additionalProperties: false` when `.strict()` is set.
- **Solution / Workaround**: Use `z.toJSONSchema(schema, { target: 'draft-7', unrepresentable: 'any', io })` for Zod 4 schemas, and pass `spec.zodSchema.strict()` in MCP `defineTool` so `inputSchema` matches `parseToolArgs` (`additionalProperties: false`). In `@critical-path/server`, check `'_zod' in schema` to route Zod 4 schemas to `z.toJSONSchema` while keeping `zod-to-json-schema` as a fallback for Zod 3 plugin schemas.
