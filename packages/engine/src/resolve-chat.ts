import { randomUUID } from 'node:crypto';
import { ChatRequestSchema, ContentPartSchema, type ChatSession } from '@whikol/core';
import { z } from 'zod';
import { hasBalancedToolMessages } from '@whikol/sdk';
import { NoRouteError, RouterStrategySchema } from '@whikol/plugin-router';
import type { WhikolKernel } from './kernel.js';

export const ordinaryChatRequestSchema = ChatRequestSchema.extend({
  messages: z.tuple([z.object({
    role: z.literal('user'),
    content: z.array(ContentPartSchema.refine(part => part.type === 'text' || part.type === 'image' &&
      (part.source.type === 'url' || Boolean(part.source.data.trim() && part.source.mediaType.trim())))).min(1)
      .refine(parts => parts.some(part => part.type === 'text' ? Boolean(part.text.trim()) : part.type === 'image' &&
        (part.source.type === 'url' || Boolean(part.source.data.trim() && part.source.mediaType.trim())))),
  }).strict()]),
}).strict();

export async function resolveChat(
  kernel: WhikolKernel,
  input: {
    providerId?: unknown;
    agentId?: unknown;
    conversationId?: unknown;
    strategy?: unknown;
    request?: unknown;
    regenerateFrom?: unknown;
    editFrom?: unknown;
  },
  engineTools: readonly string[] = [],
) {
  let submitted = input.request;
  let branchTitle: string | undefined;
  const source = input.regenerateFrom;
  const editing = input.editFrom !== undefined;
  const branching = editing || source !== undefined;
  if (!branching) {
    const ordinary = ordinaryChatRequestSchema.safeParse(submitted);
    if (!ordinary.success) return { ok: false, error: '普通聊天仅接受本轮一条文本或图片用户消息', status: 400 } as const;
    submitted = ordinary.data;
  }
  if (editing && source !== undefined) return { ok: false, error: '编辑与重新生成不能同时使用', status: 400 } as const;
  const edit = z.object({ messageId: z.string().min(1), content: z.array(ContentPartSchema).min(1) }).strict().safeParse(input.editFrom);
  if (editing && (!edit.success || edit.data.content.some(part => part.type !== 'text' && part.type !== 'image') ||
    !edit.data.content.some(part => part.type === 'image' || (part.type === 'text' && part.text.trim()))))
    return { ok: false, error: '编辑内容必须包含文本或图片', status: 400 } as const;
  const storage = kernel.ctx.storage;
  if (input.conversationId !== undefined && (typeof input.conversationId !== 'string' || !input.conversationId.trim()))
    return { ok: false, error: '会话 ID 无效', status: 400 } as const;
  if (input.conversationId !== undefined && !storage)
    return { ok: false, error: '续聊需要会话存储', status: 503 } as const;
  // 单次同步读事务确定分支快照边界，后续源会话删除不会改变已经复制的历史。
  const snapshot = typeof input.conversationId === 'string'
    ? storage?.snapshotConversation(input.conversationId) : undefined;
  const existing = snapshot?.conversation;
  if (!branching && typeof input.conversationId === 'string' && !existing)
    return { ok: false, error: '会话不存在', status: 404 } as const;
  // 已绑定会话及其分支统一从存储读取角色，客户端传入的 ID 只对新会话有效。
  const agentId = existing ? existing.agentId : input.agentId;
  if (agentId != null && typeof agentId !== 'string')
    return { ok: false, error: '角色 ID 无效', status: 400 } as const;
  const agent = typeof agentId === 'string' ? await storage?.getAgent(agentId) : undefined;
  if (agentId != null && !agent) return { ok: false, error: '角色不存在', status: 404 } as const;
  if (source !== undefined || editing) {
    const storage = kernel.ctx.storage;
    if (!storage) return { ok: false, error: '分支需要会话存储', status: 503 } as const;
    if (typeof input.conversationId !== 'string' || (!editing && typeof source !== 'string')) {
      return { ok: false, error: '需要原始会话与消息 ID', status: 400 } as const;
    }
    if (!snapshot) return { ok: false, error: '原始会话不存在', status: 404 } as const;
    const history = snapshot.messages;
    const target = history.findIndex(
      (message) => message.id === (editing && edit.success ? edit.data.messageId : source) && message.role === (editing ? 'user' : 'assistant'),
    );
    if (target < 0) return { ok: false, error: editing ? '会话中没有这条用户消息' : '会话中没有这条助手回复', status: 404 } as const;
    // 包含工具调用的答复从本轮用户提问重新开始，防止旧模型的执行结果混入新分支。
    let lastUser = editing ? target : target - 1;
    while (lastUser >= 0 && history[lastUser].role !== 'user') lastUser--;
    if (lastUser < 0) return { ok: false, error: '找不到原始提问', status: 422 } as const;
    const messages = editing && edit.success
      ? [...history.slice(0, lastUser), { role: 'user' as const, content: edit.data.content }]
      : history.slice(0, lastUser + 1);
    if (!hasBalancedToolMessages(messages)) return { ok: false, error: '原始历史含未配对工具调用', status: 409 } as const;
    submitted = {
      ...(typeof submitted === 'object' ? submitted : {}),
      messages,
    };
    branchTitle = existing?.title;
  }
  const parsed = ChatRequestSchema.safeParse(submitted);
  if (!parsed.success) return { ok: false, error: parsed.error.flatten(), status: 400 } as const;
  const request = parsed.data;
  const submittedMessages = request.messages;
  if (!branching && snapshot) {
    if (!hasBalancedToolMessages(snapshot.messages)) return { ok: false, error: '持久历史含未配对工具调用', status: 409 } as const;
    // 路由必须看实际历史的图片和工具协议；session 仍只持本轮输入，执行时在活动锁内重新读历史。
    request.messages = [...snapshot.messages, ...submittedMessages];
  }
  const conversationId =
    source === undefined && !editing && typeof input.conversationId === 'string'
      ? input.conversationId
      : randomUUID();
  let providerId = typeof input.providerId === 'string' ? input.providerId : '';
  if (agent) {
    request.systemPrompt = agent.systemPrompt;
    const requested = request.tools?.map((tool) => tool.name);
    // 名称与 schema 只能由引擎注册表提供，调用方可以进一步缩小权限。
    request.tools = kernel.ctx.toolRegistry.list(
      engineTools.filter(
        (name) => agent.allowedTools.includes(name) && (!requested || requested.includes(name)),
      ),
    );
    if (
      (!providerId || providerId === 'auto') &&
      !request.model &&
      agent.providerId &&
      agent.modelId
    ) {
      providerId = agent.providerId;
      request.model = agent.modelId;
      if (!kernel.ctx.providerManager.get(providerId)?.models.includes(request.model)) {
        return { ok: false, error: '角色默认模型未注册', status: 422 } as const;
      }
    }
  }
  let route;
  if (providerId === 'auto') {
    const strategy = RouterStrategySchema.optional().safeParse(input.strategy);
    if (!strategy.success) return { ok: false, error: '未知的路由策略', status: 400 } as const;
    try {
      route = kernel.ctx.router.select(request, strategy.data);
    } catch (error) {
      if (error instanceof NoRouteError)
        return { ok: false, error: error.message, status: 422 } as const;
      throw error;
    }
    // 在第一轮前锁定模型，工具返回后的续答必须使用相同的上下文和协议。
    providerId = route.providerId;
    request.model = route.modelId;
  }
  const provider = kernel.ctx.providerManager.get(providerId);
  if (!provider)
    return { ok: false, error: `Unknown provider: ${providerId}`, status: 404 } as const;
  const modelId = request.model ?? provider.models[0];
  if (!modelId || !provider.models.includes(modelId)) return { ok: false, error: '模型未注册', status: 422 } as const;
  if (!provider.capabilities.supportsVision && request.messages.some(message => message.content.some(part => part.type === 'image')))
    return { ok: false, error: '所选模型不支持图片', status: 422 } as const;
  request.model = modelId;
  const session: ChatSession = {
    id: randomUUID(),
    conversationId,
    providerId,
    modelId,
    request: { ...request, messages: branching ? request.messages : submittedMessages },
    historyMode: branching ? 'trusted-prefix' : 'ordinary',
    regenerateFrom: typeof source === 'string' ? source : undefined,
    editFrom: editing && edit.success ? edit.data.messageId : undefined,
    expectConversation: !!existing && !editing && source === undefined,
    branchTitle,
    agentId: agent?.id,
  };
  // 命中日志仅记录关联 ID 与模型选择，避免把用户消息或工具参数带进日志。
  if (route) kernel.logger.info({ sessionId: session.id, ...route }, 'router selection');
  return { ok: true, session, provider, route } as const;
}
