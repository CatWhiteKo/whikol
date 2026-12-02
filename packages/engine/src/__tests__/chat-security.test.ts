import { randomUUID } from 'node:crypto';
import type { ChatChunk, ChatRequest } from '@whikol/core';
import type { ProviderHandler } from '@whikol/sdk';
import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { expect, it, vi } from 'vitest';
import { WhikolKernel } from '../kernel.js';
import { resolveChat } from '../resolve-chat.js';
import { runChat } from '../chat.js';
import { hasBalancedToolMessages } from '@whikol/sdk';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
async function fixture() {
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath: ':memory:' }).await();
  const storage = kernel.ctx.storage!;
  const handler = vi.fn(async () => ({ content: 'permitted' }));
  kernel.ctx.toolRegistry.register({ name: 'fixture_tool', description: 'fixture', inputSchema: { type: 'object' } }, handler);
  const agent = await storage.createAgent({ name: 'role', systemPrompt: 'trusted', allowedTools: ['fixture_tool'] });
  const entered = deferred(), release = deferred();
  const provider: ProviderHandler = {
    id: 'fixture', name: 'fixture', models: ['model'],
    capabilities: { supportsVision: false, supportsToolUse: true, supportsStreaming: true,
      supportedModalities: ['text'], maxContextTokens: 10000 },
    async healthCheck() { return { status: 'healthy' }; },
    async *chat(request: ChatRequest): AsyncGenerator<ChatChunk> {
      if (request.messages.at(-1)?.role !== 'tool') {
        entered.resolve(); await release.promise;
        yield { type: 'tool_use', id: 'call', name: 'fixture_tool', input: {} };
      } else yield { type: 'text_delta', text: 'finished' };
      yield { type: 'done' };
    },
  };
  kernel.ctx.providerManager.register(provider);
  const selected = await resolveChat(kernel, { providerId: provider.id, agentId: agent.id,
    request: { messages: [{ role: 'user', content: [{ type: 'text', text: 'start' }] }] } }, ['fixture_tool']);
  if (!selected.ok) throw new Error('fixture resolution');
  return { kernel, storage, agent, handler, selected, entered, release };
}

it.each(['revoke', 'delete', 'keep'] as const)('延迟模型流期间角色操作 %s 后执行前重新鉴权', async action => {
  const { kernel, storage, agent, handler, selected, entered, release } = await fixture();
  try {
    const pending = runChat(kernel, selected.session, selected.provider, ['fixture_tool']);
    await entered.promise;
    if (action === 'revoke') await storage.updateAgent(agent.id, { name: agent.name, systemPrompt: agent.systemPrompt, allowedTools: [] });
    if (action === 'delete') {
      // 外部路由允许先解绑再删除；运行中的 session 仍持原 agentId，必须按角色缺失拒绝执行。
      await storage.updateConversation(selected.session.conversationId, { agentId: null });
      expect(await storage.deleteAgent(agent.id)).toBe(true);
    }
    release.resolve(); await pending;
    expect(handler).toHaveBeenCalledTimes(action === 'keep' ? 1 : 0);
    const tool = (await storage.listMessages(selected.session.conversationId)).find(message => message.role === 'tool')!;
    expect(tool.content[0]).toMatchObject({ type: 'tool_result', toolUseId: 'call', ...(action === 'keep' ? {} : { isError: true }) });
  } finally { release.resolve(); await kernel.dispose(); }
});

it.each([false, true])('同会话第二次生成被拒绝，首请求失败=%s 后释放，不同会话可并发', async fail => {
  const { kernel, selected, entered, release } = await fixture();
  const otherEntered = deferred();
  let calls = 0;
  const provider: ProviderHandler = { ...selected.provider,
    async *chat(): AsyncGenerator<ChatChunk> {
      const call = ++calls;
      if (call === 1) entered.resolve();
      else otherEntered.resolve();
      await release.promise;
      if (fail && call === 1) throw new Error('fixture stream failure');
      yield { type: 'text_delta', text: 'done' };
      yield { type: 'done' };
    },
  };
  try {
    const first = runChat(kernel, selected.session, provider, []);
    // 立即安装拒绝处理器，防止测试等待其他会话时产生未处理的 Promise 拒绝。
    const firstResult = first.then(() => undefined, error => error as Error);
    await entered.promise;
    await expect(runChat(kernel, { ...selected.session, id: randomUUID() }, provider, [])).rejects.toThrow('会话');
    const otherSession = { ...selected.session, id: randomUUID(), conversationId: randomUUID() };
    const other = runChat(kernel, otherSession, provider, []);
    const otherResult = other.then(() => undefined, error => error as Error);
    await otherEntered.promise;
    release.resolve();
    const errors = await Promise.all([firstResult, otherResult]);
    expect(errors[0]).toEqual(fail ? expect.any(Error) : undefined);
    expect(errors[1]).toBeUndefined();
    const retryProvider: ProviderHandler = { ...provider, async *chat(): AsyncGenerator<ChatChunk> { yield { type: 'done' }; } };
    await expect(runChat(kernel, selected.session, retryProvider, [])).resolves.toMatchObject({ conversationId: selected.session.conversationId });
  } finally { release.resolve(); await kernel.dispose(); }
});

it('首个工具等待期间取消保留真实结果、未执行项明确取消，持久历史仍可同步和继续生成', async () => {
  const { kernel, storage, selected } = await fixture();
  const entered = deferred(), release = deferred();
  let secondCalls = 0;
  kernel.ctx.toolRegistry.register({ name: 'first_slow', description: 'fixture', inputSchema: { type: 'object' } }, async () => {
    entered.resolve(); await release.promise;
    return { content: 'actual completed result' };
  });
  kernel.ctx.toolRegistry.register({ name: 'second_blocked', description: 'fixture', inputSchema: { type: 'object' } }, async () => {
    secondCalls++; return { content: 'should never execute' };
  });
  const session = { ...selected.session, agentId: undefined, request: { ...selected.session.request, tools: undefined } };
  const controller = new AbortController();
  const provider: ProviderHandler = { ...selected.provider, async *chat(): AsyncGenerator<ChatChunk> {
    yield { type: 'tool_use', id: 'first-call', name: 'first_slow', input: {} };
    yield { type: 'tool_use', id: 'second-call', name: 'second_blocked', input: {} };
    yield { type: 'done' };
  } };
  try {
    const pending = runChat(kernel, session, provider, ['first_slow', 'second_blocked'], undefined, controller.signal);
    const cancelled = expect(pending).rejects.toThrow('fixture cancellation');
    await entered.promise;
    controller.abort(new Error('fixture cancellation'));
    release.resolve(); await cancelled;
    expect(secondCalls).toBe(0);
    const history = await storage.listMessages(session.conversationId);
    expect(hasBalancedToolMessages(history)).toBe(true);
    expect(history.at(-1)?.content).toEqual([
      { type: 'tool_result', toolUseId: 'first-call', content: 'actual completed result' },
      { type: 'tool_result', toolUseId: 'second-call', content: '工具调用已取消', isError: true },
    ]);
    const exported = storage.exportSyncHistory();
    expect(() => storage.applySyncHistory(exported, exported)).not.toThrow();
    const next: ProviderHandler = { ...provider, async *chat(): AsyncGenerator<ChatChunk> { yield { type: 'done' }; } };
    await expect(runChat(kernel, { ...session, request: { messages: [{ role: 'user', content: [{ type: 'text', text: 'continue' }] }] } }, next, [])).resolves.toMatchObject({ conversationId: session.conversationId });
    expect(hasBalancedToolMessages(await storage.listMessages(session.conversationId))).toBe(true);
  } finally { release.resolve(); await kernel.dispose(); }
});
