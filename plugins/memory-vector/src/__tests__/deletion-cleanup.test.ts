import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Context } from '@whikol/sdk';
import { expect, it } from 'vitest';
import { MemoryVectorService } from '../index.js';

it('精确双ID清理不碰同消息ID的独立来源，整批失败回滚后可幂等重试', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'whikol-purge-')), 'memory.db');
  const ctx = new Context();
  const fiber = await ctx.use(MemoryVectorService, { dbPath: path }).await();
  const memory = ctx.memoryVector;
  const connection = new DatabaseSync(path);
  try {
    memory.put({ conversationId: 'target', messageId: 'first', text: 'first note' });
    memory.put({ conversationId: 'target', messageId: 'second', text: 'second note' });
    const independent = memory.put({ conversationId: 'independent', messageId: 'first', text: 'independent edited note' });
    const before = memory.list();
    // 在第二个目标制造真实SQLite失败，证明不是仅回滚计数或靠内存快照伪装原子性。
    connection.exec(`CREATE TRIGGER reject_second BEFORE DELETE ON memory_entries_v1
      WHEN OLD.message_id='second' BEGIN SELECT RAISE(ABORT,'fixture refusal'); END`);
    const targets = [{ kind: 'message' as const, conversationId: 'target', messageId: 'first' },
      { kind: 'message' as const, conversationId: 'target', messageId: 'second' }];
    expect(() => memory.purgeDeletedTargets(targets)).toThrow('fixture refusal');
    expect(memory.list()).toEqual(before);
    connection.exec('DROP TRIGGER reject_second');
    expect(memory.purgeDeletedTargets(targets)).toBe(2);
    expect(memory.list()).toEqual([independent]);
    expect(memory.purgeDeletedTargets(targets)).toBe(0);
  } finally { connection.close(); await fiber.dispose(); }
});
