import { randomUUID } from 'node:crypto';
import type { TokenUsage, ChatChunk, ChatSession, ContentPart, Message, ToolCall } from '@whikol/core';
import type { ProviderHandler } from '@whikol/sdk';
import type { WhikolKernel } from './kernel.js';
import { memoryText } from './memories.js';
import { prepareMemoryContext } from './memory-context.js';

export async function runChat(
  kernel: WhikolKernel,
  session: ChatSession,
  provider: ProviderHandler,
  allowlist: readonly string[],
  onChunk?: (chunk: ChatChunk) => void,
  signal?: AbortSignal,
  useMemory = true,
) {
  const { ctx } = kernel;
  const { conversationId } = session;
  const messages = [...session.request.messages];
  const storage = ctx.storage;
  const memory = useMemory ? ctx.memoryVector : undefined;
  const lastUser = messages.at(-1)?.role === 'user' ? messages.at(-1) : undefined;
  const query = memoryText(lastUser);
  const snippets = query ? memory?.search(query, 4, conversationId).map(entry => entry.text) ?? [] : [];
  let userMessageId: string | undefined;
  if (storage) {
    const existing = await storage.getConversation(conversationId);
    if (!existing) await storage.createConversation({ id: conversationId, modelId: session.modelId, title: session.branchTitle, agentId: session.agentId });
    // 对比与重生成会话应能独立重放全部上下文；每条副本都需要新的主键。
    const prefix = existing ? messages.slice(-1).filter(item => item.role === 'user') : messages;
    for (const message of prefix) {
      const saved = await storage.addMessage({ conversationId, id: randomUUID(), message });
      if (message === lastUser && !session.regenerateFrom) userMessageId = saved.id;
    }
  }
  const started = Date.now();
  const publish = (chunk: ChatChunk) => {
    ctx.emit('chat:response', session, chunk);
    onChunk?.(chunk);
  };
  const record = async (message: Message) => {
    messages.push(message);
    await storage?.addMessage({ conversationId, message, parentId: message.role === 'assistant' ? session.regenerateFrom : undefined });
  };
  // 模型能看到的工具和实际执行权限必须来自同一份引擎配置。
  const requested = session.request.tools?.map((tool) => tool.name);
  const visible = requested ? allowlist.filter((name) => requested.includes(name)) : allowlist;
  const tools = provider.capabilities.supportsToolUse ? ctx.toolRegistry.list(visible) : [];
  ctx.emit('chat:request', session);
  let totalUsage: TokenUsage | undefined;
  for (let round = 0; ; round++) {
    let roundUsage: TokenUsage | undefined;
    const calls: ToolCall[] = [];
    const content: ContentPart[] = [];
    const request = prepareMemoryContext({
      ...session.request,
      messages,
      tools: tools.length ? tools : undefined,
    }, provider.capabilities.maxContextTokens, snippets);
    for await (const chunk of provider.chat(request, signal)) {
      signal?.throwIfAborted();
      if (chunk.type === 'usage') roundUsage = chunk.usage;
      if (chunk.type === 'text_delta') {
        const last = content.at(-1);
        if (last?.type === 'text') last.text += chunk.text;
        else content.push({ type: 'text', text: chunk.text });
      } else if (chunk.type === 'tool_use') {
        calls.push(chunk);
        content.push(chunk);
      }
      if (chunk.type !== 'done' || !calls.length) publish(chunk);
    }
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
      ctx.emit('chat:complete', session, result);
      return result;
    }
    const results: ContentPart[] = [];
    for (const call of calls) {
      signal?.throwIfAborted();
      ctx.emit('tool:call', session, call);
      const result = await ctx.toolRegistry.execute(
        call,
        tools.map((tool) => tool.name),
      );
      ctx.emit('tool:result', session, result);
      const part = { type: 'tool_result' as const, ...result };
      results.push(part);
      publish(part);
    }
    await record({ role: 'tool', content: results });
  }
}
