import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CriticalPathEngine, InMemoryStore, createRolePolicy } from '@critical-path/core';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  ALL_TOOLS,
  TOOL_MAP,
  createCriticalPathMcpServer,
  registerWebMcpTools,
  ensureModelContextShim
} from './index.js';

describe('@critical-path/mcp', () => {
  let engine: CriticalPathEngine;

  beforeEach(() => {
    engine = new CriticalPathEngine({ store: new InMemoryStore() });
  });

  describe('Tool Definitions', () => {
    it('registers all core project management tools', () => {
      const toolNames = ALL_TOOLS.map((t) => t.name);
      expect(toolNames).toContain('list_projects');
      expect(toolNames).toContain('get_project');
      expect(toolNames).toContain('create_project');
      expect(toolNames).toContain('list_tasks');
      expect(toolNames).toContain('get_task');
      expect(toolNames).toContain('create_task');
      expect(toolNames).toContain('update_task');
      expect(toolNames).toContain('delete_task');
      expect(toolNames).toContain('list_deliverables');
      expect(toolNames).toContain('create_deliverable');
      expect(toolNames).toContain('list_comments');
      expect(toolNames).toContain('add_comment');
      expect(toolNames).toContain('calculate_critical_path');
      expect(toolNames).toContain('calculate_portfolio_critical_path');
      expect(toolNames).toContain('get_timeline_ladder');
      expect(toolNames).toContain('get_task_ladder');
      expect(toolNames).toContain('get_workload_distribution');
    });

    it('executes project and task workflows through tool definitions', async () => {
      // 1. Create project
      const createProjTool = TOOL_MAP.get('create_project')!;
      const project = await createProjTool.execute(
        { name: 'Core Engine Dev', key: 'CED' },
        engine
      );
      expect(project.id).toBeDefined();
      expect(project.name).toBe('Core Engine Dev');

      // 2. List projects
      const listProjTool = TOOL_MAP.get('list_projects')!;
      const { projects } = await listProjTool.execute({}, engine);
      expect(projects).toHaveLength(1);
      expect(projects[0].id).toBe(project.id);

      // 3. Create task
      const createTaskTool = TOOL_MAP.get('create_task')!;
      const task = await createTaskTool.execute(
        {
          projectId: project.id,
          title: 'Implement WebMCP Spec',
          priority: 'urgent',
          tags: ['agent', 'mcp']
        },
        engine
      );
      expect(task.id).toBeDefined();
      expect(task.title).toBe('Implement WebMCP Spec');
      expect(task.priority).toBe('urgent');

      // 4. Update task
      const updateTaskTool = TOOL_MAP.get('update_task')!;
      const updated = await updateTaskTool.execute(
        {
          id: task.id,
          status: 'in_progress',
          estimatedHours: 5
        },
        engine
      );
      expect(updated.status).toBe('in_progress');
      expect(updated.estimatedHours).toBe(5);

      // 5. Add comment
      const addCommentTool = TOOL_MAP.get('add_comment')!;
      const comment = await addCommentTool.execute(
        {
          taskId: task.id,
          content: 'Started drafting the WebMCP handler',
          authorId: 'agent-1'
        },
        engine
      );
      expect(comment.content).toBe('Started drafting the WebMCP handler');

      // 6. List tasks with filter
      const listTasksTool = TOOL_MAP.get('list_tasks')!;
      const filtered = await listTasksTool.execute(
        { projectId: project.id, status: 'in_progress' },
        engine
      );
      expect(filtered.tasks).toHaveLength(1);
      expect(filtered.nextCursor).toBeUndefined();

      // 7. Delete task
      const deleteTaskTool = TOOL_MAP.get('delete_task')!;
      const delRes = await deleteTaskTool.execute({ id: task.id }, engine);
      expect(delRes.success).toBe(true);

      const afterDelete = await listTasksTool.execute({ projectId: project.id }, engine);
      expect(afterDelete.tasks).toHaveLength(0);
    });

    it('calculates critical path and returns timeline ladder via MCP tools', async () => {
      const createProjTool = TOOL_MAP.get('create_project')!;
      const project = await createProjTool.execute({ name: 'Timeline Ladder MCP', key: 'TLM' }, engine);

      const createTaskTool = TOOL_MAP.get('create_task')!;
      const t1 = await createTaskTool.execute({
        projectId: project.id,
        title: 'Step 1: Prototype',
        status: 'done',
        estimatedHours: 4
      }, engine);

      const t2 = await createTaskTool.execute({
        projectId: project.id,
        title: 'Step 2: Polish',
        status: 'in_progress',
        estimatedHours: 6
      }, engine);

      await engine.addDependency({
        taskId: t2.id,
        dependsOnTaskId: t1.id,
        type: 'blocking'
      });

      // 1. calculate_critical_path tool
      const cpmTool = TOOL_MAP.get('calculate_critical_path')!;
      const cpmResult = await cpmTool.execute({ projectId: project.id }, engine);
      // The done 4h task takes no time; the in-progress 6h task remains
      expect(cpmResult.totalDurationHours).toBe(6);
      expect(cpmResult.criticalTaskIds).toEqual([t1.id, t2.id]);
      expect(cpmResult.projectStartDate).toBeUndefined();
      // Assignee calendars work in dates, so they anchor on a start date (today here)
      const byAssignee = await cpmTool.execute({ projectId: project.id, calendars: 'assignee' }, engine);
      expect(byAssignee.projectStartDate).toBeDefined();
      expect(byAssignee.totalDurationHours).toBe(6);
      const leveled = await cpmTool.execute({ projectId: project.id, calendars: 'assignee', levelResources: true }, engine);
      expect(leveled.leveled).toBe(true);
      const portfolio = await TOOL_MAP.get('calculate_portfolio_critical_path')!.execute({ projectIds: [project.id], calendars: 'assignee', levelResources: true }, engine);
      expect(portfolio.projects[0].projectId).toBe(project.id);

      const scratch = await TOOL_MAP.get('create_project')!.execute({ name: 'Allocation', key: 'ALC' }, engine);
      const halfTime = await TOOL_MAP.get('create_task')!.execute({ projectId: scratch.id, title: 'Half', estimatedHours: 4, allocation: 0.5 }, engine);
      expect(halfTime.allocation).toBe(0.5);
      const updated = await TOOL_MAP.get('update_task')!.execute({ id: halfTime.id, allocation: 0.25 }, engine);
      expect(updated.allocation).toBe(0.25);
      const custom = await TOOL_MAP.get('create_task')!.execute({ projectId: scratch.id, title: 'Custom', customFields: { ref: 'X-1' } }, engine);
      expect(custom.customFields).toEqual({ ref: 'X-1' });
      const note = await TOOL_MAP.get('add_comment')!.execute({ taskId: custom.id, content: 'n', customFields: { ref: 'C-1' } }, engine);
      expect(note.customFields).toEqual({ ref: 'C-1' });

      // 2. get_timeline_ladder tool
      const ladderTool = TOOL_MAP.get('get_timeline_ladder')!;
      const ladderResult = await ladderTool.execute({ projectId: project.id, level: 'all' }, engine);
      expect(ladderResult.macro).toBeDefined();
      expect(ladderResult.macro.criticalPathDurationHours).toBe(6);
      expect(ladderResult.standard.tasks).toHaveLength(2);

      // 3. get_task_ladder tool
      const taskLadderTool = TOOL_MAP.get('get_task_ladder')!;
      const taskLadderResult = await taskLadderTool.execute({ taskId: t2.id }, engine);
      expect(taskLadderResult.taskId).toBe(t2.id);
      expect(taskLadderResult.standard.title).toBe('Step 2: Polish');
      expect(taskLadderResult.metrics).toBeDefined();

      // 4. get_task_metrics tool
      const taskMetricsTool = TOOL_MAP.get('get_task_metrics')!;
      const taskMetricsResult = await taskMetricsTool.execute({ taskId: t2.id }, engine);
      expect(taskMetricsResult.taskId).toBe(t2.id);
      expect(taskMetricsResult.realityDelta.estimatedHours).toBe(6);
      expect(taskMetricsResult.progress).toBeDefined();
      expect(taskMetricsResult.evm).toBeDefined();

      // 5. get_task_progress_history tool
      const taskHistoryTool = TOOL_MAP.get('get_task_progress_history')!;
      const taskHistoryResult = await taskHistoryTool.execute({ taskId: t2.id }, engine);
      expect(taskHistoryResult.taskId).toBe(t2.id);
      expect(taskHistoryResult.points.length).toBeGreaterThanOrEqual(1);

      // 6. get_workload_distribution tool
      const workloadTool = TOOL_MAP.get('get_workload_distribution')!;
      const workloadResult = await workloadTool.execute({ projectId: project.id, interval: 'week' }, engine);
      expect(workloadResult.projectId).toBe(project.id);
      expect(workloadResult.buckets.length).toBeGreaterThan(0);
      expect(workloadResult.totalHours).toBeGreaterThan(0);
    });

    it('get_project returns the resolved workflow and ordered statuses via engine and client targets', async () => {
      const workflow = await engine.createWorkflow({
        name: 'Custom Flow',
        statuses: [
          { key: 'triage', label: 'Triage', category: 'not_started' },
          { key: 'building', label: 'Building', category: 'in_progress' },
          { key: 'shipped', label: 'Shipped', category: 'completed' }
        ],
        transitions: [
          { fromStatusKey: 'triage', toStatusKey: 'building' },
          { fromStatusKey: 'building', toStatusKey: 'shipped' }
        ],
        defaultStatusKey: 'triage'
      });
      const project = await engine.createProject({
        name: 'Swash',
        key: 'SWA',
        workflowId: workflow.id
      });

      const getProjectTool = TOOL_MAP.get('get_project')!;
      const viaEngine = await getProjectTool.execute({ id: project.id }, engine);
      expect(viaEngine.workflowId).toBe(workflow.id);
      expect(viaEngine.workflow).toMatchObject({
        id: workflow.id,
        name: 'Custom Flow',
        defaultStatusKey: 'triage',
        statuses: [
          { key: 'triage', label: 'Triage', category: 'not_started' },
          { key: 'building', label: 'Building', category: 'in_progress' },
          { key: 'shipped', label: 'Shipped', category: 'completed' }
        ]
      });

      // Also verify client-like targets (which expose getProject + getWorkflow, not resolveProjectWorkflow)
      const clientTarget: any = {
        getProject: (id: string) => engine.getProject(id),
        getWorkflow: (id: string) => engine.getWorkflow(id),
        getWorkflows: () => engine.getWorkflows()
      };
      const viaClient = await getProjectTool.execute({ id: project.id }, clientTarget);
      expect(viaClient.workflow?.statuses.map((s: any) => s.key)).toEqual(['triage', 'building', 'shipped']);

      // Built-in workflowId fallback on client targets
      const builtInClientTarget: any = {
        getProject: async () => ({ id: 'proj-builtin', name: 'BuiltIn', workflowId: 'wf_software_default' }),
        getWorkflow: async () => null,
        getWorkflows: async () => []
      };
      const viaBuiltIn = await getProjectTool.execute({ id: 'proj-builtin' }, builtInClientTarget);
      expect(viaBuiltIn.workflow?.id).toBe('wf_software_default');
      expect(viaBuiltIn.workflow?.statuses.map((s: any) => s.key)).toContain('done');
    });

    it('update_task with an unknown status key returns an error listing the valid keys', async () => {
      const workflow = await engine.createWorkflow({
        name: 'Strict Flow',
        statuses: [
          { key: 'queued', label: 'Queued', category: 'not_started' },
          { key: 'active', label: 'Active', category: 'in_progress' },
          { key: 'finished', label: 'Finished', category: 'completed' }
        ],
        transitions: [{ fromStatusKey: '*', toStatusKey: 'finished' }],
        defaultStatusKey: 'queued'
      });
      const project = await engine.createProject({ name: 'Strict', workflowId: workflow.id });
      const task = await engine.createTask({ projectId: project.id, title: 'Ship it' });

      const server = createCriticalPathMcpServer({ engine });
      const client = new Client({ name: 'test-client', version: '1.0.0' });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

      const res = await client.callTool({
        name: 'update_task',
        arguments: { id: task.id, status: 'done' }
      });
      expect(res.isError).toBe(true);
      const text = (res.content as Array<{ text?: string }>)[0]?.text ?? '';
      expect(text).toContain('queued');
      expect(text).toContain('active');
      expect(text).toContain('finished');
    });
  });

  describe('Standard MCP Server Creation', () => {
    it('creates an MCP Server instance with capabilities', () => {
      const server = createCriticalPathMcpServer({
        engine,
        name: 'test-mcp-server',
        version: '1.0.0'
      });
      expect(server).toBeDefined();
    });

    it('throws if neither engine nor client is provided', () => {
      expect(() => createCriticalPathMcpServer({} as any)).toThrow(
        'Either engine or client must be provided'
      );
    });
    async function connect(options: Parameters<typeof createCriticalPathMcpServer>[0]) {
      const server = createCriticalPathMcpServer(options);
      const client = new Client({ name: 'test-client', version: '1.0.0' });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      return client;
    }

    it('refuses to call tools excluded by the tools option', async () => {
      const project = await engine.createProject({ name: 'Guarded', key: 'GRD' });
      const task = await engine.createTask({ projectId: project.id, title: 'Keep me' });
      const client = await connect({ engine, tools: ['list_tasks'] });

      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual(['list_tasks']);

      await expect(client.callTool({ name: 'delete_task', arguments: { id: task.id } })).rejects.toThrow(
        /not registered/
      );
      expect(await engine.getTask(task.id)).not.toBeNull();
    });

    it('validates tool arguments and rejects undeclared fields', async () => {
      const source = await engine.createProject({ name: 'Source', key: 'SRC' });
      const other = await engine.createProject({ name: 'Other', key: 'OTH' });
      const task = await engine.createTask({ projectId: source.id, title: 'Stay put' });
      const client = await connect({ engine });

      const invalid = await client.callTool({ name: 'get_task', arguments: { id: 42 } });
      expect(invalid.isError).toBe(true);
      expect((invalid.content as Array<{ text: string }>)[0].text).toContain('Invalid arguments');

      const undeclared = await client.callTool({
        name: 'update_task',
        arguments: { id: task.id, title: 'Renamed', projectId: other.id }
      });
      expect(undeclared.isError).toBe(true);
      expect((undeclared.content as Array<{ text: string }>)[0].text).toContain('projectId');
      const unchanged = await engine.getTask(task.id);
      expect(unchanged?.title).toBe('Stay put');
      expect(unchanged?.projectId).toBe(source.id);
    });

    it('attributes engine writes to the configured actor', async () => {
      const project = await engine.createProject({ name: 'Actors', key: 'ACT' });
      const task = await engine.createTask({ projectId: project.id, title: 'T' });

      const defaultClient = await connect({ engine });
      const first = await defaultClient.callTool({ name: 'add_comment', arguments: { taskId: task.id, content: 'hi' } });
      expect(JSON.parse((first.content as Array<{ text: string }>)[0].text).authorId).toBe('mcp-agent');

      const namedClient = await connect({ engine, actor: { userId: 'claude', actorType: 'agent' } });
      const second = await namedClient.callTool({ name: 'add_comment', arguments: { taskId: task.id, content: 'hi' } });
      expect(JSON.parse((second.content as Array<{ text: string }>)[0].text).authorId).toBe('claude');
    });

    it('marks destructive tools with MCP annotations', async () => {
      const client = await connect({ engine });
      const { tools } = await client.listTools();
      expect(tools.find((t) => t.name === 'delete_task')?.annotations?.destructiveHint).toBe(true);
      expect(tools.find((t) => t.name === 'list_tasks')?.annotations?.readOnlyHint).toBe(true);
    });
  });

  describe('WebMCP Client Layer', () => {
    let mockDoc: any;
    let mockWin: any;

    beforeEach(() => {
      mockDoc = {};
      mockWin = {};
    });

    it('creates a modelContext shim if document.modelContext is not natively present', () => {
      const shim = ensureModelContextShim(mockDoc);
      expect(shim).toBeDefined();
      expect(mockDoc.modelContext).toBe(shim);
      expect(typeof shim!.registerTool).toBe('function');
    });

    it('registers tools into modelContext and allows execution', async () => {
      const project = await engine.createProject({ name: 'WebMCP Test Project' });

      // Mock client that delegates to engine
      const mockClient: any = {
        getProjects: () => engine.getProjects(),
        getProject: (id: string) => engine.getProject(id),
        createProject: (d: any) => engine.createProject(d),
        getTasks: (pId?: string) => engine.getTasks(pId),
        getTask: (id: string) => engine.getTask(id),
        createTask: (d: any) => engine.createTask(d),
        updateTask: (id: string, u: any) => engine.updateTask(id, u),
        deleteTask: (id: string) => engine.deleteTask(id)
      };

      const handle = registerWebMcpTools({
        client: mockClient,
        projectId: project.id,
        document: mockDoc,
        window: mockWin
      });

      expect(handle.getRegisteredTools().length).toBeGreaterThan(0);
      expect(mockDoc.modelContext).toBeDefined();

      const registered = await mockDoc.modelContext.getTools();
      expect(registered.length).toBe(handle.getRegisteredTools().length);

      // Execute create_task via WebMCP modelContext, inheriting ambient projectId
      const createdTask = await mockDoc.modelContext.executeTool('create_task', {
        title: 'Task Created via WebMCP'
      });
      expect(createdTask.id).toBeDefined();
      expect(createdTask.projectId).toBe(project.id);
      expect(createdTask.title).toBe('Task Created via WebMCP');

      // Verify window fallback
      expect(mockWin.__CRITICAL_PATH_WEBMCP__).toBeDefined();
      expect(mockWin.__CRITICAL_PATH_WEBMCP__.projectId).toBe(project.id);

      // Cleanup
      handle.unregister();
      const afterUnregister = await mockDoc.modelContext.getTools();
      expect(afterUnregister).toHaveLength(0);
      expect(mockWin.__CRITICAL_PATH_WEBMCP__).toBeUndefined();
    });

    it('sends standard annotations and registers nothing for an aborted signal', async () => {
      const mockClient: any = { getTasks: () => Promise.resolve([]) };
      const handle = registerWebMcpTools({ client: mockClient, document: mockDoc, window: mockWin });
      const tools = handle.getRegisteredTools();
      expect(tools.find((t) => t.name === 'delete_task')?.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false
      });
      expect(tools.find((t) => t.name === 'list_tasks')?.annotations).toEqual({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      });
      handle.unregister();

      const controller = new AbortController();
      controller.abort();
      const none = registerWebMcpTools({ client: mockClient, signal: controller.signal, document: mockDoc, window: mockWin });
      expect(none.getRegisteredTools()).toHaveLength(0);
      expect(await mockDoc.modelContext.getTools()).toHaveLength(0);
    });

    it('creates tasks in the workflow default status and filters by parent', async () => {
      const engine = new CriticalPathEngine();
      const flow = await engine.createWorkflow({
        name: 'Open/closed',
        statuses: [
          { key: 'open', label: 'Open', category: 'not_started' },
          { key: 'closed', label: 'Closed', category: 'completed' }
        ],
        transitions: [{ id: 'close', name: 'Close', fromStatusKey: '*', toStatusKey: 'closed' }],
        defaultStatusKey: 'open'
      });
      const project = await engine.createProject({ name: 'Flow', workflowId: flow.id });
      const create = TOOL_MAP.get('create_task')!;
      const parent = await create.execute({ projectId: project.id, title: 'Parent' }, engine);
      expect(parent.status).toBe('open');
      await engine.createTask({ projectId: project.id, title: 'Child', parentId: parent.id });

      const list = TOOL_MAP.get('list_tasks')!;
      const children = await list.execute({ projectId: project.id, parentId: parent.id }, engine);
      expect(children.tasks.map((t: { title: string }) => t.title)).toEqual(['Child']);
      const topLevel = await list.execute({ projectId: project.id, parentId: 'none' }, engine);
      expect(topLevel.tasks.map((t: { title: string }) => t.title)).toEqual(['Parent']);
    });

    it('reports every settled tool call to onToolCall with status and duration', async () => {
      const failure = new Error('Backend unavailable');
      const mockClient: any = {
        queryTasks: () => Promise.resolve({ items: [{ id: 't1', projectId: 'proj-1', title: 'One', status: 'todo' }] }),
        getTask: () => Promise.reject(failure)
      };
      const events: any[] = [];
      const executed: string[] = [];
      const handle = registerWebMcpTools({
        client: mockClient,
        projectId: 'proj-1',
        document: mockDoc,
        window: mockWin,
        onToolCall: (event) => events.push(event),
        onToolExecuted: (name) => executed.push(name)
      });

      const listed = await mockDoc.modelContext.executeTool('list_tasks', {});
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ toolName: 'list_tasks', input: {}, status: 'success', projectId: 'proj-1', result: listed });
      expect(events[0].error).toBeUndefined();
      expect(events[0].durationMs).toBeGreaterThanOrEqual(0);

      await expect(mockDoc.modelContext.executeTool('get_task', { id: 't1' })).rejects.toThrow(/Backend unavailable/);
      expect(events).toHaveLength(2);
      expect(events[1]).toMatchObject({ toolName: 'get_task', input: { id: 't1' }, status: 'error', projectId: 'proj-1' });
      expect(events[1].error).toBeInstanceOf(Error);
      expect(events[1].error.message).toMatch(/Backend unavailable/);
      expect(events[1].result).toBeUndefined();
      expect(typeof events[1].durationMs).toBe('number');

      // onToolExecuted keeps its success-only contract.
      expect(executed).toEqual(['list_tasks']);
      handle.unregister();
    });

    it('never lets an onToolCall error change the tool result', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const mockClient: any = { queryTasks: () => Promise.resolve({ items: [] }) };
      const handle = registerWebMcpTools({
        client: mockClient,
        document: mockDoc,
        window: mockWin,
        onToolCall: () => {
          throw new Error('telemetry down');
        }
      });

      await expect(mockDoc.modelContext.executeTool('list_tasks', { projectId: 'p' })).resolves.toBeDefined();
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
      handle.unregister();
    });

    it('supports AbortSignal unregistration lifecycle', async () => {
      const controller = new AbortController();
      const mockClient: any = {
        getTasks: () => Promise.resolve([])
      };

      registerWebMcpTools({
        client: mockClient,
        signal: controller.signal,
        document: mockDoc,
        window: mockWin
      });

      let tools = await mockDoc.modelContext.getTools();
      expect(tools.length).toBeGreaterThan(0);

      controller.abort();

      tools = await mockDoc.modelContext.getTools();
      expect(tools).toHaveLength(0);
    });
  });

  describe('Task Attachments & Comment Attachment Indicators', () => {
    function createMemoryStorage() {
      const files = new Map<string, { data: Uint8Array; mimeType: string }>();
      return {
        async upload(input: { filename: string; data: Uint8Array | Buffer | string; mimeType?: string; pathPrefix?: string }) {
          const bytes =
            typeof input.data === 'string'
              ? new TextEncoder().encode(input.data)
              : input.data instanceof Uint8Array
                ? input.data
                : new Uint8Array(input.data);
          const storageKey = `${input.pathPrefix || 'uploads'}/${Date.now()}-${input.filename}`;
          const mimeType = input.mimeType || 'application/octet-stream';
          files.set(storageKey, { data: bytes, mimeType });
          return {
            storageKey,
            url: `memory://${storageKey}`,
            mimeType,
            sizeBytes: bytes.byteLength
          };
        },
        async download(storageKey: string) {
          const entry = files.get(storageKey);
          if (!entry) throw new Error(`Missing file ${storageKey}`);
          return entry.data;
        },
        async delete(storageKey: string) {
          return files.delete(storageKey);
        }
      };
    }

    it('adds, lists, and reads text and image attachments via MCP, and marks comments with attachments', async () => {
      const storage = createMemoryStorage();
      const eng = new CriticalPathEngine({ store: new InMemoryStore(), fileStorage: storage });
      const project = await eng.createProject({ name: 'Launch', key: 'JP' });
      const task = await eng.createTask({ projectId: project.id, title: 'JP-22 Signing' });
      const comment = await eng.addComment({ taskId: task.id, content: 'Summary only — see attached report.' });
      const plainComment = await eng.addComment({ taskId: task.id, content: 'Plain note.' });

      const server = createCriticalPathMcpServer({ engine: eng });
      const client = new Client({ name: 'test-client', version: '1.0.0' }, { capabilities: {} });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

      // 1. Add a Markdown report linked to the summary comment
      const reportBody = '# Full Signing Report\nLive iCloud testing passed with notarized build.';
      const addMdRes: any = await client.callTool({
        name: 'add_attachment',
        arguments: {
          taskId: task.id,
          commentId: comment.id,
          filename: 'report.md',
          data: reportBody
        }
      });
      expect(addMdRes.isError).toBeFalsy();
      const mdMeta = JSON.parse(addMdRes.content[0].text);
      expect(mdMeta.filename).toBe('report.md');
      expect(mdMeta.mimeType).toBe('text/markdown');
      expect(mdMeta.commentId).toBe(comment.id);

      // 2. Add a PNG render to the task
      const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
      const pngBase64 = Buffer.from(pngBytes).toString('base64');
      const addPngRes: any = await client.callTool({
        name: 'add_attachment',
        arguments: {
          taskId: task.id,
          filename: 'render.png',
          data: pngBase64
        }
      });
      expect(addPngRes.isError).toBeFalsy();
      const pngMeta = JSON.parse(addPngRes.content[0].text);
      expect(pngMeta.mimeType).toBe('image/png');

      // 3. list_attachments returns both with metadata
      const listRes: any = await client.callTool({
        name: 'list_attachments',
        arguments: { taskId: task.id }
      });
      const listed = JSON.parse(listRes.content[0].text).attachments;
      expect(listed).toHaveLength(2);
      expect(listed.map((a: any) => a.filename)).toEqual(['report.md', 'render.png']);

      // 4. list_comments marks the comment that has attachments
      const commentsRes: any = await client.callTool({
        name: 'list_comments',
        arguments: { taskId: task.id }
      });
      const comments = JSON.parse(commentsRes.content[0].text).comments;
      const byId = Object.fromEntries(comments.map((c: any) => [c.id, c]));
      expect(byId[comment.id].attachments).toEqual([
        { id: mdMeta.id, filename: 'report.md', mimeType: 'text/markdown', sizeBytes: reportBody.length }
      ]);
      expect(byId[plainComment.id].attachments).toBeUndefined();

      // 5. get_attachment returns full text for report.md
      const getMdRes: any = await client.callTool({
        name: 'get_attachment',
        arguments: { id: mdMeta.id }
      });
      const mdContent = JSON.parse(getMdRes.content[0].text);
      expect(mdContent.kind).toBe('text');
      expect(mdContent.text).toBe(reportBody);

      // 6. get_attachment returns an MCP image content block for render.png
      const getPngRes: any = await client.callTool({
        name: 'get_attachment',
        arguments: { id: pngMeta.id }
      });
      expect(getPngRes.content).toHaveLength(2);
      expect(getPngRes.content[1]).toEqual({
        type: 'image',
        data: pngBase64,
        mimeType: 'image/png'
      });

      // 7. get_attachment enforces maxBytes size limit
      const tooBigRes: any = await client.callTool({
        name: 'get_attachment',
        arguments: { id: mdMeta.id, maxBytes: 10 }
      });
      expect(tooBigRes.isError).toBe(true);
      expect(tooBigRes.content[0].text).toContain('limit');

      await client.close();
      await server.close();
    });

    it('refuses list_attachments, get_attachment, and add_attachment when caller lacks task access', async () => {
      const storage = createMemoryStorage();
      const store = new InMemoryStore();
      const ownerEng = new CriticalPathEngine({
        store,
        fileStorage: storage,
        authorize: createRolePolicy()
      });
      const ownerActor = { userId: 'owner-1', username: 'Owner', actorType: 'user' as const };
      const outsiderActor = { userId: 'outsider-1', username: 'Outsider', actorType: 'user' as const };
      const viewerActor = { userId: 'viewer-1', username: 'Viewer', actorType: 'user' as const };

      const scopedOwner = ownerEng.withActor(ownerActor);
      const project = await scopedOwner.createProject({
        name: 'Secret',
        key: 'SEC',
        members: [
          { userId: ownerActor.userId, role: 'admin' },
          { userId: viewerActor.userId, role: 'viewer' }
        ]
      });
      const task = await scopedOwner.createTask({ projectId: project.id, title: 'Private Task' });
      const att = await scopedOwner.uploadAttachmentFile({
        taskId: task.id,
        filename: 'secret.md',
        data: 'top secret',
        encoding: 'utf-8',
        mimeType: 'text/markdown'
      });

      // Outsider cannot read task, list attachments, get attachment, or add attachment
      const outsiderServer = createCriticalPathMcpServer({ engine: ownerEng, actor: outsiderActor });
      const outsiderClient = new Client({ name: 'outsider', version: '1.0.0' }, { capabilities: {} });
      const [c1, s1] = InMemoryTransport.createLinkedPair();
      await Promise.all([outsiderServer.connect(s1), outsiderClient.connect(c1)]);

      const listDenied: any = await outsiderClient.callTool({
        name: 'list_attachments',
        arguments: { taskId: task.id }
      });
      expect(listDenied.isError).toBe(true);

      const getDenied: any = await outsiderClient.callTool({
        name: 'get_attachment',
        arguments: { id: att.id }
      });
      expect(getDenied.isError).toBe(true);

      const addDenied: any = await outsiderClient.callTool({
        name: 'add_attachment',
        arguments: { taskId: task.id, filename: 'x.txt', data: 'nope' }
      });
      expect(addDenied.isError).toBe(true);

      await outsiderClient.close();
      await outsiderServer.close();

      // Viewer can read attachments, but cannot add_attachment (same permission as add_comment)
      const viewerServer = createCriticalPathMcpServer({ engine: ownerEng, actor: viewerActor });
      const viewerClient = new Client({ name: 'viewer', version: '1.0.0' }, { capabilities: {} });
      const [c2, s2] = InMemoryTransport.createLinkedPair();
      await Promise.all([viewerServer.connect(s2), viewerClient.connect(c2)]);

      const viewerList: any = await viewerClient.callTool({
        name: 'list_attachments',
        arguments: { taskId: task.id }
      });
      expect(viewerList.isError).toBeFalsy();
      expect(JSON.parse(viewerList.content[0].text).attachments).toHaveLength(1);

      const viewerAddComment: any = await viewerClient.callTool({
        name: 'add_comment',
        arguments: { taskId: task.id, content: 'hi' }
      });
      expect(viewerAddComment.isError).toBe(true);

      const viewerAddAtt: any = await viewerClient.callTool({
        name: 'add_attachment',
        arguments: { taskId: task.id, filename: 'note.txt', data: 'hi' }
      });
      expect(viewerAddAtt.isError).toBe(true);

      await viewerClient.close();
      await viewerServer.close();
    });
  });
});
