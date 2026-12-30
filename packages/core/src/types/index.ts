export type DefaultPriority = 'urgent' | 'high' | 'medium' | 'low' | 'none';
export type Priority = DefaultPriority | (string & {});

export type DefaultTaskStatus = 'backlog' | 'planning' | 'todo' | 'in_progress' | 'in_review' | 'done' | 'canceled';
export type TaskStatus = DefaultTaskStatus | (string & {});

export type SemanticStatus = 'not_started' | 'in_progress' | 'completed' | 'canceled';

export interface StatusDefinition {
  key: string;
  label: string;
  category: SemanticStatus;
}

export interface TaskDerivedStatus {
  semanticStatus: SemanticStatus;
  isReady: boolean;
  isBlocked: boolean;
  blockingTaskIds: string[];
  isOverdue: boolean;
  isUpcoming: boolean;
  isUnplanned: boolean;
  isUnassigned: boolean;
  isStalled: boolean;
  isOverEstimate: boolean;
  isPaceWarning: boolean;
  isDone: boolean;
  isActive: boolean;
  isCancelled: boolean;
}

export type TaskLifecycleState = TaskDerivedStatus;

export type Role = 'admin' | 'project_manager' | 'contributor' | 'viewer';

export interface WorkingHoursRange {
  start: string; // "09:00" (HH:MM 24-hour format)
  end: string;   // "17:00"
}

export interface DaySchedule {
  dayOfWeek: number; // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  isWorkingDay: boolean;
  hours?: WorkingHoursRange[];
}

export interface Holiday {
  date: string; // "YYYY-MM-DD"
  name?: string;
  halfDay?: boolean; // if true, counts as 50% working hours
}

export interface WorkSchedule {
  id?: string;
  name?: string;
  /**
   * IANA time zone the schedule's hours, weekdays and holiday dates are in (e.g. "America/New_York").
   * Default UTC. Working-time arithmetic follows the zone's offsets and daylight-saving changes.
   */
  timezone?: string;
  defaultHoursPerDay?: number; // Default: 8
  days: DaySchedule[];
  holidays?: Holiday[];
}

export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  role: Role;
  weeklyCapacityHours?: number;
  schedule?: WorkSchedule;
  createdAt: string;
}

export interface Team {
  id: string;
  name: string;
  description?: string;
  leaderId?: string;
  memberIds: string[];
  /**
   * How many people the team can put on tasks at once when levelling (team-only tasks plus members'
   * own tasks). Default: the number of members.
   */
  headcount?: number;
  weeklyCapacityHours?: number;
  schedule?: WorkSchedule;
  /** Tenant that owns the team. Set by the engine from the creating actor. */
  tenantId?: string;
  createdAt: string;
  updatedAt: string;
  /** Your own data for this record (any JSON object). Stored and returned as-is. */
  customFields?: Record<string, unknown>;
}

export interface CustomFieldDefinition {
  id: string;
  key: string;
  label: string;
  /** A built-in type, or a type registered by a plugin's `customFieldTypes`. */
  type: 'text' | 'number' | 'date' | 'boolean' | 'single_select' | 'multi_select' | 'user' | (string & {});
  options?: string[];
  required?: boolean;
  defaultValue?: unknown;
}

export interface WorkflowTransition {
  id?: string;
  name?: string;
  fromStatusKey: string | '*';
  toStatusKey: string;
}

export interface TaskTypeDefinition {
  key: string;
  label: string;
  description?: string;
  icon?: string;
  defaultStatusKey?: string;
  workflowId?: string;
}

export interface Workflow {
  id: string;
  name: string;
  description?: string;
  statuses: StatusDefinition[];
  transitions: WorkflowTransition[];
  taskTypes?: TaskTypeDefinition[];
  defaultStatusKey?: string;
  isDefault?: boolean;
  /** Tenant that owns the workflow. Set by the engine from the creating actor. */
  tenantId?: string;
  createdAt: string;
  updatedAt: string;
  /** Your own data for this record (any JSON object). Stored and returned as-is. */
  customFields?: Record<string, unknown>;
}

export interface Project {
  id: string;
  key?: string; // e.g. "CP" or "PROJ"
  name: string;
  description?: string;
  ownerId?: string;
  /** Project membership and roles, used by role-based authorization policies. */
  members?: ProjectMember[];
  /** Tenant that owns the project. Set by the engine from the creating actor; never from payloads. */
  tenantId?: string;
  teamIds?: string[]; // team IDs
  workflowId?: string;
  workflow?: Workflow;
  taskTypes?: TaskTypeDefinition[];
  statusDefinitions?: StatusDefinition[];
  /** Statuses deliverables may have, with their categories. Default `DEFAULT_DELIVERABLE_STATUSES`. */
  deliverableStatusDefinitions?: StatusDefinition[];
  priorityDefinitions?: Array<{ key: string; label: string; level?: number }>;
  customFieldDefinitions?: CustomFieldDefinition[];
  schedule?: WorkSchedule;
  startDate?: string;
  targetEndDate?: string;
  createdAt: string;
  updatedAt: string;
  /** Your own data for this record (any JSON object). Stored and returned as-is. */
  customFields?: Record<string, unknown>;
}

export interface TaskContainer {
  id: string;
  projectId: string;
  name: string;
  description?: string;
  parentId?: string; // nested container hierarchy (e.g., folder -> epic -> group)
  type?: 'epic' | 'group' | 'section' | 'folder' | string;
  color?: string;
  createdAt: string;
  updatedAt: string;
  /** Your own data for this record (any JSON object). Stored and returned as-is. */
  customFields?: Record<string, unknown>;
}

export interface TaskDependency {
  id: string;
  taskId: string;
  dependsOnTaskId: string;
  /** `'blocking'`: `taskId` cannot start until `dependsOnTaskId` finishes. `'relates_to'`: an informational link. */
  type: 'blocking' | 'relates_to';
  /**
   * Working hours to wait after `dependsOnTaskId` finishes before `taskId` may start (on `taskId`'s
   * calendar), e.g. 24 for "let the concrete cure for three working days". Negative values are
   * leads: the task may start that long before the other finishes. Default 0.
   */
  lagHours?: number;
  /** Your own data for this record (any JSON object). Stored and returned as-is. */
  customFields?: Record<string, unknown>;
}

export interface TaskDependencyGraph {
  taskId: string;
  upstreamTasks: Task[];   // tasks that this task depends on
  downstreamTasks: Task[]; // tasks that depend on this task
  dependencies: TaskDependency[];
}

export interface TaskTodoItem {
  id: string;
  title: string;
  completed: boolean;
  createdAt?: string;
  completedAt?: string;
}

export interface TaskAssignee {
  id: string;
  name?: string;
  role?: string;
  type?: 'user' | 'agent' | 'team';
  avatarUrl?: string;
}

export interface Task {
  id: string;
  projectId: string;
  key?: string; // e.g. "MOB-12"
  title: string;
  description?: string;
  status: TaskStatus;
  semanticStatus?: SemanticStatus;
  priority: Priority;
  taskType?: string; // e.g. "bug", "feature", "task", "epic"
  /**
   * The primary assignee. Critical path analysis, levelling and workload schedule the task on this
   * person (their calendar and capacity). When `assignees` is set, it must be one of them.
   */
  assigneeId?: string;
  /** Everyone working on the task (people, agents, teams), for display and filtering. Scheduling uses `assigneeId`. */
  assignees?: TaskAssignee[];
  reporterId?: string;
  reviewerId?: string;
  iterationId?: string;
  teamId?: string;
  containerId?: string;
  deliverableId?: string; // Direct link to parent deliverable
  plannedStartDate?: string;
  actualStartDate?: string;
  actualEndDate?: string;
  completedAt?: string;
  /** When the task is wanted by. Informational: critical path analysis only uses it to order levelling (see `deadline`). */
  dueDate?: string;
  /**
   * Latest acceptable finish, enforced by critical path analysis: the task's late finish is capped
   * here, so slack goes negative (and flows to predecessors) when the forecast misses it. A
   * date-only value means the end of that working day.
   */
  deadline?: string;
  /**
   * Earliest the task may start, enforced by critical path analysis (and levelling): "the venue is
   * free from the 12th", "the permit arrives on Monday". A date-only value means the start of that
   * day; the task starts at the first working moment at or after it.
   */
  earliestStart?: string;
  /**
   * A zero-duration checkpoint (release, sign-off, gate). Scheduled with no duration and no
   * effort whatever its estimates say; usually given a `deadline` and fed by dependencies.
   */
  isMilestone?: boolean;
  // Duration & Effort (in hours and/or minutes)
  estimatedHours?: number;
  /**
   * Share of the assignee's time this task takes, in (0, 1]. Default 1. Estimates are effort, so a
   * 16h task at 0.5 spans 32 working hours in critical path analysis, and levelling lets the
   * assignee run tasks side by side while their total stays at or below 1.
   */
  allocation?: number;
  loggedHours?: number;
  actualHours?: number;
  billableHours?: number;
  estimatedDurationMinutes?: number;
  actualDurationMinutes?: number;
  billableDurationMinutes?: number;
  /** Cumulative active execution time spent in 'in_progress' status (in seconds) */
  actualDurationSeconds?: number;
  /** Transient ISO timestamp marking the start of current 'in_progress' session (null when not in_progress) */
  inProgressSince?: string | null;
  /** Cumulative duration spent in blocked state while in progress (in seconds) */
  blockedDurationSeconds?: number;
  /** Transient ISO timestamp marking when the task became blocked while in progress (null when not blocked or not in_progress) */
  blockedSince?: string | null;
  // Progress (0 to 100 percentage)
  progress?: number;
  isBlocked?: boolean;
  blockedReason?: string | null;
  tags?: string[];
  todos?: TaskTodoItem[];
  customFields?: Record<string, unknown>;
  parentId?: string; // Subtask support
  createdAt: string;
  updatedAt: string;
}

/** Task fields the engine derives (from the status, time entries and status timers); callers cannot set them. */
export type DerivedTaskField =
  | 'semanticStatus'
  | 'loggedHours'
  | 'actualHours'
  | 'billableHours'
  | 'actualDurationMinutes'
  | 'billableDurationMinutes'
  | 'actualDurationSeconds'
  | 'inProgressSince'
  | 'blockedSince'
  | 'blockedDurationSeconds';

export type CreateTaskInput = Omit<Task, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'priority' | DerivedTaskField> & {
  status?: TaskStatus;
  priority?: Priority;
};

/**
 * A key from the project's deliverable statuses (`Project.deliverableStatusDefinitions`, else
 * `DEFAULT_DELIVERABLE_STATUSES`: `planned`, `in_progress`, `in_review`, `delivered`, `canceled`).
 */
export type DeliverableStatus = string;

/** An output the project produces (a document, a build, an asset), and the tasks that produce it. */
export interface Deliverable {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  status: DeliverableStatus;
  /** Derived from `status` through the project's deliverable status definitions. */
  semanticStatus?: SemanticStatus;
  /** Who owns the deliverable. */
  leadId?: string;
  /** Who accepts it. */
  reviewerId?: string;
  dueDate?: string;
  /** When it first reached a completed status. */
  deliveredAt?: string;
  /** Links to what was delivered (files, builds, storage keys). */
  outputUrls?: string[];
  /** Your own data, such as a format or technical specs. */
  customFields?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface DeliverableSummary {
  deliverable: Deliverable;
  totalTasks: number;
  completedTasks: number;
  activeTasks: number;
  progressPercentage: number;
  estimatedHours: number;
  loggedHours: number;
}

export type CreateDeliverableInput = Omit<Deliverable, 'id' | 'createdAt' | 'updatedAt' | 'status'> & {
  status?: DeliverableStatus;
};

export type CreateProjectInput = Omit<Project, 'id' | 'createdAt' | 'updatedAt'>;

export interface Iteration {
  id: string;
  projectId: string;
  name: string;
  goal?: string;
  /** What kind of time box this is, e.g. 'sprint' or 'cycle'. For a dated checkpoint, use a milestone task. */
  type?: 'sprint' | 'cycle' | (string & {});
  startDate?: string;
  endDate?: string;
  status: 'planning' | 'active' | 'completed';
  createdAt: string;
  /** Your own data for this record (any JSON object). Stored and returned as-is. */
  customFields?: Record<string, unknown>;
}

export type AuthorType = 'user' | 'agent' | 'system';

/** The identity a mutation is attributed to (see `CriticalPathEngine.withActor`). */
export interface Actor {
  userId: string;
  username?: string;
  actorType?: AuthorType;
  /**
   * Tenant the actor belongs to. When set, the actor only sees projects, workflows and teams
   * with the same `tenantId`, and everything it creates is stamped with it.
   */
  tenantId?: string;
  /** Workspace-wide roles, e.g. `['admin']`. Interpreted by the authorization policy. */
  roles?: string[];
}

/** A user's role on a project. */
export type ProjectRole = Role;

/**
 * A project member: a user, or a team whose members all get the role. A user who matches several
 * entries (directly and through teams) gets the permissions of every matching role.
 */
export type ProjectMember = { userId: string; teamId?: never; role: ProjectRole } | { teamId: string; userId?: never; role: ProjectRole };

export interface CommentReaction {
  emoji: string;
  userId: string;
  createdAt?: string;
}

export interface Comment {
  id: string;
  taskId: string;
  authorId: string;
  authorType?: AuthorType;
  parentId?: string; // Threaded reply support
  content: string;
  mentions?: string[];
  reactions?: CommentReaction[];
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  /** Your own data for this record (any JSON object). Stored and returned as-is. */
  customFields?: Record<string, unknown>;
}

export interface Attachment {
  id: string;
  taskId?: string;
  projectId?: string;
  commentId?: string;
  uploaderId: string;
  uploaderType?: AuthorType;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  storageKey?: string;
  artifactType?: 'plan' | 'spec' | 'deliverable' | 'review' | 'general';
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  /** Your own data for this record (any JSON object). Stored and returned as-is. */
  customFields?: Record<string, unknown>;
}

export type CreateAttachmentInput = Omit<Attachment, 'id' | 'createdAt' | 'updatedAt'>;

export interface UploadFileInput {
  filename: string;
  data: Uint8Array | ArrayBuffer | Buffer | Blob | string;
  mimeType?: string;
  pathPrefix?: string;
  encoding?: 'base64' | 'utf-8' | 'binary';
}

export interface UploadLimits {
  /** Largest accepted upload in bytes. Applies to direct uploads and declared `sizeBytes`. */
  maxBytes?: number;
  /**
   * Accepted MIME types; entries may end in `/*` (e.g. `image/*`). Applies to uploads, presigned
   * uploads and registered attachments. Default: any type.
   */
  allowedMimeTypes?: string[];
  /**
   * Hosts the server may download attachment files from when an attachment has no stored file, only
   * an `https:` URL (e.g. `['firebasestorage.googleapis.com']`). Exact host names. Default: none,
   * because anyone who can attach a link chooses its URL, and the server must not fetch it blindly.
   */
  allowedDownloadHosts?: string[];
}

export interface UploadFileResult {
  storageKey: string;
  url: string;
  sizeBytes: number;
  mimeType: string;
}

export interface PresignedUrlOptions {
  storageKey: string;
  expiresInSeconds?: number;
  contentType?: string;
}

export interface PresignedUploadResult {
  uploadUrl: string;
  storageKey: string;
  method?: 'PUT' | 'POST';
  headers?: Record<string, string>;
}

export interface FileStorageAdapter {
  upload(input: UploadFileInput): Promise<UploadFileResult>;
  delete(storageKey: string): Promise<boolean>;
  download?(storageKey: string): Promise<Buffer | Uint8Array>;
  getDownloadUrl?(storageKey: string): Promise<string>;
  getPresignedUploadUrl?(options: PresignedUrlOptions): Promise<PresignedUploadResult>;
}

export interface TimeEntry {
  id: string;
  taskId: string;
  userId: string;
  hours: number;
  isBillable?: boolean;
  description?: string;
  loggedAt: string;
  /** Your own data for this record (any JSON object). Stored and returned as-is. */
  customFields?: Record<string, unknown>;
}

export interface Activity {
  id: string;
  projectId?: string;
  taskId?: string;
  actorId: string;
  action: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface Webhook {
  id: string;
  name: string;
  url: string;
  /** HMAC-SHA256 signing secret. Never returned by engine reads (see `PublicWebhook`). */
  secret?: string;
  /** Event names to deliver, or `'*'` for every event. */
  events: WebhookEvent[];
  active: boolean;
  /** Tenant whose events this webhook receives. Set from the creating actor. */
  tenantId?: string;
  createdAt: string;
  /** Your own data for this record (any JSON object). Stored and returned as-is. */
  customFields?: Record<string, unknown>;
}

/** A webhook as returned by engine and API reads: the secret is replaced by `hasSecret`. */
export type PublicWebhook = Omit<Webhook, 'secret'> & { hasSecret: boolean };

/**
 * Webhook subscriptions use domain event names (e.g. `task.created`, `time.logged`); see
 * `CriticalPathDomainEvent` in `domain/events.ts`. `'*'` subscribes to everything.
 */
export type WebhookEvent = import('../domain/events.js').CriticalPathDomainEvent['name'] | '*';

/**
 * Lifecycle hooks, run in plugin registration order.
 *
 * - `before*` hooks may transform the input or throw to abort the operation. Their output is
 *   validated (workflow transitions, custom fields) exactly like caller input, and they cannot
 *   move a task to another project.
 * - `after*` hooks run once the change is stored. Errors are logged and do not fail the call.
 */
export interface PluginHooks {
  beforeTaskCreate?: (task: Partial<Task>) => Promise<Partial<Task>> | Partial<Task>;
  afterTaskCreate?: (task: Task) => Promise<void> | void;
  beforeTaskUpdate?: (id: string, updates: Partial<Task>) => Promise<Partial<Task>> | Partial<Task>;
  afterTaskUpdate?: (task: Task, previousState: Task) => Promise<void> | void;
  beforeTaskDelete?: (id: string, task: Task) => Promise<void> | void;
  afterTaskDelete?: (id: string, task: Task) => Promise<void> | void;
}

/** A custom field type contributed by a plugin, e.g. `url` or `currency`. */
export interface CustomFieldType {
  /** The `type` value used in `CustomFieldDefinition`s. Must not clash with a built-in type. */
  type: string;
  label?: string;
  /** Returns an error message for an invalid value, or nothing when valid. Not called for empty values. */
  validate: (value: unknown, definition: CustomFieldDefinition) => string | null | undefined | void;
}

/** Context passed to plugin routes and middleware. */
export interface PluginRequestContext {
  /** The engine as the calling actor (authorization and tenancy apply). */
  engine: import('../engine/index.js').CriticalPathEngine;
  /** The caller resolved by the router's `getContext`, if any. */
  context?: Record<string, unknown> & { userId?: string };
  url: URL;
  /** Path parameters from the route pattern, e.g. `{ projectId: 'p1' }` for `/reports/:projectId`. */
  params: Record<string, string>;
}

/**
 * OpenAPI metadata for a plugin route. Schemas may be zod schemas (converted like the built-in
 * request schemas) or JSON Schema objects.
 */
export interface PluginRouteDoc {
  summary?: string;
  description?: string;
  /** Defaults to `['Plugins']`. */
  tags?: string[];
  /** Query parameters; names ending in `!` are required. */
  query?: string[];
  requestSchema?: unknown;
  /** Schema of the success response body. */
  responseSchema?: unknown;
  /** Success status code; defaults to 200. */
  status?: number;
  /** Leave the route out of `/openapi.json`. */
  hidden?: boolean;
}

export interface PluginRoute {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Path below the router's base, with `:name` parameters, e.g. `/reports/:projectId`. */
  path: string;
  handler: (request: Request, ctx: PluginRequestContext) => Response | Promise<Response>;
  /** How the route appears in `/openapi.json`. Undocumented routes are listed with a generic summary. */
  openapi?: PluginRouteDoc;
}

/**
 * Wraps every routed request (after authentication). Call `next()` to continue, or return a
 * `Response` to short-circuit (e.g. rate limiting).
 */
export type PluginMiddleware = (
  request: Request,
  ctx: Omit<PluginRequestContext, 'params'>,
  next: () => Promise<Response>
) => Response | Promise<Response>;

export interface CriticalPathPlugin {
  id: string;
  name: string;
  version: string;
  description?: string;
  hooks?: PluginHooks;
  /** Additional custom field types projects can use in `customFieldDefinitions`. */
  customFieldTypes?: CustomFieldType[];
  /** Runs once when the engine starts; `engine.ready` resolves after every plugin's `init`. */
  init?: (engine: import('../engine/index.js').CriticalPathEngine) => Promise<void> | void;
  /** HTTP routes served by `@critical-path/server`, matched before built-in routes. */
  routes?: PluginRoute[];
  /** Middleware run by `@critical-path/server` around every routed request. */
  middleware?: PluginMiddleware;
}

export interface CriticalPathConfig {
  /**
   * Authorization policy applied to every call made through a `withActor` view (which is how
   * `@critical-path/server` and the MCP server call the engine). Calls on the base engine are
   * trusted. Use `createRolePolicy()` for project-membership roles, or supply your own.
   * When omitted, actors may do anything within their tenant.
   */
  authorize?: AuthorizationPolicy;
  /**
   * Storage adapter instance, e.g. `new SQLiteStore({ filename: 'app.db' })` or
   * `new FirebaseStore({ db })`. Defaults to an `InMemoryStore`.
   */
  store?: import('../store/index.js').StorageAdapter;
  /**
   * Your app's user directory: names, weekly capacity and work schedules used by workload and
   * capacity calculations. Critical Path does not store users; pass a list, or a function
   * (called per calculation, with the calling actor) that loads them from your auth system.
   */
  users?: User[] | ((actor?: Actor) => User[] | Promise<User[]>);
  fileStorage?: FileStorageAdapter;
  plugins?: CriticalPathPlugin[];
  /** Static webhooks (not stored or editable through the API). */
  webhooks?: Omit<Webhook, 'id' | 'createdAt'>[];
  /** Limits applied to attachment uploads, presigned uploads and attachment registration. */
  uploads?: UploadLimits;
  /** Delivery behaviour: queue, timeouts, retries, private URL policy, failure callbacks. */
  webhookDelivery?: import('../webhooks/dispatcher.js').WebhookDeliveryOptions;
  defaultSchedule?: WorkSchedule;
  /**
   * Default calendar mode for `calculateCriticalPath`: `'project'` (one project-wide calendar,
   * the default) or `'assignee'` (each task on its assignee's or team's schedule).
   */
  criticalPathCalendars?: 'project' | 'assignee';
  /**
   * Default for `calculateCriticalPath`'s `levelResources`: schedule each assignee on one task at
   * a time. Requires `criticalPathCalendars: 'assignee'` (or `calendars: 'assignee'` per call).
   */
  criticalPathLevelResources?: boolean;
  /**
   * Default `effort` for critical path analysis: `'estimate'` (full estimates) or `'remaining'`
   * (in-progress tasks schedule only `estimate - loggedHours`).
   */
  criticalPathEffort?: 'estimate' | 'remaining';
  /** Default `defaultEstimateHours` for critical path analysis: hours assumed for unestimated tasks (default 1). */
  criticalPathDefaultEstimateHours?: number;
  /** Most tasks `calculatePortfolioCriticalPath` analyses in one call. Default 5000. */
  portfolioTaskLimit?: number;
  /**
   * Statuses every project accepts in addition to its own (`statusDefinitions` or workflow
   * statuses), for states that sit outside any workflow, such as `draft`. Tasks may move into
   * and out of a global status from any status, whatever the workflow's transitions say.
   * A project status with the same key takes precedence.
   */
  globalStatuses?: StatusDefinition[];
  /**
   * Deliverable statuses for projects that do not set `deliverableStatusDefinitions`.
   * Default `DEFAULT_DELIVERABLE_STATUSES`; pass `CREATIVE_DELIVERABLE_STATUSES` for creative production.
   */
  defaultDeliverableStatuses?: StatusDefinition[];
  initialData?: {
    projects?: Project[];
    tasks?: Task[];
    /** Added to the user directory (see `CriticalPathConfig.users`). */
    users?: User[];
    iterations?: Iteration[];
    teams?: Team[];
    containers?: TaskContainer[];
    workflows?: Workflow[];
    deliverables?: Deliverable[];
  };
}

// ==========================================
// Ladder of Abstraction Types
// ==========================================

export type AbstractionLevel = 'macro' | 'standard' | 'concrete' | 'all';

export type MacroPhaseHealth = 'on_track' | 'at_risk' | 'blocked' | 'overdue' | 'completed';

export interface MacroPhaseRollup {
  id: string; // containerId, iterationId, deliverableId, or 'unassigned'
  type: 'container' | 'iteration' | 'deliverable' | 'phase';
  name: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  durationHours: number;
  totalTasks: number;
  completedTasks: number;
  inProgressTasks: number;
  blockedTasks: number;
  progressPercentage: number;
  totalEstimatedHours: number;
  totalLoggedHours: number;
  isCritical: boolean;
  criticalTaskCount: number;
  health: MacroPhaseHealth;
  taskIds: string[];
}

export interface MacroTimelineSummary {
  projectId: string;
  projectName: string;
  overallStartDate?: string;
  overallEndDate?: string;
  projectedFinishDate?: string;
  totalDurationHours: number;
  criticalPathDurationHours: number;
  overallProgressPercentage: number;
  health: MacroPhaseHealth;
  totalTasks: number;
  completedTasks: number;
  inProgressTasks: number;
  blockedTasks: number;
  totalEstimatedHours: number;
  totalLoggedHours: number;
  phases: MacroPhaseRollup[];
}

export interface TaskCriticalPathSchedule {
  taskId: string;
  earlyStart: number;
  earlyFinish: number;
  lateStart: number;
  lateFinish: number;
  totalSlack: number;
  isCritical: boolean;
  durationHours?: number;
  earlyStartDate?: string;
  earlyFinishDate?: string;
  lateStartDate?: string;
  lateFinishDate?: string;
  slackWorkingHours?: number;
  /** In assignee-calendar mode, the `id` of the schedule this task was planned on (if it has one). */
  scheduleId?: string;
  /** With resource levelling: working hours (task calendar) this task was delayed to wait for its assignee. */
  levelingDelayHours?: number;
  /** With resource levelling: the task this one last waited for, when its assignee was busy. */
  waitingOn?: string;
  /** With `baselineId`: how far the task moved since the baseline. */
  baseline?: TaskBaselineVariance;
  /** The task's `allocation` when below 1 (`durationHours` is then effort / allocation). */
  allocation?: number;
  /** Set when the task is a milestone. */
  isMilestone?: true;
  /**
   * Set for a summary task (one with subtasks). It is not scheduled itself: its dates, slack and
   * criticality are roll-ups of the leaf tasks under it, and it is not listed in `criticalTaskIds`.
   */
  isSummary?: true;
  /** The task's `deadline` as an instant: the last working moment on or before it. */
  deadlineDate?: string;
  /** Working hours from the forecast finish to the deadline: negative means the deadline is missed. */
  deadlineVarianceHours?: number;
}

/** A period in which a person or team pool is booked above its capacity. */
export interface Overallocation {
  /** Set for a person. */
  assigneeId?: string;
  /** Set for a team pool (team tasks plus its members' own tasks). */
  teamId?: string;
  /** What the person or pool can take at once: 1 for a person, the team's headcount for a pool. */
  capacity: number;
  start: string;
  end: string;
  /** Total allocation in the period, e.g. 1.5 for 150%. */
  allocation: number;
  taskIds: string[];
}

export interface CriticalPathAnalysis {
  projectId: string;
  calculatedAt: string;
  totalDurationHours: number;
  totalWorkingHours?: number;
  projectStartDate?: string;
  projectEndDate?: string;
  criticalTaskIds: string[];
  tasks: TaskCriticalPathSchedule[];
  /** True when resource levelling was applied. */
  leveled?: boolean;
  /** With resource levelling: the end date before levelling, for comparison. */
  unleveledProjectEndDate?: string;
  /** Assignee mode: periods where an assignee is booked above 100% (empty after levelling). */
  overallocations?: Overallocation[];
  /** Tasks forecast to finish after their `deadline`. */
  missedDeadlineTaskIds: string[];
  /**
   * Present when dependencies form a cycle: the tasks on it or waiting on it. They are scheduled in
   * input order so the analysis completes, but their dates are not reliable. The engine refuses
   * cycles, so this only happens with data written around it or passed straight to `calculateCPM`.
   */
  cyclicTaskIds?: string[];
  /**
   * Present when unfinished tasks have no estimate and no logged effort: each was scheduled for
   * `defaultEstimateHours` (default 1), so the dates are less certain than they look.
   */
  unestimatedTaskIds?: string[];
  /** With `baselineId`: the baseline compared against and how the project moved since. */
  baseline?: BaselineComparison;
}

/** One task's plan in a baseline. */
export interface BaselineTask {
  taskId: string;
  earlyStart: number;
  earlyFinish: number;
  durationHours?: number;
  earlyStartDate?: string;
  earlyFinishDate?: string;
  isMilestone?: true;
  isSummary?: true;
}

/**
 * A frozen copy of a project's critical path analysis (`engine.createBaseline`): the plan to
 * measure slippage against. Pass its id as `baselineId` to critical path analysis.
 */
export interface Baseline {
  id: string;
  projectId: string;
  name: string;
  /** Who took it. */
  createdBy?: string;
  projectStartDate?: string;
  projectEndDate?: string;
  totalDurationHours: number;
  tasks: BaselineTask[];
  customFields?: Record<string, unknown>;
  createdAt: string;
}

/** How a task moved against a baseline, in working hours (positive is later than planned). */
export interface TaskBaselineVariance {
  startVarianceHours: number;
  finishVarianceHours: number;
}

/** The baseline an analysis was compared with (`baselineId`). */
export interface BaselineComparison {
  baselineId: string;
  name: string;
  createdAt: string;
  projectEndDate?: string;
  /** Working hours the forecast end moved since the baseline; positive is a slip. */
  endVarianceHours: number;
  /** Tasks that finish later than planned, worst first (ties by id). */
  slippedTaskIds: string[];
  /** Tasks in the analysis that the baseline does not have. */
  addedTaskIds: string[];
  /** Baseline tasks that are no longer in the project. */
  removedTaskIds: string[];
}

/** Critical path analysis across several projects (`calculatePortfolioCriticalPath`). */
export interface PortfolioCriticalPathAnalysis {
  calculatedAt: string;
  /** One analysis per project, in request order. Each lists the over-allocations involving its tasks. */
  projects: CriticalPathAnalysis[];
  /** The latest project end. */
  projectEndDate?: string;
  leveled?: boolean;
  /** Every over-allocation across the included projects. */
  overallocations: Overallocation[];
}

export interface ConcreteEvidenceSummary {
  attachmentCount: number;
  deliverableCount: number;
  todoCount: number;
  completedTodoCount: number;
  timeEntryCount: number;
  totalLoggedHours: number;
  hasVisualAsset: boolean;
  lastActivityAt?: string;
}

export interface StandardTaskTimelineItem extends Task {
  cpm?: TaskCriticalPathSchedule;
  blockingTaskIds: string[];
  dependentTaskIds: string[];
  childTaskIds: string[];
  concreteEvidenceSummary: ConcreteEvidenceSummary;
}

export interface RealityDelta {
  plannedStartDate?: string;
  actualStartDate?: string;
  dueDate?: string;
  actualEndDate?: string;
  estimatedHours: number;
  loggedHours: number;
  varianceHours: number; // loggedHours - estimatedHours
  effortVarianceHours?: number; // loggedHours - estimatedHours (effort variance)
  durationVarianceHours?: number; // actual duration hours - planned duration hours
  scheduleVarianceDays?: number; // days difference between planned/due vs actual
  scheduleVarianceWorkingDays?: number; // working days difference between planned/due vs actual
  accuracyRatio?: number; // loggedHours / estimatedHours (estimation accuracy ratio)
  isOverdue: boolean;
  isOverEstimate: boolean;
}

export type ProgressInferenceSource = 'explicit' | 'todos' | 'time_effort' | 'schedule_elapsed' | 'blended';

export interface TaskProgressInference {
  progressPercentage: number;
  source: ProgressInferenceSource;
  isExplicit: boolean;
  breakdown: {
    explicitProgress?: number;
    todoProgress?: number;
    effortProgress?: number;
    scheduleProgress?: number;
  };
}

export type ProgressCurveProfile =
  | 'linear'
  | 's_curve'
  | 'early_surge'
  | 'late_rush'
  | 'stalled'
  | 'insufficient_data';

export interface TaskProgressHistoryPoint {
  timestamp: string;
  progress: number;
  inferredProgress?: number;
  status: TaskStatus;
  semanticStatus?: SemanticStatus;
  action: string;
}

export interface TaskProgressHistory {
  taskId: string;
  points: TaskProgressHistoryPoint[];
  curveProfile: ProgressCurveProfile;
}

export interface TaskEVM {
  plannedValue: number; // PV (expected hours)
  earnedValue: number; // EV (earned hours)
  actualCost: number; // AC (logged hours)
  costVariance: number; // CV = EV - AC
  scheduleVariance: number; // SV = EV - PV
  costPerformanceIndex: number; // CPI = EV / AC
  schedulePerformanceIndex: number; // SPI = EV / PV
}

export interface TaskInferredActuals {
  actualStartDate?: string;
  actualEndDate?: string;
  isStartDateInferred: boolean;
  isEndDateInferred: boolean;
  activeWorkingHours?: number;
  /** Calendar elapsed hours between actualStartDate and actualEndDate */
  calendarDurationHours?: number;
  /** Cumulative active execution duration in seconds */
  actualDurationSeconds?: number;
  /** Cumulative duration spent in blocked state while in progress (in seconds) */
  blockedDurationSeconds?: number;
}

export interface TaskMetrics {
  taskId: string;
  inferredActuals: TaskInferredActuals;
  realityDelta: RealityDelta;
  progress: TaskProgressInference;
  evm: TaskEVM;
  progressHistory: TaskProgressHistory;
}

export interface ConcreteTaskEvidence {
  taskId: string;
  attachments: Attachment[];
  deliverables: Deliverable[];
  todos: TaskTodoItem[];
  timeEntries: TimeEntry[];
  dailyEffortDistribution: Array<{ date: string; hours: number }>;
  activities: Activity[];
  realityDelta: RealityDelta;
  evidenceSummary: ConcreteEvidenceSummary;
}

export interface TimelineLadderOptions {
  level?: AbstractionLevel;
  containerId?: string;
  iterationId?: string;
}

export interface TimelineLadder {
  projectId: string;
  generatedAt: string;
  level: AbstractionLevel;
  macro?: MacroTimelineSummary;
  standard?: {
    tasks: StandardTaskTimelineItem[];
    criticalPathTaskIds: string[];
    dependencies: TaskDependency[];
    totalDurationHours: number;
  };
  concrete?: Record<string, ConcreteTaskEvidence>;
}

export interface TaskLadderView {
  taskId: string;
  macroPhase?: MacroPhaseRollup;
  standard: StandardTaskTimelineItem;
  concrete: ConcreteTaskEvidence;
  metrics?: TaskMetrics;
}

export type WorkloadInterval = 'day' | 'week' | 'month';
export type WorkloadGroupBy = 'assignee' | 'team' | 'taskType' | 'priority' | 'status';
export type WorkloadMetric = 'scheduled' | 'logged' | 'remaining' | 'blended';

export interface WorkloadBucket {
  date: string; // ISO date string e.g. "2026-09-14" (start of bucket)
  timestamp: number; // Unix timestamp in ms
  totalHours: number;
  values: Record<string, number>; // Dimension key to hours: { [dimensionKey]: hours }
  capacity?: Record<string, number>; // Dimension key to available capacity hours: { [dimensionKey]: capacityHours }
  totalCapacity?: number;
  utilizationRatio?: number; // totalHours / totalCapacity
}

export interface WorkloadDistribution {
  projectId?: string;
  startDate: string;
  endDate: string;
  interval: WorkloadInterval;
  groupBy: WorkloadGroupBy;
  metric: WorkloadMetric;
  seriesKeys: string[]; // Unique series keys sorted across all buckets
  seriesLabels: Record<string, string>; // Human-readable labels e.g. { [key]: "Alice" }
  buckets: WorkloadBucket[];
  totalHours: number;
  totalCapacity?: number;
  averageUtilization?: number;
}

export interface WorkloadDistributionOptions {
  startDate?: string;
  endDate?: string;
  interval?: WorkloadInterval; // default: 'week'
  groupBy?: WorkloadGroupBy; // default: 'assignee'
  metric?: WorkloadMetric; // default: 'blended'
  defaultWeeklyCapacityHours?: number; // default: 40
  capacityOverrides?: Record<string, number>; // e.g. { [assigneeOrTeamId]: weeklyCapacityHours }
  schedule?: WorkSchedule;
  userSchedules?: Record<string, WorkSchedule>;
  teamSchedules?: Record<string, WorkSchedule>;
}

// ==========================================
// Authorization
// ==========================================

/**
 * Operations the engine authorizes. Project-scoped actions are checked against a project;
 * `project.create` and `workspace.manage` (workflows, teams, webhooks) are workspace-level.
 */
export type AuthorizationAction =
  | 'project.read'
  | 'project.create'
  | 'project.update'
  | 'project.delete'
  | 'project.manage_members'
  /** Adding, removing or changing a project `admin` member (on top of `project.manage_members`). */
  | 'project.manage_admins'
  | 'task.create'
  | 'task.update'
  | 'task.delete'
  | 'comment.create'
  | 'comment.moderate'
  | 'attachment.create'
  | 'attachment.delete'
  | 'time.log'
  /** Editing or deleting time entries; people with `time.log` may always manage their own. */
  | 'time.manage'
  | 'plan.manage'
  | 'workspace.manage';

export interface AuthorizationRequest {
  actor: Actor;
  action: AuthorizationAction;
  /** The project the action targets, for project-scoped actions. */
  project?: Project;
  /** The specific record, when relevant (e.g. the comment being edited). */
  resource?: { type: 'task' | 'comment' | 'attachment' | 'time_entry'; ownerId?: string };
  /** Ids of the teams the actor belongs to (from `team.memberIds`), resolved by the engine. */
  teamIds: string[];
}

export type AuthorizationPolicy = (request: AuthorizationRequest) => boolean | Promise<boolean>;

