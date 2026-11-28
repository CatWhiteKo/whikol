import { z } from 'zod';

export const A2A_PROTOCOL_VERSION = '0.2.5';

export type TaskState = 'submitted' | 'working' | 'completed' | 'failed';

export interface TextPart {
  kind: 'text';
  text: string;
}

export interface A2AMessage {
  kind: 'message';
  messageId: string;
  role: 'user' | 'agent';
  parts: TextPart[];
  taskId?: string;
  contextId?: string;
}

export interface A2ATask {
  kind: 'task';
  id: string;
  contextId: string;
  status: { state: TaskState; timestamp: string; message?: A2AMessage };
  history: A2AMessage[];
  artifacts: Array<{ artifactId: string; name?: string; parts: TextPart[] }>;
}

export const AgentSkillSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string(),
    tags: z.array(z.string()).default([]),
    examples: z.array(z.string()).optional(),
  })
  .strict();

// 远端 Card 可能带有本实现不使用的扩展字段，解析时保留而不是拒绝。
export const AgentCardSchema = z
  .object({
    protocolVersion: z.string().min(1),
    name: z.string().min(1),
    description: z.string(),
    url: z.string().url(),
    version: z.string().min(1),
    preferredTransport: z.string().optional(),
    capabilities: z
      .object({
        streaming: z.boolean().optional(),
        pushNotifications: z.boolean().optional(),
        stateTransitionHistory: z.boolean().optional(),
      })
      .passthrough(),
    defaultInputModes: z.array(z.string()),
    defaultOutputModes: z.array(z.string()),
    skills: z.array(
      z
        .object({ id: z.string(), name: z.string(), description: z.string(), tags: z.array(z.string()) })
        .passthrough(),
    ),
  })
  .passthrough();
export type AgentCard = z.infer<typeof AgentCardSchema>;

// 服务端只接收纯文本用户消息，文件与结构化数据需要另行设计权限边界。
export const InboundMessageSchema = z.object({
  kind: z.literal('message'),
  messageId: z.string().min(1).max(200),
  role: z.literal('user'),
  parts: z
    .array(z.object({ kind: z.literal('text'), text: z.string().max(100_000) }))
    .min(1)
    .max(32),
  taskId: z.string().optional(),
  contextId: z.string().min(1).max(200).optional(),
});

export const SendParamsSchema = z.object({
  message: InboundMessageSchema,
  configuration: z.object({ blocking: z.boolean().optional() }).passthrough().optional(),
});

export const GetParamsSchema = z.object({
  id: z.string().min(1),
  historyLength: z.number().int().nonnegative().optional(),
});

export const RpcRequestSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number(), z.null()]),
  method: z.string(),
  params: z.unknown().optional(),
});

const RemotePartSchema = z.object({ kind: z.string(), text: z.string().optional() }).passthrough();
const RemoteMessageSchema = z
  .object({
    kind: z.literal('message'),
    messageId: z.string(),
    role: z.string(),
    parts: z.array(RemotePartSchema),
    taskId: z.string().optional(),
    contextId: z.string().optional(),
  })
  .passthrough();
export const RemoteTaskSchema = z
  .object({
    kind: z.literal('task'),
    id: z.string().min(1),
    contextId: z.string(),
    status: z
      .object({ state: z.string(), timestamp: z.string().optional(), message: RemoteMessageSchema.optional() })
      .passthrough(),
    artifacts: z
      .array(z.object({ artifactId: z.string(), parts: z.array(RemotePartSchema) }).passthrough())
      .optional(),
  })
  .passthrough();
export type RemoteTask = z.infer<typeof RemoteTaskSchema>;
export const SendResultSchema = z.discriminatedUnion('kind', [RemoteTaskSchema, RemoteMessageSchema]);

export const RpcResponseSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number(), z.null()]),
  result: z.unknown().optional(),
  error: z.object({ code: z.number(), message: z.string() }).passthrough().optional(),
});

export type JsonRpcId = string | number | null;
export type JsonRpcResponse =
  | { jsonrpc: '2.0'; id: JsonRpcId; result: unknown }
  | { jsonrpc: '2.0'; id: JsonRpcId; error: { code: number; message: string } };

export const RpcErrorCode = {
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  TaskNotFound: -32001,
  UnsupportedOperation: -32004,
  CapacityExceeded: -32000,
} as const;

export function rpcError(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

export function textOf(parts: ReadonlyArray<{ kind: string; text?: unknown }>): string {
  return parts.flatMap((part) => (part.kind === 'text' && typeof part.text === 'string' ? [part.text] : [])).join('\n');
}
