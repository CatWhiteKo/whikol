import { randomUUID } from 'node:crypto';
import { ChatChunkSchema } from '@whikol/core';
import type { TokenUsage, ChatChunk, ChatSession, ContentPart, Message, ToolCall } from '@whikol/core';
import { hasBalancedToolMessages, type ProviderHandler } from '@whikol/sdk';
import type { WhikolKernel } from './kernel.js';
import { memoryText } from './memories.js';
import { prepareMemoryContext } from './memory-context.js';
import { beginConversationActivity, ConversationBusy } from './conversation-activity.js';
import { ordinaryChatRequestSchema } from './resolve-chat.js';

export async function runChat(
  kernel: WhikolKernel,
  session: ChatSession,
  provider: ProviderHandler,
  allowlist: readonly string[],
  onChunk?: (chunk: ChatChunk) => void,
  signal?: AbortSignal,
  useMemory = true,
) {
  const end = beginConversationActivity(kernel, session.conversationId);
  try {
    return await executeChat(kernel, session, provider, allowlist, onChunk, signal, useMemory);
  } finally { end(); }
}

async function executeChat(
  kernel: WhikolKernel, session: ChatSession, provider: ProviderHandler,
  allowlist: readonly string[], onChunk?: (chunk: ChatChunk) => void,
  signal?: AbortSignal, useMemory = true,
) {
  const { ctx } = kernel;
  const requestedAt = performance.now();
  let receivedText = false;
  const { conversationId } = session;
  const storage = ctx.storage;
  const ordinary = session.historyMode !== 'trusted-prefix';
  const parsed = ordinary ? ordinaryChatRequestSchema.safeParse(session.request) : undefined;
  if (parsed && !parsed.success) throw new Error('普通聊天仅接受本轮一条文本或图片用户消息');
  const submitted = parsed?.success ? parsed.data.messages : session.request.messages;
  // 活动锁已经持有，读取服务端权威历史；客户端缓存的旧历史和其他会话消息均无进入路径。
  const snapshot = storage?.snapshotConversation(conversationId);
  if (!snapshot && session.expectConversation) throw new ConversationBusy('会话已删除，请重新加载');
  if (ordinary && snapshot && snapshot.conversation.agentId !== session.agentId)
    throw new ConversationBusy('会话绑定角色已变更，请重新加载后重试');
  if (!ordinary && snapshot) throw new ConversationBusy('分支会话已存在，不能覆盖历史');
  if (!ordinary && !hasBalancedToolMessages(submitted)) throw new Error('可信前缀含未配对工具调用');
  const messages = ordinary ? [...(snapshot?.messages ?? []), ...submitted] : [...submitted];
  if (!hasBalancedToolMessages(messages)) throw new ConversationBusy('持久历史含未配对工具调用');
  if (!provider.capabilities.supportsVision && messages.some(message => message.content.some(part => part.type === 'image')))
    throw new ConversationBusy('实际历史包含图片，请重新选择支持图片的模型');
  const memory = useMemory ? ctx.memoryVector : undefined;
  const lastUser = messages.at(-1)?.role === 'user' ? messages.at(-1) : undefined;
  const query = memoryText(lastUser);
  const snippets = query ? memory?.search(query, 4, conversationId).map(entry => entry.text) ?? [] : [];
  let userMessageId: string | undefined;
  if (storage) {
    const existing = snapshot?.conversation;
    if (!existing) await storage.createConversation({ id: conversationId, modelId: session.modelId, title: session.branchTitle, agentId: session.agentId });
    // 对比与重生成会话应能独立重放全部上下文；每条副本都需要新的主键。
    const prefix = ordinary ? submitted : messages;
    for (const message of prefix) {
      const saved = await storage.addMessage({ conversationId, id: randomUUID(), message,
        parentId: message === lastUser ? session.editFrom : undefined });
      if (message === lastUser && !session.regenerateFrom) userMessageId = saved.id;
    }
  }
  const started = Date.now();
  const publish = (chunk: ChatChunk) => {
    // 工具往返可以经历多轮，只计入本次请求的第一个非空文本分片。
    if (!receivedText && chunk.type === 'text_delta' && chunk.text.length) {
      kernel.performance.record('firstText', requestedAt);
      receivedText = true;
    }
    ctx.emit('chat:response', session, chunk);
    onChunk?.(chunk);
  };
  const record = async (message: Message) => {
    messages.push(message);
    await storage?.addMessage({ conversationId, message, parentId: message.role === 'assistant' ? session.editFrom ?? session.regenerateFrom : undefined });
  };
  // 模型能看到的工具和实际执行权限必须来自同一份引擎配置。
  const requested = session.request.tools?.map((tool) => tool.name);
  const visible = requested ? allowlist.filter((name) => requested.includes(name)) : allowlist;
  const tools = provider.capabilities.supportsToolUse ? ctx.toolRegistry.list(visible) : [];
  ctx.emit('chat:request', session);
  let totalUsage: TokenUsage | undefined;
  for (let round = 0; ; round++) {
    let roundUsage: TokenUsage | undefined;
    let completion: Extract<ChatChunk, { type: 'done' }> | undefined;
    const calls: ToolCall[] = [];
    const content: ContentPart[] = [];
    const request = prepareMemoryContext({
      ...session.request,
      messages,
      tools: tools.length ? tools : undefined,
    }, provider.capabilities.maxContextTokens, snippets);
    for await (const raw of provider.chat(request, signal)) {
      signal?.throwIfAborted();
      // 在任何累计、广播与落库之前拒绝畸形分片；Zod 错误可能携带插件原始内容，不能透传。
      const parsedChunk = ChatChunkSchema.safeParse(raw);
      if (!parsedChunk.success) throw new Error('模型返回了无效的流式分片');
      const chunk = parsedChunk.data;
      if (chunk.type === 'usage') roundUsage = chunk.usage;
      if (chunk.type === 'text_delta') {
        const last = content.at(-1);
        if (last?.type === 'text') last.text += chunk.text;
        else content.push({ type: 'text', text: chunk.text });
      } else if (chunk.type === 'tool_use') {
        calls.push(chunk);
        content.push(chunk);
      }
      if (chunk.type === 'done') completion = chunk;
      else publish(chunk);
    }
    // 有些服务在结束标记后才返回用量；读完整个流再提交，避免把断流当作可执行的工具请求。
    signal?.throwIfAborted();
    if (!completion) throw new Error('模型流在完成前关闭');
    // 同一模型流的用量是累计值，跨工具轮次才相加。
    if (roundUsage) totalUsage = {
      inputTokens: (totalUsage?.inputTokens ?? 0) + roundUsage.inputTokens,
      outputTokens: (totalUsage?.outputTokens ?? 0) + roundUsage.outputTokens,
    };
    const price = provider.capabilities.pricing;
    const estimatedCostUsd = price && totalUsage ? (totalUsage.inputTokens * price.inputPerMillion +
      totalUsage.outputTokens * price.outputPerMillion) / 1_000_000 : undefined;
    const latencyMs = Date.now() - started;
    const message: Message = {
      id: randomUUID(),
      role: 'assistant',
      content,
      metadata: { providerId: provider.id, modelId: session.modelId, latencyMs, tokens: totalUsage, estimatedCostUsd },
    };
    // 超限时不保存未配对的调用，防止下次会话把无结果的调用传给 Provider。
    if (calls.length && (round >= 8 || calls.length > 16))
      throw new Error('超出单次对话的工具调用限制');
    await record(message);
    if (!calls.length) {
      if (memory && storage) {
        // 只有完整结束的回合才进入记忆，召回片段始终只存在于发送给模型的副本。
        if (userMessageId && query) memory.put({ conversationId, messageId: userMessageId, text: query });
        const reply = memoryText(message);
        if (reply && message.id) memory.put({ conversationId, messageId: message.id, text: reply });
      }
      const result = { sessionId: session.id, conversationId, message, latencyMs };
      publish(completion);
      ctx.emit('chat:complete', session, result);
      return result;
    }
    const results: ContentPart[] = [];
    for (const call of calls) {
      const cancelled = { type: 'tool_result' as const, toolUseId: call.id, content: '工具调用已取消', isError: true };
      if (signal?.aborted) { results.push(cancelled); continue; }
      // 模型流可持续很久；角色撤权或删除必须在真正执行时生效，不能沿用开流时的权限副本。
      const currentAgent = session.agentId ? await storage?.getAgent(session.agentId) : undefined;
      const permitted = tools.map(tool => tool.name).filter(name => !session.agentId || currentAgent?.allowedTools.includes(name));
      if (signal?.aborted) { results.push(cancelled); continue; }
      ctx.emit('tool:call', session, call);
      if (signal?.aborted) { results.push(cancelled); continue; }
      const result = await ctx.toolRegistry.execute(
        call,
        permitted,
      );
      ctx.emit('tool:result', session, result);
      const part = { type: 'tool_result' as const, ...result };
      results.push(part);
      if (!signal?.aborted) publish(part);
    }
    // 已保存 assistant 调用后，即使窗口关闭也须补齐全部结果；未执行项明确取消，不能伪装成功。
    await record({ role: 'tool', content: results });
    signal?.throwIfAborted();
  }
}
