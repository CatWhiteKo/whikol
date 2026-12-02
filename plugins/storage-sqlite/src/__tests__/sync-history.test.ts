import type { Conversation } from '@whikol/core';
import { Context, type StoredMessage, type SyncHistory } from '@whikol/sdk';
import { expect, it } from 'vitest';
import { SqliteStorageService } from '../index.js';

const protocol = { protocolVersion: 2 as const, deletionEvents: [] };
const empty: SyncHistory = { ...protocol, conversations: [], messages: [] };
const first = '2020-01-01T00:00:00.000Z';
const second = '2020-01-02T00:00:00.000Z';
const conversation: Conversation = {
  id: 'c1', title: '原始标题', createdAt: first, updatedAt: first, archived: true, pinned: true,
};
function message(id: string, createdAt: string, parentId?: string): StoredMessage {
  return { id, conversationId: 'c1', createdAt, parentId, role: 'user', content: [{ type: 'text', text: id }] };
}

it('导入历史保留原始时间、并列消息次序和父引用，重复导入不覆盖消息', async () => {
  const ctx = new Context();
  const fiber = await ctx.use(SqliteStorageService, { dbPath: ':memory:' }).await();
  try {
    const storage = ctx.storage!;
    const baseline = { ...protocol, conversations: [conversation], messages: [message('end', second)] };
    await storage.importSyncHistory(baseline, empty);
    const updated = { ...conversation, title: '新标题', updatedAt: second };
    const incoming = { ...protocol, conversations: [updated], messages: [
      message('end', second, 'changed'), message('z', first), message('a', first, 'z'),
    ] };
    await storage.importSyncHistory(incoming, baseline);
    await storage.importSyncHistory(incoming, baseline);
    expect(await storage.getConversation('c1')).toEqual(updated);
    const history = await storage.listMessages('c1');
    expect(history.map(m => [m.id, m.createdAt, m.parentId])).toEqual([
      ['z', first, undefined], ['a', first, 'z'], ['end', second, undefined],
    ]);
  } finally {
    await fiber.dispose();
  }
});

it('本地并发编辑保留，远端新增消息仍导入，同步期间删除的会话不会复活', async () => {
  const ctx = new Context();
  const fiber = await ctx.use(SqliteStorageService, { dbPath: ':memory:' }).await();
  try {
    const storage = ctx.storage!;
    const baseline = { ...protocol, conversations: [conversation], messages: [] };
    await storage.importSyncHistory(baseline, empty);
    const local = await storage.updateConversation('c1', { title: '本地编辑' });
    const incoming = { ...protocol, conversations: [{ ...conversation, title: '远端编辑', updatedAt: second }], messages: [message('m', first)] };
    await storage.importSyncHistory(incoming, baseline);
    expect(await storage.getConversation('c1')).toEqual(local);
    expect((await storage.listMessages('c1')).map(item => item.id)).toEqual(['m']);
    await storage.deleteConversation('c1');
    await storage.importSyncHistory(incoming, baseline);
    expect(await storage.getConversation('c1')).toBeUndefined();
    expect(await storage.listMessages('c1')).toEqual([]);
  } finally {
    await fiber.dispose();
  }
});

it('快照中任一写入失败会回滚该批次其他写入', async () => {
  const ctx = new Context();
  const fiber = await ctx.use(SqliteStorageService, { dbPath: ':memory:' }).await();
  try {
    const storage = ctx.storage!;
    const orphan = { ...message('orphan', first), conversationId: 'missing' };
    await expect(storage.importSyncHistory({ ...protocol, conversations: [conversation], messages: [message('m', first), orphan] }, empty))
      .rejects.toThrow(/foreign key/i);
    expect(await storage.getConversation('c1')).toBeUndefined();
    expect(await storage.listMessages('c1')).toEqual([]);
  } finally {
    await fiber.dispose();
  }
});
