import { randomUUID } from 'node:crypto';
import { Service, type Context } from '@whikol/sdk';
import { z } from 'zod';
import {
  A2A_PROTOCOL_VERSION,
  AgentSkillSchema,
  GetParamsSchema,
  RpcErrorCode,
  RpcRequestSchema,
  SendParamsSchema,
  rpcError,
  textOf,
  type A2AMessage,
  type A2ATask,
  type AgentCard,
  type JsonRpcResponse,
  type TaskState,
} from './protocol.js';

export const A2AServerConfigSchema = z
  .object({
    // 远端任务以该本地角色执行，模型与提示词均来自角色而非请求方。
    agentId: z.string().min(1),
    // 代理可能重写 Host，只有管理员显式配置的公开地址可以写入发现卡片。
    publicEndpoint: z.string().url().refine(value => {
      if (!URL.canParse(value)) return false;
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
    }, '公开 RPC 地址须为不含凭据、查询参数和片段的 HTTP(S) URL').optional(),
    // 默认不向远端任务开放任何工具，引擎会再与自身白名单取交集。
    allowedTools: z.array(z.string().min(1)).default([]),
    name: z.string().min(1),
    description: z.string().min(1),
    version: z.string().min(1).default('0.1.0'),
    skills: z.array(AgentSkillSchema).min(1),
    maxTasks: z.number().int().positive().max(10_000).default(100),
  })
  .strict();
export type A2AServerConfig = z.input<typeof A2AServerConfigSchema>;

export type A2AExecutor = (input: {
  text: string;
  taskId: string;
  contextId: string;
  signal: AbortSignal;
}) => Promise<string>;

export type A2ATaskListener = (task: A2ATask) => void;

export class A2ACapacityError extends Error {
  constructor() {
    super('A2A 任务数量已达上限');
  }
}

declare module 'cordis' {
  interface Context {
    a2a: A2AService;
  }
}

export class A2AService extends Service {
  readonly config: z.output<typeof A2AServerConfigSchema>;
  private readonly tasks = new Map<string, A2ATask>();
  private readonly running = new Map<string, AbortController>();
  private readonly listeners = new Set<A2ATaskListener>();

  constructor(ctx: Context, config: A2AServerConfig) {
    super(ctx, 'a2a');
    this.config = A2AServerConfigSchema.parse(config);
    // 卸载后中止未完成任务，避免在已释放的上下文中继续调用模型。
    ctx.effect(() => () => {
      for (const controller of this.running.values()) controller.abort();
      this.running.clear();
      this.listeners.clear();
    });
  }

  card(endpoint: string): AgentCard {
    return {
      protocolVersion: A2A_PROTOCOL_VERSION,
      name: this.config.name,
      description: this.config.description,
      url: this.config.publicEndpoint ?? endpoint,
      version: this.config.version,
      preferredTransport: 'JSONRPC',
      capabilities: { streaming: false, pushNotifications: false, stateTransitionHistory: false },
      defaultInputModes: ['text/plain'],
      defaultOutputModes: ['text/plain'],
      skills: this.config.skills.map((skill) => ({ ...skill })),
    };
  }

  watch(listener: A2ATaskListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get(id: string, historyLength?: number): A2ATask | undefined {
    const task = this.tasks.get(id);
    if (!task) return undefined;
    const copy = structuredClone(task);
    if (historyLength !== undefined) copy.history = historyLength ? copy.history.slice(-historyLength) : [];
    return copy;
  }

  submit(message: A2AMessage, executor: A2AExecutor): { task: A2ATask; done: Promise<A2ATask> } {
    const id = randomUUID();
    const contextId = message.contextId ?? randomUUID();
    const task: A2ATask = {
      kind: 'task',
      id,
      contextId,
      status: { state: 'submitted', timestamp: new Date().toISOString() },
      history: [{ ...message, taskId: id, contextId }],
      artifacts: [],
    };
    this.store(task);
    const controller = new AbortController();
    this.running.set(id, controller);
    this.notify(task);
    const done = this.execute(task, executor, controller.signal).finally(() => this.running.delete(id));
    return { task: structuredClone(task), done };
  }

  async handle(body: unknown, executor: A2AExecutor): Promise<JsonRpcResponse> {
    const request = RpcRequestSchema.safeParse(body);
    if (!request.success) return rpcError(null, RpcErrorCode.InvalidRequest, 'Invalid Request');
    const { id, method, params } = request.data;
    if (method === 'message/send') {
      const input = SendParamsSchema.safeParse(params);
      if (!input.success) return rpcError(id, RpcErrorCode.InvalidParams, 'Invalid params');
      // 继续已有任务需要多轮上下文与权限复核，当前版本只接受新任务。
      if (input.data.message.taskId !== undefined)
        return rpcError(id, RpcErrorCode.UnsupportedOperation, '不支持继续已有任务');
      let submitted;
      try {
        submitted = this.submit(input.data.message, executor);
      } catch (error) {
        if (error instanceof A2ACapacityError) return rpcError(id, RpcErrorCode.CapacityExceeded, error.message);
        throw error;
      }
      const result = input.data.configuration?.blocking === false ? submitted.task : await submitted.done;
      return { jsonrpc: '2.0', id, result };
    }
    if (method === 'tasks/get') {
      const input = GetParamsSchema.safeParse(params);
      if (!input.success) return rpcError(id, RpcErrorCode.InvalidParams, 'Invalid params');
      const task = this.get(input.data.id, input.data.historyLength);
      if (!task) return rpcError(id, RpcErrorCode.TaskNotFound, 'Task not found');
      return { jsonrpc: '2.0', id, result: task };
    }
    return rpcError(id, RpcErrorCode.MethodNotFound, 'Method not found');
  }

  private store(task: A2ATask) {
    if (this.tasks.size >= this.config.maxTasks) {
      // 只淘汰最早的已结束任务，运行中的任务必须保持可查询。
      const idle = [...this.tasks.keys()].find((id) => !this.running.has(id));
      if (!idle) throw new A2ACapacityError();
      this.tasks.delete(idle);
    }
    this.tasks.set(task.id, task);
  }

  private async execute(task: A2ATask, executor: A2AExecutor, signal: AbortSignal): Promise<A2ATask> {
    // 让调用方先拿到 submitted 快照，状态才能按顺序被观察到。
    await Promise.resolve();
    this.update(task, 'working');
    try {
      const text = await executor({ text: textOf(task.history[0].parts), taskId: task.id, contextId: task.contextId, signal });
      const reply = this.reply(task, text);
      task.artifacts = [{ artifactId: randomUUID(), name: 'result', parts: [{ kind: 'text', text }] }];
      task.history.push(reply);
      this.update(task, 'completed', reply);
    } catch {
      // 内部错误可能含本机路径或模型服务细节，对远端只返回固定文案。
      this.update(task, 'failed', this.reply(task, '任务执行失败'));
    }
    return structuredClone(task);
  }

  private reply(task: A2ATask, text: string): A2AMessage {
    return {
      kind: 'message',
      messageId: randomUUID(),
      role: 'agent',
      parts: [{ kind: 'text', text }],
      taskId: task.id,
      contextId: task.contextId,
    };
  }

  private update(task: A2ATask, state: TaskState, message?: A2AMessage) {
    task.status = { state, timestamp: new Date().toISOString(), ...(message ? { message } : {}) };
    this.notify(task);
  }

  private notify(task: A2ATask) {
    for (const listener of this.listeners) listener(structuredClone(task));
  }
}
