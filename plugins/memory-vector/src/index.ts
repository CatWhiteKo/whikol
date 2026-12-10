import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Service, type Context, type DeletionTarget } from '@whikol/sdk';
import { getLoadablePath } from 'sqlite-vec';
import { embedText } from './embedding.js';

export interface MemoryEntry {
  id: string;
  conversationId: string;
  messageId: string;
  text: string;
  createdAt: string;
}

export type MemoryInput = Pick<MemoryEntry, 'conversationId' | 'messageId' | 'text'>;
export type MemoryConversationSnapshot = ReadonlyArray<MemoryEntry & { embedding: Uint8Array }>;
export class MemoryRestoreConflict extends Error {
  constructor() { super('memory-exists'); this.name = 'MemoryRestoreConflict'; }
}
export interface MemoryConfig { dbPath: string }
declare module 'cordis' {
  interface Context { memoryVector: MemoryVectorService }
}

const fields = 'id, conversation_id AS conversationId, message_id AS messageId, text, created_at AS createdAt';
const minimumSimilarity = 0.2;

function embedded(text: string) {
  if (!text.trim()) throw new Error('记忆内容不能为空');
  const vector = embedText(text);
  return Buffer.from(vector.buffer);
}

export class MemoryVectorService extends Service {
  private readonly db: DatabaseSync;

  constructor(ctx: Context, { dbPath }: MemoryConfig) {
    super(ctx, 'memoryVector');
    if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath, { allowExtension: true });
    ctx.effect(() => () => this.db.close());
    // 只加载安装包提供的本地扩展，加载之后立即关闭动态扩展入口。
    this.db.loadExtension(getLoadablePath());
    this.db.enableLoadExtension(false);
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS memory_entries_v1 (
        id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, message_id TEXT NOT NULL,
        text TEXT NOT NULL, created_at TEXT NOT NULL,
        embedding BLOB NOT NULL CHECK (length(embedding) = 4096),
        UNIQUE (conversation_id, message_id)
      );
      CREATE TABLE IF NOT EXISTS memory_migrations (name TEXT PRIMARY KEY);
    `);
  }

  list(): MemoryEntry[] {
    return this.db.prepare(`SELECT ${fields} FROM memory_entries_v1 ORDER BY created_at DESC, id`).all() as unknown as MemoryEntry[];
  }

  hasImportedHistory(): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM memory_migrations WHERE name=?').get('import-history-v1'));
  }

  importHistoryOnce(read: () => Iterable<MemoryInput>): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const marker = 'import-history-v1';
      const started = this.db.prepare('INSERT OR IGNORE INTO memory_migrations (name) VALUES (?)').run(marker);
      if (Number(started.changes) > 0) {
        // 导入和标记同时提交。读取中断时完整回滚，下一次打开能重新尝试。
        const insert = this.db.prepare(`INSERT INTO memory_entries_v1
          (id, conversation_id, message_id, text, created_at, embedding) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (conversation_id, message_id) DO NOTHING`);
        for (const entry of read()) {
          if (!entry.conversationId.trim() || !entry.messageId.trim()) throw new Error('历史消息缺少来源');
          insert.run(randomUUID(), entry.conversationId, entry.messageId, entry.text, new Date().toISOString(), embedded(entry.text));
        }
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  put({ conversationId, messageId, text }: MemoryInput): MemoryEntry {
    if (!conversationId.trim() || !messageId.trim()) throw new Error('记忆缺少来源会话或消息');
    // 以消息来源去重，让重试替换原记录，同时保留条目 ID 和首次写入时间。
    const row = this.db.prepare(`
      INSERT INTO memory_entries_v1 (id, conversation_id, message_id, text, created_at, embedding)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (conversation_id, message_id)
      DO UPDATE SET text=excluded.text, embedding=excluded.embedding RETURNING ${fields}
    `).get(randomUUID(), conversationId, messageId, text, new Date().toISOString(), embedded(text));
    return row as unknown as MemoryEntry;
  }

  update(id: string, text: string): MemoryEntry | undefined {
    // 正文和向量在同一行更新，避免旧内容仍然命中新查询。
    return this.db.prepare(`UPDATE memory_entries_v1 SET text=?, embedding=? WHERE id=? RETURNING ${fields}`)
      .get(text, embedded(text), id) as unknown as MemoryEntry | undefined;
  }

  remove(id: string): boolean {
    return Number(this.db.prepare('DELETE FROM memory_entries_v1 WHERE id=?').run(id).changes) > 0;
  }

  clearConversation(id: string): number {
    return Number(this.db.prepare('DELETE FROM memory_entries_v1 WHERE conversation_id=?').run(id).changes);
  }

  purgeDeletedTargets(targets: readonly DeletionTarget[]): number {
    if (!targets.length) return 0;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const conversation = this.db.prepare('DELETE FROM memory_entries_v1 WHERE conversation_id=?');
      const message = this.db.prepare('DELETE FROM memory_entries_v1 WHERE conversation_id=? AND message_id=?');
      let removed = 0;
      // 只服从仍然有效的明确删除目标，不以来源缺失猜删独立记忆，也不重建或覆盖人工编辑。
      for (const target of targets) removed += Number(target.kind === 'conversation'
        ? conversation.run(target.conversationId).changes
        : message.run(target.conversationId, target.messageId).changes);
      this.db.exec('COMMIT');
      return removed;
    } catch (error) {
      // 整批失败须保留原向量；下次启动重试相同目标，不需要跨库提交或新增清理标记。
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  takeConversation(id: string): MemoryConversationSnapshot {
    return this.takeEntries(id);
  }

  takeMessage(conversationId: string, messageId: string): MemoryConversationSnapshot {
    return this.takeEntries(conversationId, messageId);
  }

  private takeEntries(id: string, messageId?: string): MemoryConversationSnapshot {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const where = messageId === undefined ? 'conversation_id=?' : 'conversation_id=? AND message_id=?';
      const params = messageId === undefined ? [id] : [id, messageId];
      // 保存实际存在的条目及原向量，不能从消息重建并复活用户先前单独删除的记忆。
      const rows = this.db.prepare(`SELECT ${fields}, embedding FROM memory_entries_v1 WHERE ${where} ORDER BY created_at,id`)
        .all(...params) as unknown as Array<MemoryEntry & { embedding: Uint8Array }>;
      const snapshot = rows.map(row => ({ ...row, embedding: Uint8Array.from(row.embedding) }));
      this.db.prepare(`DELETE FROM memory_entries_v1 WHERE ${where}`).run(...params);
      this.db.exec('COMMIT');
      return snapshot;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  restoreConversation(snapshot: MemoryConversationSnapshot): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const exists = this.db.prepare('SELECT 1 FROM memory_entries_v1 WHERE id=? OR (conversation_id=? AND message_id=?)');
      const insert = this.db.prepare(`INSERT INTO memory_entries_v1
        (id,conversation_id,message_id,text,created_at,embedding) VALUES (?,?,?,?,?,?)`);
      for (const entry of snapshot) {
        if (exists.get(entry.id, entry.conversationId, entry.messageId)) throw new MemoryRestoreConflict();
        insert.run(entry.id, entry.conversationId, entry.messageId, entry.text, entry.createdAt, entry.embedding);
      }
      // 不走 put/upsert，其他来源的记忆或用户在删除后产生的修改不能被撤销覆盖。
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  search(query: string, k: number, excludeConversationId?: string): MemoryEntry[] {
    if (!Number.isSafeInteger(k) || k < 0) throw new Error('检索数量必须是非负整数');
    if (k === 0 || !query.trim()) return [];
    // 先限定其他会话、过滤低相关结果，再取 Top-K。余弦距离由原生扩展计算。
    const rows = this.db.prepare(`WITH ranked AS MATERIALIZED (
      SELECT *, vec_distance_cosine(embedding, ?) AS distance FROM memory_entries_v1
      WHERE (? IS NULL OR conversation_id <> ?)
    ) SELECT ${fields} FROM ranked WHERE distance <= ?
      ORDER BY distance, created_at DESC, id LIMIT ?`)
      .all(embedded(query), excludeConversationId ?? null, excludeConversationId ?? null, 1 - minimumSimilarity, k);
    return rows as unknown as MemoryEntry[];
  }
}
