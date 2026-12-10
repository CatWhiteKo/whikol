import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, open, readdir, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

function existsError(error: unknown, code: string) {
  return (error as NodeJS.ErrnoException)?.code === code;
}

export type DatabaseKind = 'history' | 'memory';

function checkDatabase(file: string, kind: DatabaseKind) {
  const database = new DatabaseSync(file);
  try {
    // 临时副本独占可写，发布前切回单文件模式，避免检查时生成临时 WAL 和共享内存。
    database.exec('PRAGMA journal_mode=DELETE');
    if (database.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw new Error('SQLite 完整性检查失败');
    if (database.prepare('PRAGMA foreign_key_check').get()) throw new Error('SQLite 外键检查失败');
    // 阻止把其他 SQLite 应用的备份误当作聊天数据库恢复。
    const tables = kind === 'memory' ? ['memory_entries_v1', 'memory_migrations'] : ['agents', 'conversations', 'messages', 'providers'];
    for (const table of tables) {
      if (!database.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table)) {
        throw new Error('备份缺少 Whikol 数据表 ' + table);
      }
    }
  } finally {
    database.close();
  }
}

async function publishSnapshot(source: string, destination: string, kind: DatabaseKind) {
  const directory = dirname(destination);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, '.whikol-' + randomUUID() + '.tmp');
  const handle = await open(temporary, 'wx', 0o600);
  await handle.close();
  try {
    const database = new DatabaseSync(source, { readOnly: true });
    try {
      await backup(database, temporary);
    } finally {
      database.close();
    }
    checkDatabase(temporary, kind);
    // 同卷硬链接原子发布已完成的文件，并在已有同名目标时失败。
    await link(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
}

function backupDirectory(database: string) {
  return join(dirname(database), 'backups', basename(database));
}

export async function dailyBackup(database: string, now = new Date(), kind: DatabaseKind = 'history') {
  const today = now.toISOString().slice(0, 10);
  const directory = backupDirectory(database);
  const target = join(directory, today + '.sqlite');
  const existing = await lstat(target).catch(error => {
    if (!existsError(error, 'ENOENT')) throw error;
    return undefined;
  });
  if (existing && !existing.isFile()) throw new Error('备份目标不是普通文件');
  if (!existing) {
    await publishSnapshot(database, target, kind).catch(error => {
      if (!existsError(error, 'EEXIST')) throw error;
    });
  }
  // 按 UTC 自然日保留今天及前六天，只清理本数据库命名空间下的每日快照。
  const cutoff = new Date(Date.parse(today) - 6 * 86400000).toISOString().slice(0, 10);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isFile() && /^\d{4}-\d{2}-\d{2}\.sqlite$/.test(entry.name) && entry.name.slice(0, 10) < cutoff) {
      await rm(join(directory, entry.name), { force: true });
    }
  }
  return target;
}

export async function restoreBackup(source: string, destination: string, kind: DatabaseKind = 'history') {
  // 恢复只创建新库；遗留 WAL 或回滚日志也可能影响新库，必须显式拒绝。
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const item = await lstat(destination + suffix).catch(error => {
      if (!existsError(error, 'ENOENT')) throw error;
      return undefined;
    });
    if (item) throw new Error('恢复目标或 SQLite 日志已存在，请选择新的数据库路径');
  }
  await publishSnapshot(source, destination, kind);
}

export function scheduleDailyBackup(path: string, kind: DatabaseKind,
  onError: () => void = () => console.error('SQLite 每日备份失败')) {
  let inFlight: Promise<void> | undefined;
  let lastDay = '';
  const runDaily = () => {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    if (today === lastDay || inFlight) return;
    inFlight = dailyBackup(path, now, kind).then(() => { lastDay = today; })
      // 备份异常可能携带数据库路径与系统信息，只让调用方记录固定失败事件；失败不推进日期，下次仍重试。
      .catch(() => onError())
      .finally(() => { inFlight = undefined; });
  };
  const timer = path === ':memory:' ? undefined : setInterval(runDaily, 60_000);
  if (timer) { timer.unref(); runDaily(); }
  return async () => {
    clearInterval(timer);
    await inFlight;
  };
}
