import { MemoryVectorService } from '@whikol/plugin-memory-vector';
import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { expect, it, vi } from 'vitest';
import { ConversationUndo, ConversationUndoUnavailable } from '../conversation-undo.js';
import { WhikolKernel } from '../kernel.js';
import { startEngineServer } from '../server.js';

async function fixture() {
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath: ':memory:' }).await();
  await kernel.loadPlugin('memory', MemoryVectorService, { dbPath: ':memory:' }).await();
  return { kernel, storage: kernel.ctx.storage!, memory: kernel.ctx.memoryVector };
}

it('真实HTTP单步撤销恢复原消息和实际记忆，不复活已删除的记忆且令牌仅消费一次', async () => {
  const { kernel, storage, memory } = await fixture();
  const server = await startEngineServer(kernel, { port: 0 });
  const base = `http://127.0.0.1:${server.port}`;
  const remove = async (id: string) => {
    const response = await fetch(`${base}/conversations/${id}`, { method: 'DELETE' });
    expect(response.status).toBe(200);
    const body = await response.json() as { deleted: boolean; undoToken: string };
    expect(Object.keys(body).sort()).toEqual(['deleted', 'undoToken']);
    return body.undoToken;
  };
  const undo = (token: string) => fetch(`${base}/conversations/undo`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
  });
  try {
    const source = await storage.createConversation({ title: '原对话' });
    const first = await storage.addMessage({ conversationId: source.id, message: { role: 'user', content: [{ type: 'text', text: '原文' }] } });
    const second = await storage.addMessage({ conversationId: source.id, parentId: first.id, message: {
      role: 'assistant', content: [{ type: 'text', text: '旧回答' }], metadata: { modelId: 'model', tokens: { inputTokens: 3, outputTokens: 4 } },
    } });
    const entry = memory.put({ conversationId: source.id, messageId: first.id, text: '自动原文' });
    memory.update(entry.id, '人工编辑后的银杏记忆');
    const removedEntry = memory.put({ conversationId: source.id, messageId: second.id, text: '已被用户删掉' });
    memory.remove(removedEntry.id);
    const existingMemories = memory.list();
    const messages = await storage.listMessages(source.id);
    const token = await remove(source.id);
    expect(memory.list()).toEqual([]);
    expect((await fetch(`${base}/conversations/${source.id}/messages`)).status).toBe(404);
    const after = await storage.createConversation({ title: '之后新建' });
    expect((await undo(token)).status).toBe(200);
    expect(await storage.listMessages(source.id)).toEqual(messages);
    expect(await storage.getConversation(after.id)).toEqual(after);
    expect(memory.list()).toEqual(existingMemories);
    expect(memory.search('银杏记忆', 5)[0]?.id).toBe(entry.id);
    expect((await undo(token)).status).toBe(404);

    const oldToken = await remove(source.id);
    const latestToken = await remove(after.id);
    expect((await undo(oldToken)).status).toBe(404);
    expect((await undo(latestToken)).status).toBe(200);
    expect(await storage.getConversation(source.id)).toBeUndefined();
    expect((await fetch(`${base}/conversations/undo`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: latestToken, snapshot: {} }) })).status).toBe(400);
  } finally { await server.close(); await kernel.dispose(); }
});

it('第二库失败精确补偿且失败不消费旧槽，恢复冲突和重试不改写新内容', async () => {
  const { kernel, storage, memory } = await fixture();
  const undo = new ConversationUndo();
  try {
    const first = await storage.createConversation({ title: '第一条' });
    memory.put({ conversationId: first.id, messageId: 'remember', text: '人工记忆' });
    memory.put({ conversationId: first.id, messageId: 'remember-second', text: '第二条人工记忆' });
    const exactMemories = memory.takeConversation(first.id);
    memory.restoreConversation(exactMemories);
    const originalMemories = memory.list();
    const token = (await undo.remove(storage, memory, first.id))!;
    const second = await storage.createConversation({ title: '不能被失败删除破坏' });
    const beforeFailedDelete = storage.exportSyncHistory();
    vi.spyOn(memory, 'takeConversation').mockImplementationOnce(() => { throw new Error('fixture delete failure'); });
    await expect(undo.remove(storage, memory, second.id)).rejects.toThrow('fixture delete failure');
    expect(await storage.getConversation(second.id)).toEqual(second);
    expect(storage.exportSyncHistory()).toEqual(beforeFailedDelete);
    const beforeFailedRestore = storage.exportSyncHistory();
    vi.spyOn(memory, 'restoreConversation').mockImplementationOnce(() => { throw new Error('fixture restore failure'); });
    await expect(undo.restore(storage, memory, token)).rejects.toThrow('fixture restore failure');
    expect(await storage.getConversation(first.id)).toBeUndefined();
    expect(await storage.getConversation(second.id)).toEqual(second);
    expect(memory.list()).toEqual([]);
    expect(storage.exportSyncHistory()).toEqual(beforeFailedRestore);
    // 删除事件仍有效时，同 ID 新建必须失败；不能再靠绕过墓碑制造恢复冲突。
    await expect(storage.createConversation({ id: first.id, title: '不能复活的同步内容' })).rejects.toThrow('conversation-changed');
    const collision = { ...exactMemories.at(-1)!, conversationId: second.id, messageId: 'other-memory-source' };
    memory.restoreConversation([collision]);
    await expect(undo.restore(storage, memory, token)).rejects.toThrow('memory-exists');
    expect(storage.exportSyncHistory()).toEqual(beforeFailedRestore);
    expect(await storage.getConversation(first.id)).toBeUndefined();
    // 第二条记忆冲突时，第一条已插入的记忆也要回滚；不能覆盖其他会话的同 ID 条目。
    expect(memory.list()).toHaveLength(1);
    expect(memory.list()[0]).toMatchObject({ id: collision.id, conversationId: second.id });
    memory.remove(collision.id);
    expect((await undo.restore(storage, memory, token)).title).toBe(first.title);
    expect(memory.list()).toEqual(originalMemories);
  } finally { vi.restoreAllMocks(); await kernel.dispose(); }
});

it('另一设备独立删除同一会话后，本机撤销不能取消远端删除事件', async () => {
  const { kernel, storage, memory } = await fixture();
  const undo = new ConversationUndo();
  try {
    const conversation = await storage.createConversation({ title: '两台设备均已删除' });
    const message = await storage.addMessage({ conversationId: conversation.id, message: { role: 'user', content: [{ type: 'text', text: '不能被本机撤销复活' }] } });
    memory.put({ conversationId: conversation.id, messageId: message.id, text: '已删除会话记忆' });
    const token = (await undo.remove(storage, memory, conversation.id))!;
    const baseline = storage.exportSyncHistory();
    // 独立设备的删除具有独立事件 ID；本机令牌只拥有自己那一次删除的撤销权。
    storage.applySyncHistory({ ...baseline, deletionEvents: [...baseline.deletionEvents,
      { id: 'remote-independent-delete', type: 'delete', target: { kind: 'conversation', conversationId: conversation.id } }],
    }, baseline);
    const beforeRestore = storage.exportSyncHistory();
    await expect(undo.restore(storage, memory, token)).rejects.toThrow('conversation-changed');
    await expect(undo.restore(storage, memory, token)).rejects.toThrow('conversation-changed');
    expect(storage.exportSyncHistory()).toEqual(beforeRestore);
    expect(await storage.getConversation(conversation.id)).toBeUndefined();
    expect(await storage.listMessages(conversation.id)).toEqual([]);
    expect(memory.list()).toEqual([]);
  } finally { await kernel.dispose(); }
});

it('并发删除按调用顺序串行，失败操作不替换最后一次成功删除', async () => {
  const { kernel, storage, memory } = await fixture();
  const undo = new ConversationUndo();
  try {
    const first = await storage.createConversation();
    const second = await storage.createConversation();
    const [oldToken, token] = await Promise.all([undo.remove(storage, memory, first.id), undo.remove(storage, memory, second.id)]);
    expect(await undo.remove(storage, memory, 'missing')).toBeUndefined();
    await expect(undo.restore(storage, memory, oldToken!)).rejects.toBeInstanceOf(ConversationUndoUnavailable);
    const [restored, repeated] = await Promise.allSettled([undo.restore(storage, memory, token!), undo.restore(storage, memory, token!)]);
    expect(restored.status).toBe('fulfilled');
    expect(repeated.status).toBe('rejected');
    expect(await storage.getConversation(first.id)).toBeUndefined();
    expect((await storage.getConversation(second.id))?.id).toBe(second.id);
  } finally { await kernel.dispose(); }
});
