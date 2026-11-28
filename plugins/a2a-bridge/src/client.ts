import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Context } from '@whikol/sdk';
import { z } from 'zod';
import {
  AgentCardSchema,
  RemoteTaskSchema,
  RpcResponseSchema,
  SendResultSchema,
  textOf,
  type AgentCard,
  type RemoteTask,
} from './protocol.js';

export const A2A_TOOL_NAME = 'a2a_send_task';

const RemoteSchema = z
  .object({
    id: z.string().min(1),
    url: z
      .string()
      .url()
      .refine((value) => ['http:', 'https:'].includes(new URL(value).protocol), '仅支持 http/https'),
  })
  .strict();

export const A2AClientConfigSchema = z
  .object({
    // 模型只能选择这里列出的远端，不能自行提供 URL。
    remotes: z.array(RemoteSchema).min(1),
    timeoutMs: z.number().int().positive().max(600_000).default(60_000),
  })
  .strict()
  .superRefine(({ remotes }, ctx) => {
    const ids = new Set<string>();
    for (const [index, remote] of remotes.entries()) {
      if (ids.has(remote.id)) ctx.addIssue({ code: 'custom', path: ['remotes', index, 'id'], message: 'A2A 远端 ID 重复' });
      ids.add(remote.id);
    }
  });
export type A2AClientConfig = z.input<typeof A2AClientConfigSchema>;

export interface A2AResult {
  state: string;
  text: string;
  taskId?: string;
  contextId?: string;
}

export class A2ARpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(`A2A 远端错误 ${code}：${message}`);
  }
}

const pending = new Set(['submitted', 'working']);

export class A2AClient {
  private sequence = 0;

  constructor(
    private readonly baseUrl: string,
    private readonly options: { timeoutMs?: number; pollMs?: number; fetch?: typeof fetch } = {},
  ) {}

  async card(signal?: AbortSignal): Promise<AgentCard> {
    const response = await this.request(new URL('/.well-known/agent.json', this.baseUrl).href, { signal });
    if (!response.ok) throw new Error(`A2A Agent Card 请求失败：HTTP ${response.status}`);
    const card = AgentCardSchema.parse(await response.json());
    // 只接受与配置同源的 RPC 地址，防止远端 Card 把请求引向未授权的主机。
    if (new URL(card.url).origin !== new URL(this.baseUrl).origin)
      throw new Error('A2A Agent Card 的端点与配置来源不一致');
    return card;
  }

  async send(text: string, options: { contextId?: string; signal?: AbortSignal } = {}): Promise<A2AResult> {
    const timeout = AbortSignal.timeout(this.options.timeoutMs ?? 60_000);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const card = await this.card(signal);
    const message = {
      kind: 'message',
      messageId: randomUUID(),
      role: 'user',
      parts: [{ kind: 'text', text }],
      ...(options.contextId ? { contextId: options.contextId } : {}),
    };
    const reply = SendResultSchema.parse(
      await this.rpc(card.url, 'message/send', { message, configuration: { blocking: true } }, signal),
    );
    if (reply.kind === 'message') return { state: 'completed', text: textOf(reply.parts), contextId: reply.contextId };
    let task: RemoteTask = reply;
    // 远端可能忽略 blocking 直接返回中间态，此时轮询直到终态或超时。
    while (pending.has(task.status.state)) {
      await sleep(this.options.pollMs ?? 250, undefined, { signal });
      task = RemoteTaskSchema.parse(await this.rpc(card.url, 'tasks/get', { id: task.id }, signal));
    }
    const output = textOf(task.artifacts?.flatMap((artifact) => artifact.parts) ?? []);
    return {
      state: task.status.state,
      text: output || textOf(task.status.message?.parts ?? []),
      taskId: task.id,
      contextId: task.contextId,
    };
  }

  private async rpc(url: string, method: string, params: unknown, signal: AbortSignal): Promise<unknown> {
    const id = ++this.sequence;
    const response = await this.request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal,
    });
    if (!response.ok) throw new Error(`A2A 请求失败：HTTP ${response.status}`);
    const reply = RpcResponseSchema.parse(await response.json());
    if (reply.id !== id) throw new Error('A2A 响应 ID 不匹配');
    if (reply.error) throw new A2ARpcError(reply.error.code, reply.error.message);
    return reply.result;
  }

  private request(url: string, init: RequestInit) {
    const fetcher = this.options.fetch ?? fetch;
    // 禁止跟随重定向，否则已校验的来源可被 3xx 绕过。
    return fetcher(url, { ...init, redirect: 'error' });
  }
}

const ToolInputSchema = z.object({ agent: z.string(), text: z.string().min(1) }).strict();

export const a2aClientPlugin = {
  name: 'a2a-client',
  inject: ['toolRegistry'] as const,
  apply(ctx: Context, config: A2AClientConfig) {
    const { remotes, timeoutMs } = A2AClientConfigSchema.parse(config);
    const clients = new Map(remotes.map((remote) => [remote.id, new A2AClient(remote.url, { timeoutMs })]));
    const controller = new AbortController();
    ctx.effect(() => () => controller.abort());
    const unregister = ctx.toolRegistry.register(
      {
        name: A2A_TOOL_NAME,
        description: `向已配置的远程 A2A Agent 提交任务并返回结果。可用 Agent：${[...clients.keys()].join('、')}`,
        inputSchema: {
          type: 'object',
          properties: {
            agent: { type: 'string', enum: [...clients.keys()] },
            text: { type: 'string', description: '发送给远程 Agent 的任务说明' },
          },
          required: ['agent', 'text'],
          additionalProperties: false,
        },
      },
      async (input) => {
        const args = ToolInputSchema.safeParse(input);
        if (!args.success) return { content: '参数无效', isError: true };
        const client = clients.get(args.data.agent);
        if (!client) return { content: '远程 Agent 未授权', isError: true };
        try {
          const result = await client.send(args.data.text, { signal: controller.signal });
          if (result.state === 'completed') return { content: result.text };
          return { content: `远程任务状态：${result.state}${result.text ? `\n${result.text}` : ''}`, isError: true };
        } catch (error) {
          return { content: error instanceof Error ? error.message : String(error), isError: true };
        }
      },
    );
    ctx.effect(() => unregister);
  },
};
