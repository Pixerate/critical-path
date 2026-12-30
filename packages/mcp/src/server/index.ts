import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
  ErrorCode,
  McpError
} from '@modelcontextprotocol/sdk/types.js';
import type { Actor, CriticalPathEngine } from '@critical-path/core';
import type { CriticalPathClient } from '@critical-path/client';
import { selectTools, runTool, type BackendContext, type ToolsetName } from '../tools/definitions.js';
import { buildAgentInstructions } from '../tools/instructions.js';
import { SKILLS, getSkill } from '../skills/index.js';


/** Most tasks a resource or prompt puts into the model's context. */
const MAX_TASKS_IN_CONTEXT = 200;
export interface CriticalPathMcpServerOptions {
  engine?: CriticalPathEngine;
  client?: CriticalPathClient;
  name?: string;
  version?: string;
  /** Exact tool names to expose. Combined with `toolsets`; unknown names throw. */
  tools?: string[];
  /** Tool groups to expose (`core`, `collaboration`, `scheduling`, `analytics`, `guidance`). Default: all. */
  toolsets?: ToolsetName[];
  /** Expose only tools that change nothing. */
  readOnly?: boolean;
  /**
   * Identity that changes made through an `engine` are attributed to (activity log, comment
   * authors, ...). Defaults to `DEFAULT_MCP_ACTOR`. With a `client`, identity comes from the API's
   * authentication (e.g. the `Authorization` header passed to the client) instead.
   */
  actor?: Actor;
}

export const DEFAULT_MCP_ACTOR: Actor = Object.freeze({ userId: 'mcp-agent', username: 'MCP Agent', actorType: 'agent' });

export function createCriticalPathMcpServer(options: CriticalPathMcpServerOptions): Server {
  const target: BackendContext | undefined = options.engine
    ? options.engine.withActor(options.actor ?? DEFAULT_MCP_ACTOR)
    : options.client;
  if (!target) {
    throw new Error('Either engine or client must be provided to createCriticalPathMcpServer.');
  }

  const serverName = options.name || 'critical-path-mcp';
  const serverVersion = options.version || '0.1.0';

  const activeTools = selectTools({ tools: options.tools, toolsets: options.toolsets, readOnly: options.readOnly });
  const activeToolMap = new Map(activeTools.map((tool) => [tool.name, tool]));

  const server = new Server(
    {
      name: serverName,
      version: serverVersion
    },
    {
      capabilities: {
        tools: {},
        resources: {},
        prompts: {}
      },
      // Sent on connect; clients add it to the agent's context as orientation.
      instructions: buildAgentInstructions(activeTools)
    }
  );

  // 1. Tool Listing
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
      tools: activeTools.map((tool) => ({
        name: tool.name,
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        outputSchema: tool.outputSchema,
        annotations: { title: tool.title, ...tool.annotations }
      }))
    };
  });

  // 2. Tool Execution
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    // Look up only the tools this server exposes, so a filtered-out tool cannot be called by name.
    const tool = activeToolMap.get(name);

    if (!tool) {
      throw new McpError(ErrorCode.MethodNotFound, `Tool "${name}" is not registered on this MCP server.`);
    }

    try {
      // Plugin init and seeding must finish before tools touch the engine.
      if (options.engine) await options.engine.ready;
      const result = await runTool(tool, args, target);
      if (result && typeof result === 'object' && '_mcpImage' in result && (result as any)._mcpImage) {
        const { _mcpImage, ...structured } = result as Record<string, unknown> & {
          _mcpImage: { data: string; mimeType: string };
        };
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(structured, null, 2)
            },
            {
              type: 'image',
              data: _mcpImage.data,
              mimeType: _mcpImage.mimeType
            }
          ],
          structuredContent: structured
        };
      }
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2)
          }
        ],
        structuredContent: result
      };
    } catch (err: any) {
      return {
        content: [
          {
            type: 'text',
            text: `Error executing tool "${name}": ${err?.message || String(err)}`
          }
        ],
        isError: true
      };
    }
  });

  // 3. Resources Listing
  server.setRequestHandler(ListResourcesRequestSchema, async () => {
    return {
      resources: [
        {
          uri: 'criticalpath://projects',
          name: 'Critical Path Projects',
          mimeType: 'application/json',
          description: 'Live list of all projects managed by Critical Path'
        },
        {
          uri: 'criticalpath://tasks',
          name: 'Critical Path Tasks',
          mimeType: 'application/json',
          description: 'Live list of all tasks across projects'
        },
        ...SKILLS.map((skill) => ({
          uri: `criticalpath://skills/${skill.name}`,
          name: `Skill: ${skill.name}`,
          mimeType: 'text/markdown',
          description: skill.description
        }))
      ]
    };
  });

  // 4. Resource Reading
  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    if (options.engine) await options.engine.ready;
    const uri = request.params.uri;

    if (uri === 'criticalpath://projects') {
      const projects = await target.getProjects();
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(projects, null, 2)
          }
        ]
      };
    }

    if (uri === 'criticalpath://tasks') {
      // Bounded: a whole workspace would not fit a model's context. Use list_tasks to page.
      const page = await target.queryTasks({ limit: MAX_TASKS_IN_CONTEXT });
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(
              page.nextCursor ? { tasks: page.items, truncated: true, note: `First ${MAX_TASKS_IN_CONTEXT} tasks; use the list_tasks tool for more.` } : page.items,
              null,
              2
            )
          }
        ]
      };
    }

    const skillMatch = uri.match(/^criticalpath:\/\/skills\/([^/]+)$/);
    if (skillMatch) {
      const skill = getSkill(skillMatch[1]);
      if (!skill) {
        throw new McpError(ErrorCode.InvalidRequest, `Skill "${skillMatch[1]}" not found.`);
      }
      return { contents: [{ uri, mimeType: 'text/markdown', text: skill.content }] };
    }

    const taskMatch = uri.match(/^criticalpath:\/\/tasks\/([^/]+)$/);
    if (taskMatch) {
      const taskId = taskMatch[1];
      const task = await target.getTask(taskId);
      if (!task) {
        throw new McpError(ErrorCode.InvalidRequest, `Task with ID "${taskId}" not found.`);
      }
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(task, null, 2)
          }
        ]
      };
    }

    throw new McpError(ErrorCode.InvalidRequest, `Unknown resource URI: ${uri}`);
  });

  // 5. Prompts Listing
  server.setRequestHandler(ListPromptsRequestSchema, async () => {
    return {
      prompts: [
        {
          name: 'summarize_project',
          description: 'Analyze project health, open tasks, blockers, and recent deliverables.',
          arguments: [
            {
              name: 'projectId',
              description: 'The ID of the project to summarize',
              required: true
            }
          ]
        },
        {
          name: 'triage_task',
          description: 'Review a task description, suggest priority, labels, and workflow status.',
          arguments: [
            {
              name: 'taskId',
              description: 'The task ID to triage',
              required: true
            }
          ]
        }
      ]
    };
  });

  // 6. Prompts Retrieval
  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    if (options.engine) await options.engine.ready;
    const { name, arguments: args } = request.params;

    if (name === 'summarize_project') {
      const projectId = args?.projectId;
      if (!projectId) {
        throw new McpError(ErrorCode.InvalidParams, 'Argument "projectId" is required.');
      }
      const project = await target.getProject(projectId);
      const page = await target.queryTasks({ projectId, limit: MAX_TASKS_IN_CONTEXT });
      const tasks = page.items;
      const more = page.nextCursor ? ` (showing the first ${MAX_TASKS_IN_CONTEXT})` : '';

      return {
        description: `Project summary for ${project?.name || projectId}`,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `Please analyze the current status of project "${project?.name || projectId}".\n\nProject Info:\n${JSON.stringify(project, null, 2)}\n\nTasks (${tasks.length}${more}):\n${JSON.stringify(tasks, null, 2)}\n\nProvide an executive summary highlighting:\n1. Overall progress and completion rate\n2. Any high/urgent priority tasks needing immediate attention\n3. Recommendations for unblocking or advancing the sprint.`
            }
          }
        ]
      };
    }

    if (name === 'triage_task') {
      const taskId = args?.taskId;
      if (!taskId) {
        throw new McpError(ErrorCode.InvalidParams, 'Argument "taskId" is required.');
      }
      const task = await target.getTask(taskId);
      if (!task) {
        throw new McpError(ErrorCode.InvalidRequest, `Task "${taskId}" not found.`);
      }

      return {
        description: `Triage task "${task.title}"`,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `Please review and triage the following task:\n\n${JSON.stringify(task, null, 2)}\n\nSuggest:\n1. Appropriate priority level\n2. Relevant tags\n3. Estimated completion hours\n4. Clear acceptance criteria or missing details.`
            }
          }
        ]
      };
    }

    throw new McpError(ErrorCode.MethodNotFound, `Prompt "${name}" is not defined.`);
  });

  return server;
}

export async function startStdioServer(server: Server): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
