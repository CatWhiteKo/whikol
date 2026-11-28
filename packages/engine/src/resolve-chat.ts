import { randomUUID } from 'node:crypto';
import { ChatRequestSchema, type ChatSession } from '@whikol/core';
import { NoRouteError, RouterStrategySchema } from '@whikol/plugin-router';
import type { WhikolKernel } from './kernel.js';

export async function resolveChat(
  kernel: WhikolKernel,
  input: {
    providerId?: unknown;
    agentId?: unknown;
    conversationId?: unknown;
    strategy?: unknown;
    request?: unknown;
    regenerateFrom?: unknown;
  },
  engineTools: readonly string[] = [],
) {
  let submitted = input.request;
  let branchTitle: string | undefined;
  const source = input.regenerateFrom;
  const storage = kernel.ctx.storage;
  const existing =
    typeof input.conversationId === 'string'
      ? await storage?.getConversation(input.conversationId)
      : undefined;
  // 已绑定会话及其分支统一从存储读取角色，客户端传入的 ID 只对新会话有效。
  const agentId = existing ? existing.agentId : input.agentId;
  if (agentId != null && typeof agentId !== 'string')
    return { ok: false, error: '角色 ID 无效', status: 400 } as const;
  const agent = typeof agentId === 'string' ? await storage?.getAgent(agentId) : undefined;
  if (agentId != null && !agent) return { ok: false, error: '角色不存在', status: 404 } as const;
  if (source !== undefined) {
    const storage = kernel.ctx.storage;
    if (!storage) return { ok: false, error: '分支需要会话存储', status: 503 } as const;
    if (typeof input.conversationId !== 'string' || typeof source !== 'string') {
      return { ok: false, error: '需要原始会话与消息 ID', status: 400 } as const;
    }
    const history = await storage.listMessages(input.conversationId);
    const target = history.findIndex(
      (message) => message.id === source && message.role === 'assistant',
    );
    if (target < 0) return { ok: false, error: '会话中没有这条助手回复', status: 404 } as const;
    // 包含工具调用的答复从本轮用户提问重新开始，防止旧模型的执行结果混入新分支。
    let lastUser = target - 1;
    while (lastUser >= 0 && history[lastUser].role !== 'user') lastUser--;
    if (lastUser < 0) return { ok: false, error: '找不到原始提问', status: 422 } as const;
    submitted = {
      ...(typeof submitted === 'object' ? submitted : {}),
      messages: history.slice(0, lastUser + 1),
    };
    branchTitle = existing?.title;
  }
  const parsed = ChatRequestSchema.safeParse(submitted);
  if (!parsed.success) return { ok: false, error: parsed.error.flatten(), status: 400 } as const;
  const request = parsed.data;
  const conversationId =
    source === undefined && typeof input.conversationId === 'string'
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
  const session: ChatSession = {
    id: randomUUID(),
    conversationId,
    providerId,
    modelId: request.model ?? provider.models[0] ?? 'default',
    request,
    regenerateFrom: typeof source === 'string' ? source : undefined,
    branchTitle,
    agentId: agent?.id,
  };
  // 命中日志仅记录关联 ID 与模型选择，避免把用户消息或工具参数带进日志。
  if (route) kernel.logger.info({ sessionId: session.id, ...route }, 'router selection');
  return { ok: true, session, provider, route } as const;
}
