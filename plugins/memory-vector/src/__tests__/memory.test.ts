import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Context } from '@whikol/sdk';
import { expect, it, vi } from 'vitest';
import { MemoryVectorService } from '../index.js';

it('通过原生余弦距离检索中英文消息，更新向量并在重新打开后保留管理操作', async () => {
  const fixture = mkdtempSync(join(tmpdir(), 'whikol-memory-'));
  const config = { dbPath: join(fixture, 'memory.sqlite') };
  const ctx = new Context();
  const fiber = await ctx.use(MemoryVectorService, config).await();
  try {
    const memory = ctx.memoryVector;
    const history = [
      { conversationId: 'older', messageId: 'one', text: '苹果库存盘点，苹果库存充足' },
      { conversationId: 'current', messageId: 'one', text: '苹果库存' },
      { conversationId: 'other', messageId: 'two', text: 'database migration backup' },
    ];
    memory.importHistoryOnce(() => history);
    expect(memory.hasImportedHistory()).toBe(true);
    const hits = memory.search('苹果库存', 1, 'current');
    expect(hits.map(hit => hit.conversationId)).toEqual(['older']);
    expect(memory.search('DATABASE backup', 2).map(hit => hit.conversationId)).toEqual(['other']);
    expect(memory.search('spaceship', 3)).toEqual([]);
    const oldId = hits[0].id;
    expect(memory.put(history[0]).id).toBe(oldId);
    expect(memory.list()).toHaveLength(3);
    memory.update(oldId, '青花瓷鉴定');
    expect(memory.search('苹果库存', 3, 'current')).toEqual([]);
    expect(memory.search('青花瓷', 1)[0].id).toBe(oldId);
    expect(memory.clearConversation('current')).toBe(1);
    expect(memory.remove(oldId)).toBe(true);
    await fiber.dispose();

    const next = new Context();
    const reopened = await next.use(MemoryVectorService, config).await();
    try {
      const read = vi.fn(() => history);
      next.memoryVector.importHistoryOnce(read);
      expect(read).not.toHaveBeenCalled();
      expect(next.memoryVector.search('backup', 1)[0].conversationId).toBe('other');
      expect(next.memoryVector.list()).toHaveLength(1);
    } finally {
      await reopened.dispose();
    }
  } finally {
    await fiber.dispose();
    rmSync(fixture, { recursive: true, force: true });
  }
});

it('一次性导入失败时回滚记忆条目和迁移标记', async () => {
  const ctx = new Context();
  const fiber = await ctx.use(MemoryVectorService, { dbPath: ':memory:' }).await();
  try {
    const memory = ctx.memoryVector;
    const entry = { conversationId: 'source', messageId: 'one', text: 'example' };
    expect(() => memory.importHistoryOnce(() => [entry, { ...entry, messageId: '' }])).toThrow();
    expect(memory.hasImportedHistory()).toBe(false);
    expect(memory.list()).toEqual([]);
    memory.importHistoryOnce(() => [entry]);
    expect(memory.list()).toHaveLength(1);
  } finally {
    await fiber.dispose();
  }
});
