import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Context, activeDeletionEvents, mergeDeletionEvents, type StorageService, type SyncHistory } from '@whikol/sdk';
import { expect, it } from 'vitest';
import { SqliteStorageService } from '../index.js';

const empty: SyncHistory = { protocolVersion: 2, deletionEvents: [], conversations: [], messages: [] };
async function open(path = ':memory:') {
  const ctx = new Context();
  const fiber = await ctx.use(SqliteStorageService, { dbPath: path }).await();
  return { storage: ctx.storage!, close: () => fiber.dispose() };
}
async function seed(storage: StorageService) {
  const conversation = await storage.createConversation({ id: 'source', title: 'original' });
  for (const id of ['first', 'middle', 'last']) await storage.addMessage({ id, conversationId: conversation.id,
    message: { role: id === 'middle' ? 'assistant' : 'user', content: [{ type: 'text', text: id }],
      metadata: { modelId: 'model', tokens: { inputTokens: 3, outputTokens: 4 } } } });
  storage.patchPreferences!({ theme: 'dark', language: 'zh' });
  return storage.exportSyncHistory();
}

it('两个文件库跨轮同步并重开后，消息和整会话删除持续压制旧快照', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'whikol-deletion-'));
  const path = join(directory, 'one.sqlite');
  let one = await open(path);
  const two = await open(join(directory, 'two.sqlite'));
  try {
    const old = await seed(one.storage);
    two.storage.applySyncHistory(old, empty);
    one.storage.takeMessage('source', 'middle');
    two.storage.applySyncHistory(one.storage.exportSyncHistory(), two.storage.exportSyncHistory());
    expect((await two.storage.listMessages('source')).map(message => message.id)).toEqual(['first', 'last']);
    await one.close(); one = await open(path);
    one.storage.applySyncHistory(old, one.storage.exportSyncHistory());
    expect((await one.storage.listMessages('source')).map(message => message.id)).toEqual(['first', 'last']);
    expect(one.storage.exportSyncHistory().deletionEvents).toHaveLength(1);
    one.storage.takeConversation('source');
    two.storage.applySyncHistory(one.storage.exportSyncHistory(), two.storage.exportSyncHistory());
    two.storage.applySyncHistory(old, two.storage.exportSyncHistory());
    expect(await two.storage.getConversation('source')).toBeUndefined();
    const receipt = two.storage.applySyncHistory(old, two.storage.exportSyncHistory());
    expect(receipt.deletedTargets).toContainEqual({ kind: 'conversation', conversationId: 'source' });
    await expect(two.storage.createConversation({ id: 'source' })).rejects.toThrow('conversation-changed');
    await expect(two.storage.addMessage({ id: 'middle', conversationId: 'source', message: old.messages[1] })).rejects.toThrow('conversation-changed');
  } finally { await one.close(); await two.close(); }
});

it('单步撤销只取消自己的删除，旧墓碑不重复删除恢复内容，独立删除继续胜出', async () => {
  const one = await open(); const two = await open();
  try {
    const old = await seed(one.storage);
    two.storage.applySyncHistory(old, empty);
    const snapshot = one.storage.takeConversation('source')!;
    const deleted = one.storage.exportSyncHistory();
    const restored = one.storage.restoreDeletedConversation(snapshot);
    const after = one.storage.exportSyncHistory();
    expect(after.deletionEvents).toHaveLength(2);
    expect(activeDeletionEvents(after.deletionEvents)).toEqual([]);
    one.storage.applySyncHistory(deleted, after);
    expect(await one.storage.getConversation('source')).toEqual(restored.conversation);
    two.storage.applySyncHistory(after, two.storage.exportSyncHistory());
    two.storage.takeConversation('source');
    one.storage.applySyncHistory(two.storage.exportSyncHistory(), one.storage.exportSyncHistory());
    expect(await one.storage.getConversation('source')).toBeUndefined();
    expect(() => one.storage.restoreDeletedConversation(snapshot)).toThrow('conversation-changed');
    expect(mergeDeletionEvents(after.deletionEvents, deleted.deletionEvents)).toEqual(mergeDeletionEvents(deleted.deletionEvents, after.deletionEvents));
  } finally { await one.close(); await two.close(); }
});

it('删除、撤销和同步receipt精确回滚行序、偏好及事件，后续写入则拒绝补偿', async () => {
  const one = await open(); const two = await open();
  try {
    const original = await seed(one.storage);
    const single = one.storage.takeMessage('source', 'middle')!;
    single.rollbackDeletion!();
    const samePosition = one.storage.takeMessage('source', 'middle')!;
    expect(samePosition.rowId).toBe(single.rowId);
    samePosition.rollbackDeletion!();
    expect(one.storage.exportSyncHistory()).toEqual(original);
    const compensated = one.storage.takeConversation('source')!;
    compensated.rollbackDeletion!();
    expect(one.storage.exportSyncHistory()).toEqual(original);
    const removed = one.storage.takeConversation('source')!;
    const deleted = one.storage.exportSyncHistory();
    const restore = one.storage.restoreDeletedConversation(removed);
    restore.rollback();
    expect(one.storage.exportSyncHistory()).toEqual(deleted);
    const retry = one.storage.restoreDeletedConversation(removed);
    expect(retry.conversation.id).toBe('source');
    two.storage.applySyncHistory(original, empty);
    const before = two.storage.exportSyncHistory();
    const receipt = two.storage.applySyncHistory({ ...deleted, preferences: {
      theme: { value: 'light', updatedAt: '2099-01-01T00:00:00.000Z' },
      language: { value: 'en', updatedAt: '2099-01-01T00:00:00.000Z' },
    } }, before);
    expect(await two.storage.getConversation('source')).toBeUndefined();
    receipt.rollback();
    expect(two.storage.exportSyncHistory()).toEqual(before);
    const restoredPosition = two.storage.takeMessage('source', 'middle')!;
    expect(restoredPosition.rowId).toBe(single.rowId);
    restoredPosition.rollbackDeletion!();
    const next = two.storage.applySyncHistory(deleted, before);
    two.storage.patchPreferences!({ theme: 'light' });
    expect(() => next.rollback()).toThrow('conversation-changed');
    expect(await two.storage.getConversation('source')).toBeUndefined();
    expect(two.storage.getPreferences!().theme?.value).toBe('light');
  } finally { await one.close(); await two.close(); }
});

it('有效恢复事件可在旧基线见过目标时重建缺失会话和消息，单删补偿不残留墓碑', async () => {
  const one = await open();
  try {
    const baseline = await seed(one.storage);
    const snapshot = one.storage.takeConversation('source')!;
    const deleted = one.storage.exportSyncHistory();
    const restored: SyncHistory = { ...baseline, deletionEvents: [...deleted.deletionEvents,
      { id: 'remote-restore', type: 'restore', deleteId: snapshot.deleteId! }] };
    one.storage.applySyncHistory(restored, baseline);
    expect(await one.storage.listMessages('source')).toEqual(baseline.messages);
    expect(activeDeletionEvents(one.storage.exportSyncHistory().deletionEvents)).toEqual([]);
    const single = one.storage.takeMessage('source', 'middle')!;
    const event = activeDeletionEvents(one.storage.exportSyncHistory().deletionEvents)[0];
    const current = one.storage.exportSyncHistory();
    one.storage.applySyncHistory({ ...restored, deletionEvents: [...current.deletionEvents,
      { id: 'restore-single', type: 'restore', deleteId: event.id }] }, restored);
    const messages = await one.storage.listMessages('source');
    // 单条重新导入的同毫秒位置不属于协议承诺；检查内容完整及现存消息顺序，避免依赖运行速度。
    expect(messages).toHaveLength(baseline.messages.length);
    for (const original of baseline.messages) expect(messages.find(message => message.id === original.id)).toEqual(original);
    expect(messages.filter(message => message.id !== 'middle').map(message => message.id)).toEqual(['first', 'last']);
    // 合并恢复不覆盖现存消息；本地失败补偿才需要精确回到原 rowid。
    expect(() => single.rollbackDeletion!()).toThrow('conversation-changed');
  } finally { await one.close(); }
});

it('在飞旧基线不能覆盖新删除/撤销，事件冲突及工具配对破坏原子拒绝', async () => {
  const one = await open();
  try {
    const baseline = await seed(one.storage);
    const removed = one.storage.takeConversation('source')!;
    one.storage.applySyncHistory(baseline, baseline);
    expect(await one.storage.getConversation('source')).toBeUndefined();
    one.storage.restoreDeletedConversation(removed);
    const restored = one.storage.exportSyncHistory();
    one.storage.applySyncHistory({ ...baseline, conversations: [{ ...baseline.conversations[0], title: 'stale remote', updatedAt: '2099-01-01T00:00:00.000Z' }] }, baseline);
    expect(one.storage.exportSyncHistory()).toEqual(restored);
    expect(() => one.storage.applySyncHistory({ ...restored, protocolVersion: 1 } as unknown as SyncHistory, restored)).toThrow('协议');
    expect(() => one.storage.applySyncHistory({ ...restored, deletionEvents: [...restored.deletionEvents,
      { id: 'dangling', type: 'restore', deleteId: 'not-present' }] }, restored)).toThrow('原始删除');
    const before = one.storage.exportSyncHistory();
    const malformed: SyncHistory = { ...before, messages: [...before.messages, { id: 'tool-call', conversationId: 'source',
      createdAt: '2099-01-01T00:00:00.000Z', role: 'assistant', content: [{ type: 'tool_use', id: 'call', name: 'tool', input: {} }] }] };
    expect(() => one.storage.applySyncHistory(malformed, before)).toThrow('工具');
    expect(one.storage.exportSyncHistory()).toEqual(before);
    await one.storage.addMessage({ id: 'paired-call', conversationId: 'source', message: {
      role: 'assistant', content: [{ type: 'tool_use', id: 'paired', name: 'tool', input: {} }],
    } });
    await one.storage.addMessage({ id: 'paired-result', conversationId: 'source', message: {
      role: 'tool', content: [{ type: 'tool_result', toolUseId: 'paired', content: 'ok' }],
    } });
    const paired = one.storage.exportSyncHistory();
    const incomplete: SyncHistory = { ...paired, messages: paired.messages.filter(message => message.id !== 'paired-result'),
      deletionEvents: [...paired.deletionEvents, { id: 'delete-result', type: 'delete', target: {
        kind: 'message', conversationId: 'source', messageId: 'paired-result',
      } }] };
    expect(() => one.storage.applySyncHistory(incomplete, paired)).toThrow('工具');
    expect(one.storage.exportSyncHistory()).toEqual(paired);
  } finally { await one.close(); }
});
