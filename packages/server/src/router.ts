import { CriticalPathEngine, ValidationError, type AuthorType, type CriticalPathConfig, type LevelingPriority, type PluginRoute } from '@critical-path/core';
import * as schemas from '@critical-path/core/schemas';
import { buildOpenApiDocument, ROUTES } from './openapi.js';

/** Actor for requests when no `getContext` is configured or it resolves no user. */
export const ANONYMOUS_ACTOR = Object.freeze({ userId: 'anonymous', username: 'Anonymous', actorType: 'user' as const });

const CORS_ALLOW_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
const DEFAULT_CORS_ALLOW_HEADERS = ['Content-Type', 'Authorization'];

/**
 * Per-request identity resolved by `getContext`. `userId` becomes the actor every mutation in
 * the request is attributed to. Extra fields (e.g. `tenantId`, `roles`) are carried for
 * future authorization hooks.
 */
export interface RequestContext {
  userId?: string;
  userName?: string;
  actorType?: AuthorType;
  /** Tenant the caller belongs to; scopes projects, workflows and teams (see `Actor.tenantId`). */
  tenantId?: string;
  /** Workspace roles, e.g. `['admin']`, interpreted by the engine's `authorize` policy. */
  roles?: string[];
  [key: string]: unknown;
}

export interface RequestInitOptions {
  getContext?: CriticalPathRouterOptions['getContext'];
}

export interface CorsOptions {
  /** Allowed origins. `'*'` allows any origin (and cannot be combined with `credentials`). */
  origins: '*' | string[];
  /** Send `Access-Control-Allow-Credentials: true` for allowed origins. */
  credentials?: boolean;
  /** Request headers browsers may send. Defaults to `Content-Type` and `Authorization`. */
  allowHeaders?: string[];
  /** Seconds browsers may cache preflight results. */
  maxAge?: number;
}

class UnsupportedMediaTypeError extends Error {
  constructor() {
    super('Request bodies must be JSON (Content-Type: application/json).');
    this.name = 'UnsupportedMediaTypeError';
  }
}

/** Routes served under other names than in the OpenAPI document. */
const ROUTE_ALIASES: Array<{ method: string; path: string }> = [
  { method: 'get', path: '/openapi.json' },
  { method: 'get', path: '/projects/{projectId}/timeline-ladder' },
  { method: 'get', path: '/projects/{projectId}/workload-distribution' },
  { method: 'get', path: '/tasks/{taskId}/state' },
  { method: 'get', path: '/tasks/{taskId}/allowed-transitions' }
];

const BUILT_IN_ROUTES = [...ROUTES, ...ROUTE_ALIASES].map((r) => ({
  method: r.method.toUpperCase(),
  pattern: r.path.split('/').filter(Boolean)
}));

/**
 * Methods allowed for `segments` among the built-in routes (PUT is accepted wherever PATCH is).
 * Empty when no built-in route has this path shape.
 */
function allowedMethods(segments: string[]): Set<string> {
  const methods = new Set<string>();
  for (const { method, pattern } of BUILT_IN_ROUTES) {
    if (pattern.length !== segments.length) continue;
    if (!pattern.every((part, i) => part.startsWith('{') || part === segments[i])) continue;
    methods.add(method);
    if (method === 'PATCH') methods.add('PUT');
  }
  return methods;
}

class PayloadTooLargeError extends Error {
  constructor(limit: number) {
    super(`Request body exceeds ${limit} bytes.`);
    this.name = 'PayloadTooLargeError';
  }
}

class BadRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BadRequestError';
  }
}

export interface CriticalPathRouterOptions {
  /**
   * Called for unexpected errors (those that would produce a 500), e.g. to report to Sentry.
   * Return a `Response` to replace the default 500 response. When omitted, errors are logged
   * with `console.error`.
   */
  onError?: (error: unknown, request: Request) => void | Response | Promise<void | Response>;
  /**
   * Include the real error message in 500 responses. Defaults to `true` only when
   * `NODE_ENV === 'development'`, so production deployments never leak internals.
   */
  exposeErrors?: boolean;
  /**
   * Resolves the caller's identity from the request (session cookie, bearer token, etc.).
   * When it returns a `userId`, all mutations in the request are attributed to that user;
   * otherwise they are attributed to `ANONYMOUS_ACTOR`. Request bodies never carry identity.
   */
  getContext?: (request: Request) => RequestContext | null | undefined | Promise<RequestContext | null | undefined>;
  /**
   * Largest accepted request body in bytes; larger bodies get `413`. Defaults to 10 MiB, which
   * leaves room for base64 uploads to `/attachments/upload`. Use the engine's `uploads.maxBytes`
   * to limit file sizes themselves.
   */
  maxBodyBytes?: number;
  /** Reject requests with `401` unless `getContext` returns a `userId`. Defaults to `false`. */
  requireAuth?: boolean;
  /**
   * The path the router is mounted at, e.g. `/api/pm`. Requests outside it return `404`.
   * When omitted, everything up to the first `/critical-path` segment is stripped.
   */
  basePath?: string;
  /**
   * CORS policy. Defaults to `false` (no CORS headers, so only same-origin browsers can call the
   * API). Set `{ origins: [...] }` to allow specific sites, or `{ origins: '*' }` for any site.
   */
  cors?: CorsOptions | false;
}

function isDevelopment(): boolean {
  return (globalThis as any).process?.env?.NODE_ENV === 'development';
}

/** Types a browser can show without running anything in them. Everything else is downloaded. */
const INLINE_CONTENT_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'text/plain',
  'text/markdown'
]);

function contentTypeHeader(mimeType: string): string {
  return /^[\w.+-]+\/[\w.+-]+(\s*;[\x20-\x7e]*)?$/.test(mimeType) ? mimeType : 'application/octet-stream';
}

/** Header values are Latin-1 only, so the real name goes in `filename*` and `filename` is a fallback. */
function contentDispositionHeader(mimeType: string, filename: string): string {
  const type = mimeType.split(';')[0].trim().toLowerCase();
  const fallback = filename.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const encoded = encodeURIComponent(filename.replace(/\p{Surrogate}/gu, '_')).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  const disposition = INLINE_CONTENT_TYPES.has(type) ? 'inline' : 'attachment';
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export class CriticalPathRouter {
  public engine: CriticalPathEngine;
  private readonly onError?: CriticalPathRouterOptions['onError'];
  private readonly exposeErrors: boolean;
  private readonly getContext?: CriticalPathRouterOptions['getContext'];
  private readonly requireAuth: boolean;
  private readonly maxBodyBytes: number;
  private readonly basePath?: string;
  private readonly cors: CorsOptions | false;

  constructor(configOrEngine?: CriticalPathConfig | CriticalPathEngine, options: CriticalPathRouterOptions = {}) {
    if (configOrEngine instanceof CriticalPathEngine) {
      this.engine = configOrEngine;
    } else {
      this.engine = new CriticalPathEngine(configOrEngine);
    }
    this.onError = options.onError;
    this.exposeErrors = options.exposeErrors ?? isDevelopment();
    this.getContext = options.getContext;
    this.requireAuth = options.requireAuth ?? false;
    this.maxBodyBytes = options.maxBodyBytes ?? 10 * 1024 * 1024;
    this.basePath = options.basePath ? '/' + options.basePath.replace(/^\/+|\/+$/g, '') : undefined;
    this.cors = options.cors ?? false;
    if (this.cors && this.cors.origins === '*' && this.cors.credentials) {
      throw new Error('CORS credentials cannot be combined with origins "*"; list the allowed origins instead.');
    }
  }

  /**
   * Handles a request. Adapters that resolve identity from something other than the `Request`
   * (e.g. SvelteKit `locals`) pass `init.getContext`, which replaces the router's `getContext`
   * for this request.
   */
  async handleRequest(request: Request, init: RequestInitOptions = {}): Promise<Response> {
    const response = await this.dispatch(request, init);
    return this.applyCors(request, response);
  }

  /** Returns the path after the mount point, or `null` when the request is outside `basePath`. */
  private resolveSubpath(pathname: string): string | null {
    if (this.basePath) {
      if (pathname !== this.basePath && !pathname.startsWith(this.basePath + '/')) return null;
      return pathname.slice(this.basePath.length).replace(/^\/+/, '');
    }
    // Extract subpath after /critical-path/ or /api/critical-path/
    return pathname.replace(/^.*?\/critical-path\/?/, '').replace(/^\/+/, '');
  }

  private applyCors(request: Request, response: Response): Response {
    if (!this.cors) return response;

    const origin = request.headers.get('Origin');
    let allowOrigin: string | undefined;
    if (this.cors.origins === '*') {
      allowOrigin = '*';
    } else if (origin && this.cors.origins.includes(origin)) {
      allowOrigin = origin;
    }

    // Copy so headers are mutable even if a hook returned a Response with immutable headers.
    const result = new Response(response.body, response);
    if (this.cors.origins !== '*') result.headers.append('Vary', 'Origin');
    if (!allowOrigin) return result;

    result.headers.set('Access-Control-Allow-Origin', allowOrigin);
    result.headers.set('Access-Control-Allow-Methods', CORS_ALLOW_METHODS);
    result.headers.set('Access-Control-Allow-Headers', (this.cors.allowHeaders ?? DEFAULT_CORS_ALLOW_HEADERS).join(', '));
    if (this.cors.credentials) result.headers.set('Access-Control-Allow-Credentials', 'true');
    if (request.method.toUpperCase() === 'OPTIONS' && this.cors.maxAge !== undefined) {
      result.headers.set('Access-Control-Max-Age', String(this.cors.maxAge));
    }
    return result;
  }

  private async dispatch(request: Request, init: RequestInitOptions): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const method = request.method.toUpperCase();

    const subpath = this.resolveSubpath(pathname);
    if (subpath === null) {
      return this.jsonResponse({ error: `Route not found: ${method} ${pathname}` }, 404);
    }
    const segments = subpath.split('/').filter(Boolean);

    // CORS preflight (browsers send it without credentials, so it is answered before auth)
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204 });
    }

    let context: RequestContext | null | undefined;
    try {
      const resolve = init.getContext ?? this.getContext;
      context = resolve ? await resolve(request) : undefined;
    } catch (err) {
      return this.errorResponse(err, request);
    }
    if (this.requireAuth && !context?.userId) {
      return this.jsonResponse({ error: 'Authentication required' }, 401);
    }
    // Every request runs as an actor, so authorship never comes from request bodies.
    const engine = this.engine.withActor(
      context?.userId
        ? {
            userId: context.userId,
            username: context.userName,
            actorType: context.actorType,
            tenantId: context.tenantId,
            roles: context.roles
          }
        : { ...ANONYMOUS_ACTOR, tenantId: context?.tenantId }
    );

    try {
      // Plugin init (and seeding) must finish before any request is served.
      await this.engine.ready;
      const pluginContext = { engine, context: context ?? undefined, url };
      const handle = async (): Promise<Response> => {
        const matched = this.matchPluginRoute(method, segments);
        if (matched) return matched.route.handler(request, { ...pluginContext, params: matched.params });
        return this.builtInRoutes(request, { url, pathname, method, subpath, segments, engine, context });
      };
      // Plugin middleware wraps routing, in registration order (first registered runs outermost).
      const chain = this.engine.plugins
        .getMiddleware()
        .reduceRight<() => Promise<Response>>(
          (next, middleware) => async () => middleware(request, pluginContext, next),
          handle
        );
      return await chain();
    } catch (err: unknown) {
      return this.errorResponse(err, request);
    }
  }

  private matchPluginRoute(
    method: string,
    segments: string[]
  ): { route: PluginRoute; params: Record<string, string> } | null {
    for (const route of this.engine.plugins.getRoutes()) {
      if (route.method !== method && !(route.method === 'PATCH' && method === 'PUT')) continue;
      const pattern = route.path.split('/').filter(Boolean);
      if (pattern.length !== segments.length) continue;
      const params: Record<string, string> = {};
      const matches = pattern.every((part, i) => {
        if (part.startsWith(':')) {
          params[part.slice(1)] = decodeURIComponent(segments[i]);
          return true;
        }
        return part === segments[i];
      });
      if (matches) return { route, params };
    }
    return null;
  }

  private async builtInRoutes(
    request: Request,
    { url, pathname, method, subpath, segments, engine, context }: {
      url: URL;
      pathname: string;
      method: string;
      subpath: string;
      segments: string[];
      engine: CriticalPathEngine;
      context: RequestContext | null | undefined;
    }
  ): Promise<Response> {
    // Only exact routes reach the handlers below, so an unknown sub-path (e.g. DELETE
    // /tasks/:id/anything) can never fall through to its parent resource's handler.
    const allowed = allowedMethods(segments);
    if (allowed.size === 0) return this.jsonResponse({ error: `Route not found: ${method} ${pathname}` }, 404);
    if (!allowed.has(method)) {
      const response = this.jsonResponse({ error: `Method ${method} not allowed for ${pathname}` }, 405);
      response.headers.set('Allow', [...allowed].sort().join(', '));
      return response;
    }

    // OpenAPI contract (behind the same auth as every other route)
    if (segments[0] === 'openapi.json' && segments.length === 1 && method === 'GET') {
      return this.jsonResponse(buildOpenApiDocument({ serverUrl: this.openApiServerUrl(url, subpath), pluginRoutes: this.engine.plugins.getRoutes() }));
    }

    // Webhooks API
    if (segments[0] === 'webhooks') {
      const webhookId = segments[1];
      if (!webhookId) {
        if (method === 'GET') {
          return this.jsonResponse({ webhooks: await engine.getWebhooks() });
        }
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CreateWebhookSchema);
          const { webhook, secret } = await engine.createWebhook(body);
          return this.jsonResponse({ webhook, secret }, 201);
        }
      } else {
        if (method === 'GET') {
          const webhook = await engine.getWebhook(webhookId);
          if (!webhook) return this.jsonResponse({ error: 'Webhook not found' }, 404);
          return this.jsonResponse({ webhook });
        }
        if (method === 'PATCH' || method === 'PUT') {
          const body = await this.readBody(request, schemas.UpdateWebhookSchema);
          const webhook = await engine.updateWebhook(webhookId, body);
          if (!webhook) return this.jsonResponse({ error: 'Webhook not found' }, 404);
          return this.jsonResponse({ webhook });
        }
        if (method === 'DELETE') {
          const deleted = await engine.deleteWebhook(webhookId);
          if (!deleted) return this.jsonResponse({ error: 'Not found' }, 404);
          return this.jsonResponse({ success: true });
        }
      }
    }

    // Workflows API
    if (segments[0] === 'workflows') {
      const workflowId = segments[1];
      if (!workflowId) {
        if (method === 'GET') {
          const workflows = await engine.getWorkflows();
          return this.jsonResponse({ workflows });
        }
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CreateWorkflowSchema);
          const workflow = await engine.createWorkflow(body);
          return this.jsonResponse({ workflow }, 201);
        }
      } else {
        if (method === 'GET') {
          const workflow = await engine.getWorkflow(workflowId);
          if (!workflow) return this.jsonResponse({ error: 'Workflow not found' }, 404);
          return this.jsonResponse({ workflow });
        }
        if (method === 'PATCH' || method === 'PUT') {
          const body = await this.readBody(request, schemas.UpdateWorkflowSchema);
          const updated = await engine.updateWorkflow(workflowId, body);
          if (!updated) return this.jsonResponse({ error: 'Workflow not found' }, 404);
          return this.jsonResponse({ workflow: updated });
        }
        if (method === 'DELETE') {
          const deleted = await engine.deleteWorkflow(workflowId);
          if (!deleted) return this.jsonResponse({ error: 'Not found' }, 404);
          return this.jsonResponse({ success: true });
        }
      }
    }

    // Projects API
    if (segments[0] === 'projects') {
      const projectId = segments[1];
      const subResource = segments[2];
      if (!projectId) {
        if (method === 'GET') {
          const projects = await engine.getProjects();
          return this.jsonResponse({ projects });
        }
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CreateProjectSchema);
          const project = await engine.createProject(body);
          return this.jsonResponse({ project }, 201);
        }
      } else if (subResource === 'critical-path') {
        if (method === 'GET') {
          const baselineId = url.searchParams.get('baselineId') || undefined;
          const analysis = await engine.calculateCriticalPath(projectId, { ...criticalPathQuery(url), baselineId });
          return this.jsonResponse({ analysis });
        }
      } else if (subResource === 'baselines' && segments.length === 3) {
        if (method === 'GET') {
          return this.jsonResponse({ baselines: await engine.getBaselines(projectId) });
        }
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CreateBaselineSchema);
          const baseline = await engine.createBaseline(projectId, body);
          return this.jsonResponse({ baseline }, 201);
        }
      } else if (subResource === 'ladder' || subResource === 'timeline-ladder') {
        if (method === 'GET') {
          const query = schemas.parsePayload(schemas.LadderQuerySchema, Object.fromEntries(url.searchParams));
          const ladder = await engine.getTimelineLadder(projectId, query);
          return this.jsonResponse({ ladder });
        }
      } else if (subResource === 'workload' || subResource === 'workload-distribution') {
        if (method === 'GET') {
          const query = schemas.parsePayload(schemas.WorkloadQuerySchema.omit({ projectId: true }), Object.fromEntries(url.searchParams));
          const workload = await engine.getWorkloadDistribution(projectId, query);
          return this.jsonResponse({ workload });
        }
      } else {
        if (method === 'GET') {
          const project = await engine.getProject(projectId);
          if (!project) return this.jsonResponse({ error: 'Project not found' }, 404);
          return this.jsonResponse({ project });
        }
        if (method === 'PATCH' || method === 'PUT') {
          const { statusMapping, ...updates } = await this.readBody(request, schemas.UpdateProjectSchema);
          const project = await engine.updateProject(projectId, updates, { statusMapping });
          if (!project) return this.jsonResponse({ error: 'Project not found' }, 404);
          return this.jsonResponse({ project });
        }
        if (method === 'DELETE') {
          const deleted = await engine.deleteProject(projectId);
          if (!deleted) return this.jsonResponse({ error: 'Not found' }, 404);
          return this.jsonResponse({ success: true });
        }
      }
    }

    // Tasks API & Task Sub-resources (Dependencies, Lifecycle State, Transitions)
    if (segments[0] === 'tasks') {
      const taskId = segments[1];
      const subResource = segments[2];

      if (!taskId) {
        if (method === 'GET') {
          const query = schemas.parsePayload(schemas.TaskListQuerySchema, Object.fromEntries(url.searchParams));
          const page = await engine.queryTasks(query);
          return this.jsonResponse({ tasks: page.items, nextCursor: page.nextCursor });
        }
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CreateTaskSchema);
          const task = await engine.createTask(body);
          return this.jsonResponse({ task }, 201);
        }
      } else if (subResource === 'comments') {
        if (method === 'GET') {
          const query = schemas.parsePayload(schemas.CommentListQuerySchema, Object.fromEntries(url.searchParams));
          const page = await engine.queryComments({ ...query, taskId });
          return this.jsonResponse({ comments: page.items, nextCursor: page.nextCursor });
        }
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CreateCommentSchema, { taskId });
          const comment = await engine.addComment(body);
          return this.jsonResponse({ comment }, 201);
        }
      } else if (subResource === 'attachments') {
        if (method === 'GET') {
          const attachments = await engine.getAttachments({ taskId });
          return this.jsonResponse({ attachments });
        }
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CreateAttachmentSchema, { taskId });
          const attachment = await engine.createAttachment(body);
          return this.jsonResponse({ attachment }, 201);
        }
      } else if (subResource === 'dependencies' && segments[3]) {
        if (method === 'DELETE') {
          // The dependency must involve this task (as dependent or upstream)
          const dependency = await engine.store.getDependency(segments[3]);
          const belongs = dependency && (dependency.taskId === taskId || dependency.dependsOnTaskId === taskId);
          if (!belongs || !(await engine.removeDependency(segments[3]))) {
            return this.jsonResponse({ error: 'Not found' }, 404);
          }
          return this.jsonResponse({ success: true });
        }
      } else if (subResource === 'dependencies') {
        if (method === 'GET') {
          const graph = await engine.getTaskDependencyGraph(taskId);
          return this.jsonResponse({ graph });
        }
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CreateDependencySchema);
          const dep = await engine.addDependency({
            taskId,
            dependsOnTaskId: body.dependsOnTaskId,
            type: body.type || 'blocking',
            ...(body.lagHours !== undefined ? { lagHours: body.lagHours } : {}),
            ...(body.customFields ? { customFields: body.customFields } : {})
          });
          return this.jsonResponse({ dependency: dep }, 201);
        }
      } else if (subResource === 'state' || subResource === 'lifecycle') {
        if (method === 'GET') {
          const state = await engine.getTaskLifecycleState(taskId);
          if (!state) return this.jsonResponse({ error: 'Task not found' }, 404);
          return this.jsonResponse({ state });
        }
      } else if (subResource === 'transitions' || subResource === 'allowed-transitions') {
        if (method === 'GET') {
          const allowedNextStatuses = await engine.getAllowedTaskTransitions(taskId);
          const allowedPreviousStatuses = await engine.getAllowedPreviousTaskTransitions(taskId);
          return this.jsonResponse({ allowedNextStatuses, allowedPreviousStatuses });
        }
      } else if (subResource === 'ladder') {
        if (method === 'GET') {
          const taskLadder = await engine.getTaskLadder(taskId);
          if (!taskLadder) return this.jsonResponse({ error: 'Task not found' }, 404);
          return this.jsonResponse({ taskLadder });
        }
      } else if (subResource === 'metrics') {
        if (method === 'GET') {
          const metrics = await engine.getTaskMetrics(taskId);
          if (!metrics) return this.jsonResponse({ error: 'Task not found' }, 404);
          return this.jsonResponse({ metrics });
        }
      } else if (subResource === 'progress-history') {
        if (method === 'GET') {
          const progressHistory = await engine.getTaskProgressHistory(taskId);
          if (!progressHistory) return this.jsonResponse({ error: 'Task not found' }, 404);
          return this.jsonResponse({ progressHistory });
        }
      } else {
        if (method === 'GET') {
          const task = await engine.getTask(taskId);
          if (!task) return this.jsonResponse({ error: 'Task not found' }, 404);
          return this.jsonResponse({ task });
        }
        if (method === 'PATCH' || method === 'PUT') {
          const body = await this.readBody(request, schemas.UpdateTaskSchema);
          const updated = await engine.updateTask(taskId, body);
          if (!updated) return this.jsonResponse({ error: 'Task not found' }, 404);
          return this.jsonResponse({ task: updated });
        }
        if (method === 'DELETE') {
          const subtasks = url.searchParams.get('subtasks');
          if (subtasks && subtasks !== 'delete' && subtasks !== 'detach') {
            return this.jsonResponse({ error: 'subtasks must be "delete" or "detach"' }, 400);
          }
          const deleted = await engine.deleteTask(taskId, { subtasks: (subtasks as 'delete' | 'detach' | null) ?? 'delete' });
          if (!deleted) return this.jsonResponse({ error: 'Not found' }, 404);
          return this.jsonResponse({ success: true });
        }
      }
    }

    // Teams API
    if (segments[0] === 'teams') {
      const teamId = segments[1];
      if (!teamId) {
        if (method === 'GET') {
          const teams = await engine.getTeams();
          return this.jsonResponse({ teams });
        }
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CreateTeamSchema);
          const team = await engine.createTeam(body);
          return this.jsonResponse({ team }, 201);
        }
      } else {
        if (method === 'GET') {
          const team = await engine.getTeam(teamId);
          if (!team) return this.jsonResponse({ error: 'Team not found' }, 404);
          return this.jsonResponse({ team });
        }
        if (method === 'PATCH' || method === 'PUT') {
          const body = await this.readBody(request, schemas.UpdateTeamSchema);
          const updated = await engine.updateTeam(teamId, body);
          if (!updated) return this.jsonResponse({ error: 'Team not found' }, 404);
          return this.jsonResponse({ team: updated });
        }
        if (method === 'DELETE') {
          const deleted = await engine.deleteTeam(teamId);
          if (!deleted) return this.jsonResponse({ error: 'Not found' }, 404);
          return this.jsonResponse({ success: true });
        }
      }
    }

    // Task Containers API
    if (segments[0] === 'containers') {
      const containerId = segments[1];
      if (!containerId) {
        if (method === 'GET') {
          const projectId = url.searchParams.get('projectId');
          if (!projectId) return this.jsonResponse({ error: 'projectId parameter required' }, 400);
          const containers = await engine.getContainers(projectId);
          return this.jsonResponse({ containers });
        }
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CreateContainerSchema);
          const container = await engine.createContainer(body);
          return this.jsonResponse({ container }, 201);
        }
      } else {
        if (method === 'GET') {
          const container = await engine.getContainer(containerId);
          if (!container) return this.jsonResponse({ error: 'Container not found' }, 404);
          return this.jsonResponse({ container });
        }
        if (method === 'PATCH' || method === 'PUT') {
          const body = await this.readBody(request, schemas.UpdateContainerSchema);
          const updated = await engine.updateContainer(containerId, body);
          if (!updated) return this.jsonResponse({ error: 'Container not found' }, 404);
          return this.jsonResponse({ container: updated });
        }
        if (method === 'DELETE') {
          const deleted = await engine.deleteContainer(containerId);
          if (!deleted) return this.jsonResponse({ error: 'Not found' }, 404);
          return this.jsonResponse({ success: true });
        }
      }
    }

    // Deliverables API
    if (segments[0] === 'deliverables') {
      const deliverableId = segments[1];
      if (!deliverableId) {
        if (method === 'GET') {
          const projectId = url.searchParams.get('projectId');
          if (!projectId) return this.jsonResponse({ error: 'projectId parameter required' }, 400);
          const deliverables = await engine.getDeliverables(projectId);
          return this.jsonResponse({ deliverables });
        }
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CreateDeliverableSchema);
          const deliverable = await engine.createDeliverable(body);
          return this.jsonResponse({ deliverable }, 201);
        }
      } else if (segments[2] === 'summary') {
        if (method === 'GET') {
          const summary = await engine.getDeliverableSummary(deliverableId);
          if (!summary) return this.jsonResponse({ error: 'Deliverable not found' }, 404);
          return this.jsonResponse({ summary });
        }
      } else {
        if (method === 'GET') {
          const deliverable = await engine.getDeliverable(deliverableId);
          if (!deliverable) return this.jsonResponse({ error: 'Deliverable not found' }, 404);
          return this.jsonResponse({ deliverable });
        }
        if (method === 'PATCH' || method === 'PUT') {
          const body = await this.readBody(request, schemas.UpdateDeliverableSchema);
          const updated = await engine.updateDeliverable(deliverableId, body);
          if (!updated) return this.jsonResponse({ error: 'Deliverable not found' }, 404);
          return this.jsonResponse({ deliverable: updated });
        }
        if (method === 'DELETE') {
          const deleted = await engine.deleteDeliverable(deliverableId);
          if (!deleted) return this.jsonResponse({ error: 'Not found' }, 404);
          return this.jsonResponse({ success: true });
        }
      }
    }

    // Iterations API
    if (segments[0] === 'iterations') {
      const iterationId = segments[1];
      if (!iterationId) {
        if (method === 'GET') {
          const projectId = url.searchParams.get('projectId');
          if (!projectId) return this.jsonResponse({ error: 'projectId parameter required' }, 400);
          const iterations = await engine.getIterations(projectId);
          return this.jsonResponse({ iterations });
        }
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CreateIterationSchema);
          const iteration = await engine.createIteration(body);
          return this.jsonResponse({ iteration }, 201);
        }
      } else {
        if (method === 'GET') {
          const iteration = await engine.getIteration(iterationId);
          if (!iteration) return this.jsonResponse({ error: 'Iteration not found' }, 404);
          return this.jsonResponse({ iteration });
        }
        if (method === 'PATCH' || method === 'PUT') {
          const body = await this.readBody(request, schemas.UpdateIterationSchema);
          const updated = await engine.updateIteration(iterationId, body);
          if (!updated) return this.jsonResponse({ error: 'Iteration not found' }, 404);
          return this.jsonResponse({ iteration: updated });
        }
        if (method === 'DELETE') {
          const deleted = await engine.deleteIteration(iterationId);
          if (!deleted) return this.jsonResponse({ error: 'Not found' }, 404);
          return this.jsonResponse({ success: true });
        }
      }
    }

    // Activities API
    if (segments[0] === 'activities') {
      if (method === 'GET') {
        const query = schemas.parsePayload(schemas.ActivityListQuerySchema, Object.fromEntries(url.searchParams));
        const page = await engine.queryActivities(query);
        return this.jsonResponse({ activities: page.items, nextCursor: page.nextCursor });
      }
    }

    // Comments API
    if (segments[0] === 'comments') {
      const commentId = segments[1];
      const subResource = segments[2];
      if (commentId && subResource === 'reactions') {
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CommentReactionSchema);
          const comment = await engine.addCommentReaction(commentId, body);
          if (!comment) return this.jsonResponse({ error: 'Comment not found' }, 404);
          return this.jsonResponse({ comment }, 200);
        }
        if (method === 'DELETE') {
          const emoji = url.searchParams.get('emoji');
          if (!emoji) {
            return this.jsonResponse({ error: 'emoji query parameter is required' }, 400);
          }
          const comment = await engine.removeCommentReaction(commentId, { emoji });
          if (!comment) return this.jsonResponse({ error: 'Comment not found' }, 404);
          return this.jsonResponse({ comment }, 200);
        }
      } else if (!commentId) {
        if (method === 'GET') {
          const { taskId, ...query } = schemas.parsePayload(schemas.CommentListQuerySchema, Object.fromEntries(url.searchParams));
          if (!taskId) return this.jsonResponse({ error: 'taskId parameter required' }, 400);
          const page = await engine.queryComments({ ...query, taskId });
          return this.jsonResponse({ comments: page.items, nextCursor: page.nextCursor });
        }
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CreateCommentSchema);
          const comment = await engine.addComment(body);
          return this.jsonResponse({ comment }, 201);
        }
      } else {
        if (method === 'GET') {
          const comment = await engine.getComment(commentId);
          if (!comment) return this.jsonResponse({ error: 'Comment not found' }, 404);
          return this.jsonResponse({ comment });
        }
        if (method === 'PATCH' || method === 'PUT') {
          const body = await this.readBody(request, schemas.UpdateCommentSchema);
          const updated = await engine.updateComment(commentId, body);
          if (!updated) return this.jsonResponse({ error: 'Comment not found' }, 404);
          return this.jsonResponse({ comment: updated });
        }
        if (method === 'DELETE') {
          const deleted = await engine.deleteComment(commentId);
          if (!deleted) return this.jsonResponse({ error: 'Not found' }, 404);
          return this.jsonResponse({ success: true });
        }
      }
    }

    // Attachments API
    if (segments[0] === 'attachments') {
      const attachmentId = segments[1];
      if (attachmentId === 'presign') {
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.PresignAttachmentSchema);
          const presigned = await engine.getPresignedAttachmentUploadUrl(body);
          return this.jsonResponse({ presigned });
        }
      } else if (attachmentId === 'upload') {
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.UploadAttachmentSchema);
          const attachment = await engine.uploadAttachmentFile(body);
          return this.jsonResponse({ attachment }, 201);
        }
      } else if (!attachmentId) {
        if (method === 'GET') {
          const taskId = url.searchParams.get('taskId') || undefined;
          const projectId = url.searchParams.get('projectId') || undefined;
          const commentId = url.searchParams.get('commentId') || undefined;
          const attachments = await engine.getAttachments({ taskId, projectId, commentId });
          return this.jsonResponse({ attachments });
        }
        if (method === 'POST') {
          const body = await this.readBody(request, schemas.CreateAttachmentSchema);
          const attachment = await engine.createAttachment(body);
          return this.jsonResponse({ attachment }, 201);
        }
      } else if (segments.length === 3 && segments[2] === 'content') {
        if (method === 'GET') {
          const maxBytesRaw = url.searchParams.get('maxBytes');
          let maxBytes: number | undefined;
          if (maxBytesRaw !== null) {
            const parsed = Number(maxBytesRaw);
            if (!Number.isInteger(parsed) || parsed <= 0) {
              return this.jsonResponse({ error: 'maxBytes must be a positive integer' }, 400);
            }
            maxBytes = parsed;
          }
          const result = await engine.readAttachmentBytes(attachmentId, maxBytes !== undefined ? { maxBytes } : undefined);
          return new Response(new Uint8Array(result.data), {
            status: 200,
            headers: {
              'Content-Type': contentTypeHeader(result.mimeType),
              'Content-Length': String(result.sizeBytes),
              'X-Content-Type-Options': 'nosniff',
              // Files are user content served from the app's own origin: a page or SVG must not run there.
              'Content-Security-Policy': "default-src 'none'; sandbox",
              'Content-Disposition': contentDispositionHeader(result.mimeType, result.filename)
            }
          });
        }
      } else {
        if (method === 'GET') {
          const attachment = await engine.getAttachment(attachmentId);
          if (!attachment) return this.jsonResponse({ error: 'Attachment not found' }, 404);
          return this.jsonResponse({ attachment });
        }
        if (method === 'DELETE') {
          const deleted = await engine.deleteAttachment(attachmentId);
          if (!deleted) return this.jsonResponse({ error: 'Not found' }, 404);
          return this.jsonResponse({ success: true });
        }
      }
    }

    // Time Tracking API
    if (segments[0] === 'baselines' && segments.length === 2) {
      if (method === 'GET') {
        const baseline = await engine.getBaseline(segments[1]);
        return baseline ? this.jsonResponse({ baseline }) : this.jsonResponse({ error: 'Baseline not found' }, 404);
      }
      if (method === 'DELETE') {
        const deleted = await engine.deleteBaseline(segments[1]);
        return deleted ? this.jsonResponse({ success: true }) : this.jsonResponse({ error: 'Baseline not found' }, 404);
      }
    }

    if (segments[0] === 'time-entries' && segments.length === 2) {
      const entryId = segments[1];
      if (method === 'GET') {
        const entry = await engine.getTimeEntry(entryId);
        return entry ? this.jsonResponse({ timeEntry: entry }) : this.jsonResponse({ error: 'Time entry not found' }, 404);
      }
      if (method === 'PATCH') {
        const updates = await this.readBody(request, schemas.UpdateTimeEntrySchema);
        const entry = await engine.updateTimeEntry(entryId, updates);
        return entry ? this.jsonResponse({ timeEntry: entry }) : this.jsonResponse({ error: 'Time entry not found' }, 404);
      }
      if (method === 'DELETE') {
        const deleted = await engine.deleteTimeEntry(entryId);
        return deleted ? this.jsonResponse({ success: true }) : this.jsonResponse({ error: 'Time entry not found' }, 404);
      }
    }

    if (segments[0] === 'time-entries' && segments.length === 1) {
      if (method === 'GET') {
        const taskId = url.searchParams.get('taskId');
        if (!taskId) return this.jsonResponse({ error: 'taskId parameter required' }, 400);
        const entries = await engine.getTimeEntries(taskId);
        return this.jsonResponse({ timeEntries: entries });
      }
      if (method === 'POST') {
        const body = await this.readBody(request, schemas.LogTimeSchema);
        const entry = await engine.logTime(body);
        return this.jsonResponse({ timeEntry: entry }, 201);
      }
    }

    // Critical path across projects
    if (segments[0] === 'portfolio' && segments[1] === 'critical-path' && segments.length === 2 && method === 'GET') {
      const list = (name: string) => url.searchParams.get(name)?.split(',').map((v) => v.trim()).filter(Boolean);
      const hidden = url.searchParams.get('includeHiddenWork');
      if (hidden !== null && hidden !== 'true' && hidden !== 'false') {
        throw new ValidationError('includeHiddenWork must be "true" or "false".');
      }
      const portfolio = await engine.calculatePortfolioCriticalPath({
        ...criticalPathQuery(url),
        projectIds: list('projectIds'),
        projectOrder: list('projectOrder'),
        includeHiddenWork: hidden === 'true'
      });
      return this.jsonResponse({ portfolio });
    }

    // Workload & Capacity API
    if (segments[0] === 'workload') {
      if (method === 'GET') {
        const { projectId, ...query } = schemas.parsePayload(schemas.WorkloadQuerySchema, Object.fromEntries(url.searchParams));
        const workload = await engine.getWorkloadDistribution(projectId, query);
        return this.jsonResponse({ workload });
      }
    }

    // Agent Status / Telemetry API
    if (segments[0] === 'status') {
      if (method === 'POST') {
        const body = await this.readBody(request, schemas.ReportAgentStatusSchema);
        await engine.reportAgentStatus(body);
        return this.jsonResponse({ success: true, status: body.status, timestamp: Date.now() });
      }
    }

    return this.jsonResponse({ error: `Route not found: ${method} ${pathname}` }, 404);
  }

  /**
   * Reads and validates a JSON body. `overrides` (e.g. a `taskId` from the URL) are applied before
   * validation so path parameters always win over body fields.
   */
  private async readBody<S extends { safeParse(data: unknown): unknown }>(
    request: Request,
    schema: S,
    overrides: Record<string, unknown> = {}
  ): Promise<S extends { _zod: { output: infer O } } ? O : S extends { _output: infer O } ? O : never> {
    const raw = await this.readJson(request);
    const body = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return schemas.parsePayload(schema as any, { ...body, ...overrides });
  }

  /** The API root as seen by this request, e.g. `https://host/api/critical-path`. */
  private openApiServerUrl(url: URL, subpath: string): string {
    const root = url.pathname.slice(0, url.pathname.length - subpath.length).replace(/\/+$/, '');
    return `${url.origin}${root}`;
  }

  /**
   * Reads a JSON body, stopping as soon as it exceeds `maxBodyBytes`. Non-empty bodies must be
   * declared as JSON: browsers can send cross-site form posts as text/plain or form data without a
   * preflight, so accepting those would let other sites act with a user's cookies.
   */
  private async readJson(request: Request): Promise<any> {
    const declared = Number(request.headers.get('Content-Length'));
    if (Number.isFinite(declared) && declared > this.maxBodyBytes) throw new PayloadTooLargeError(this.maxBodyBytes);

    let text = '';
    if (request.body) {
      const reader = request.body.getReader();
      const decoder = new TextDecoder();
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > this.maxBodyBytes) {
          await reader.cancel();
          throw new PayloadTooLargeError(this.maxBodyBytes);
        }
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    }
    const type = (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
    if (text.trim() && type !== 'application/json' && !type.endsWith('+json')) {
      throw new UnsupportedMediaTypeError();
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new BadRequestError('Request body must be valid JSON.');
    }
  }

  private async errorResponse(err: unknown, request: Request): Promise<Response> {
    const name = err && typeof err === 'object' && 'name' in err ? (err as Error).name : undefined;
    const e = err as Record<string, any>;

    switch (name) {
      case 'BadRequestError':
      case 'AttachmentValidationError':
        return this.jsonResponse({ error: e.message }, 400);
      case 'ValidationError':
        return this.jsonResponse(e.issues ? { error: e.message, issues: e.issues } : { error: e.message }, 400);
      case 'WorkflowValidationError':
        return this.jsonResponse({ error: e.message, fromStatus: e.fromStatus, toStatus: e.toStatus }, 400);
      case 'CustomFieldValidationError':
        return this.jsonResponse({ error: e.message, fieldKey: e.fieldKey }, 400);
      case 'CircularDependencyError':
        return this.jsonResponse({ error: e.message, cyclePath: e.cyclePath }, 409);
      case 'ConflictError':
        return this.jsonResponse({ error: e.message }, 409);
      case 'NotFoundError':
        return this.jsonResponse({ error: e.message }, 404);
      case 'PayloadTooLargeError':
        return this.jsonResponse({ error: e.message }, 413);
      case 'UnsupportedMediaTypeError':
        return this.jsonResponse({ error: e.message }, 415);
      case 'ForbiddenError':
        return this.jsonResponse({ error: e.message }, 403);
    }

    // Unexpected errors may carry internals (SQL, URLs, config details), so they are only
    // exposed to callers when explicitly enabled.
    if (this.onError) {
      try {
        const custom = await this.onError(err, request);
        if (custom instanceof Response) return custom;
      } catch (hookErr) {
        console.error('[CriticalPathRouter] onError hook threw:', hookErr);
      }
    } else {
      console.error('[CriticalPathRouter] Unhandled error:', err);
    }

    const message = this.exposeErrors && err instanceof Error ? err.message : 'Internal Server Error';
    return this.jsonResponse({ error: message }, 500);
  }

  private jsonResponse(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
      status,
      headers: {
        'Content-Type': 'application/json'
      }
    });
  }
}

/** `calendars`, `levelResources` and `levelingPriority` query parameters for critical path routes. */
function criticalPathQuery(url: URL) {
  const calendars = (url.searchParams.get('calendars') || undefined) as 'project' | 'assignee' | undefined;
  const level = url.searchParams.get('levelResources');
  if (level !== null && level !== 'true' && level !== 'false') {
    throw new ValidationError('levelResources must be "true" or "false".');
  }
  const levelingPriority = (url.searchParams.get('levelingPriority') || undefined) as LevelingPriority | undefined;
  const effort = (url.searchParams.get('effort') || undefined) as 'estimate' | 'remaining' | undefined;
  const defaultEstimate = url.searchParams.get('defaultEstimateHours');
  const defaultEstimateHours = defaultEstimate !== null ? Number(defaultEstimate) : undefined;
  if (defaultEstimate !== null && (defaultEstimate.trim() === '' || !(Number.isFinite(defaultEstimateHours) && defaultEstimateHours! >= 0))) {
    throw new ValidationError('defaultEstimateHours must be a number of hours, 0 or more.');
  }
  return { calendars, ...(level !== null ? { levelResources: level === 'true' } : {}), levelingPriority, effort, defaultEstimateHours };
}
