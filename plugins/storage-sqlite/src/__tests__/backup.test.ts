import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Context } from '@whikol/sdk';
import { expect, it, vi } from 'vitest';
import { dailyBackup, restoreBackup, scheduleDailyBackup } from '../backup.js';
import { SqliteStorageService } from '../index.js';

it('并发备份包含 WAL 已提交消息，保留七天，恢复到新库并拒绝覆盖', async () => {
  const root = await mkdtemp(join(tmpdir(), 'whikol-backup-'));
  const database = join(root, 'whikol.db');
  const ctx = new Context();
  const fiber = await ctx.use(SqliteStorageService, { dbPath: database }).await();
  try {
    const conversation = await ctx.storage!.createConversation({ title: '备份验收' });
    await ctx.storage!.addMessage({ conversationId: conversation.id, message: {
      role: 'user', content: [{ type: 'text', text: '已提交' }],
    } });
    const date = (offset: number) => new Date(Date.now() + offset * 86400000);
    const [first, duplicate] = await Promise.all([dailyBackup(database, date(1)), dailyBackup(database, date(1))]);
    expect(first).toBe(duplicate);
    for (let day = 2; day <= 8; day++) await dailyBackup(database, date(day));
    const names = await readdir(dirname(first));
    expect(names.filter(name => name.endsWith('.sqlite'))).toHaveLength(7);
    const restored = join(root, 'restored.db');
    await restoreBackup(join(dirname(first), names.filter(name => name.endsWith('.sqlite')).sort().at(-1)!), restored);
    const reader = new DatabaseSync(restored, { readOnly: true });
    try {
      expect(reader.prepare('SELECT content FROM messages').get()?.content).toContain('已提交');
    } finally { reader.close(); }
    await expect(restoreBackup(restored, database)).rejects.toThrow('已存在');
  } finally { await fiber.dispose(); }
});

it('每日备份失败只报告固定事件，失败后下一轮仍可重试', async () => {
  const root = await mkdtemp(join(tmpdir(), 'whikol-backup-retry-'));
  const seed = join(root, 'seed.db');
  const ctx = new Context();
  const fiber = await ctx.use(SqliteStorageService, { dbPath: seed }).await();
  await fiber.dispose();
  const database = join(root, 'private-path-missing.db');
  const failed = vi.fn();
  const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const stop = scheduleDailyBackup(database, 'history', failed);
  try {
    await vi.waitFor(() => expect(failed).toHaveBeenCalledTimes(1));
    expect(failed).toHaveBeenCalledWith();
    expect(stderr).not.toHaveBeenCalled();
    // 恢复真实可用数据库，确认首次失败没有把当天错误标记为已完成。
    await restoreBackup(seed, database);
    await vi.advanceTimersByTimeAsync(60_000);
    await stop();
    expect(failed).toHaveBeenCalledTimes(1);
    const names = await readdir(join(root, 'backups', 'private-path-missing.db'));
    expect(names).toContain(new Date().toISOString().slice(0, 10) + '.sqlite');
  } finally {
    await stop();
    vi.useRealTimers();
    stderr.mockRestore();
  }
});

it('独立备份调度的默认诊断不输出原始异常与数据库路径', async () => {
  const root = await mkdtemp(join(tmpdir(), 'whikol-backup-redaction-'));
  const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
  const stop = scheduleDailyBackup(join(root, 'private-database-missing.db'), 'history');
  try {
    await vi.waitFor(() => expect(stderr).toHaveBeenCalledOnce());
    expect(stderr).toHaveBeenCalledWith('SQLite 每日备份失败');
  } finally {
    await stop();
    stderr.mockRestore();
  }
});
