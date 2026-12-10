import { Context, ConversationRestoreConflict } from '@whikol/sdk';
import { expect, it, vi } from 'vitest';
import { SqliteStorageService } from '../index.js';

it('删除快照保留完整消息和分支，恢复只追加本会话且旧同步不能覆盖', async () => {
  const ctx = new Context();
  const fiber = await ctx.use(SqliteStorageService, { dbPath: ':memory:' }).await();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T00:00:00.000Z'));
  try {
    const storage = ctx.storage!;
    const agent = await storage.createAgent({ name: '角色', systemPrompt: '提示', allowedTools: [] });
    const conversation = await storage.createConversation({ title: '分支对话', agentId: agent.id, modelId: 'model' });
    await storage.updateConversation(conversation.id, { pinned: true, archived: true });
    const user = await storage.addMessage({ conversationId: conversation.id,
      message: { role: 'user', content: [{ type: 'text', text: '原问题' }] } });
    await storage.addMessage({ conversationId: conversation.id, parentId: user.id, message: {
      role: 'assistant', content: [{ type: 'thinking', text: '思考' }, { type: 'tool_use', id: 'tool', name: 'read', input: { path: 'note' } },
        { type: 'text', text: '答案' }],
      metadata: { providerId: 'provider', modelId: 'model', tokens: { inputTokens: 12, outputTokens: 5 }, latencyMs: 123 },
    } });
    await storage.addMessage({ conversationId: conversation.id, message: { role: 'tool', content: [{ type: 'tool_result', toolUseId: 'tool', content: 'ok' }] } });
    const original = (await storage.getConversation(conversation.id))!;
    const messages = await storage.listMessages(conversation.id);
    const snapshot = storage.takeConversation(conversation.id)!;
    expect(snapshot).toMatchObject({ conversation: original, messages });
    expect(snapshot.deleteId).toEqual(expect.any(String));
    expect(await storage.getConversation(conversation.id)).toBeUndefined();
    expect(await storage.listMessages(conversation.id)).toEqual([]);
    const newer = await storage.createConversation({ title: '删除后新建' });
    const restored = storage.restoreConversation(snapshot);
    expect(restored).toEqual({ ...original, updatedAt: '2026-12-01T00:00:00.001Z' });
    expect(await storage.listMessages(restored.id)).toEqual(messages);
    const remote = { ...original, title: '已在飞的远端旧基线更新', updatedAt: '2026-12-01T00:00:10.000Z' };
    await storage.importSyncHistory({ protocolVersion: 2, deletionEvents: [], conversations: [remote], messages },
      { protocolVersion: 2, deletionEvents: [], conversations: [original], messages });
    expect(await storage.getConversation(restored.id)).toEqual(restored);
    expect(await storage.getConversation(newer.id)).toEqual(newer);
  } finally {
    vi.useRealTimers();
    await fiber.dispose();
  }
});

it('恢复严格检查会话、消息和角色冲突，失败不留下部分消息', async () => {
  const ctx = new Context();
  const fiber = await ctx.use(SqliteStorageService, { dbPath: ':memory:' }).await();
  try {
    const storage = ctx.storage!;
    const agent = await storage.createAgent({ name: '角色', systemPrompt: '提示', allowedTools: [] });
    const original = await storage.createConversation({ agentId: agent.id });
    for (const id of ['first', 'second']) await storage.addMessage({ id, conversationId: original.id,
      message: { role: 'user', content: [{ type: 'text', text: id }] } });
    const snapshot = storage.takeConversation(original.id)!;
    await expect(storage.createConversation({ id: original.id, title: '不能绕过删除事件' })).rejects.toThrow(ConversationRestoreConflict);
    const other = await storage.createConversation({ title: '其他新内容' });
    await storage.addMessage({ id: 'second', conversationId: other.id, message: { role: 'user', content: [{ type: 'text', text: '不能覆盖' }] } });
    expect(() => storage.restoreConversation(snapshot)).toThrow(ConversationRestoreConflict);
    expect(await storage.getConversation(original.id)).toBeUndefined();
    expect(await storage.listMessages(original.id)).toEqual([]);
    expect((await storage.listMessages(other.id))[0].content).toEqual([{ type: 'text', text: '不能覆盖' }]);
    await storage.deleteConversation(other.id);
    await storage.deleteAgent(agent.id);
    expect(() => storage.restoreConversation(snapshot)).toThrow(ConversationRestoreConflict);
    expect(await storage.getConversation(original.id)).toBeUndefined();
  } finally { await fiber.dispose(); }
});
