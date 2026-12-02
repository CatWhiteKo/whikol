import { AgentInUseError, AgentInputSchema, MessageSchema, type Agent, type AgentInput, type ContentPart, type Conversation, type MessageRole, type TokenUsage } from '@whikol/core';
import {
  Service,
  type AddMessageInput,
  type Context,
  type CreateConversationInput,
  type StorageService,
  type StoredMessage,
  type SyncHistory,
  type ConversationSnapshot,
  ConversationRestoreConflict,
  type DeletedMessageSnapshot,
  MessageProtocolConflict,
  hasBalancedToolMessages,
  activeDeletionEvents,
  activeDeletionTargets,
  mergeDeletionEvents,
  type DeletionEvent,
  type DeletionTarget,
  type SyncApplyReceipt,
} from '@whikol/sdk';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { drizzle, type SqliteRemoteDatabase } from 'drizzle-orm/sqlite-proxy';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import * as schema from './schema.js';
import { PreferencesSchema, PreferenceVersionsSchema, type Preferences, type PreferenceVersions } from '@whikol/core';
import { scheduleDailyBackup } from './backup.js';
export { restoreBackup, scheduleDailyBackup } from './backup.js';

export interface SqliteStorageConfig {
  onBackupError?: () => void;
  onQueryComplete?: (startedAt: number) => void;
  dbPath: string;
}

const INIT_SQL = `
CREATE TABLE IF NOT EXISTS sync_deletion_events (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS portable_preferences (
  name TEXT PRIMARY KEY CHECK(name IN ('theme','language')),
  value TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  system_prompt TEXT NOT NULL,
  provider_id TEXT,
  model_id TEXT,
  allowed_tools TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  agent_id TEXT,
  model_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  provider_id TEXT,
  model_id TEXT,
  token_usage TEXT,
  latency_ms INTEGER,
  created_at TEXT NOT NULL,
  parent_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_conversations_agent ON conversations(agent_id);

-- 旧版 conversations 已有 agent_id，触发器可兼容现有表且无需重写会话历史。
CREATE TRIGGER IF NOT EXISTS valid_agent_on_insert BEFORE INSERT ON conversations
WHEN NEW.agent_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM agents WHERE id = NEW.agent_id)
BEGIN SELECT RAISE(ABORT, 'unknown conversation agent'); END;
CREATE TRIGGER IF NOT EXISTS valid_agent_on_update BEFORE UPDATE OF agent_id ON conversations
WHEN NEW.agent_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM agents WHERE id = NEW.agent_id)
BEGIN SELECT RAISE(ABORT, 'unknown conversation agent'); END;
CREATE TRIGGER IF NOT EXISTS restrict_bound_agent BEFORE DELETE ON agents
WHEN EXISTS (SELECT 1 FROM conversations WHERE agent_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'agent in use'); END;

CREATE TABLE IF NOT EXISTS providers (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  config TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
`;

function bindParams(params: unknown[]): SQLInputValue[] {
  return params.map((p) => {
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (p === undefined) return null;
    return p as SQLInputValue;
  });
}

export class SqliteStorageService extends Service implements StorageService {
  private readonly sqlite: DatabaseSync;
  private readonly db: SqliteRemoteDatabase<typeof schema>;
  private lastChanges = 0;

  private readEvents(): DeletionEvent[] {
    return this.sqlite.prepare('SELECT payload FROM sync_deletion_events ORDER BY id').all()
      .map(row => JSON.parse(row.payload as string) as DeletionEvent);
  }

  private saveEvents(events: readonly DeletionEvent[]): void {
    const insert = this.sqlite.prepare('INSERT OR IGNORE INTO sync_deletion_events(id,payload) VALUES (?,?)');
    for (const event of events) insert.run(event.id, JSON.stringify(event));
  }

  private assertLive(conversationId: string, messageId?: string): void {
    if (activeDeletionTargets(this.readEvents()).some(target => target.conversationId === conversationId &&
      (target.kind === 'conversation' || target.messageId === messageId)))
      throw new ConversationRestoreConflict('conversation-changed');
  }

  private captureState(): Record<string, Record<string, SQLInputValue>[]> {
    return Object.fromEntries(['conversations', 'messages', 'portable_preferences', 'sync_deletion_events'].map(table => {
      const statement = this.sqlite.prepare(`SELECT rowid,* FROM ${table} ORDER BY rowid`);
      statement.setReadBigInts(true);
      return [table, statement.all() as Record<string, SQLInputValue>[]];
    }));
  }

  private receipt(before: ReturnType<SqliteStorageService['captureState']>, after: ReturnType<SqliteStorageService['captureState']>, deletedTargets: readonly DeletionTarget[] = []): SyncApplyReceipt {
    const encode = (value: unknown) => JSON.stringify(value, (_key, item: unknown) => typeof item === 'bigint' ? { bigint: item.toString() } : item);
    let consumed = false;
    return { deletedTargets, rollback: () => {
      this.sqlite.exec('BEGIN IMMEDIATE');
      try {
        // 补偿只允许紧随原操作；有任何新写入时拒绝覆盖并让协调器保留故障上下文。
        if (consumed || encode(this.captureState()) !== encode(after)) throw new ConversationRestoreConflict('conversation-changed');
        const changed = new Map<string, Set<SQLInputValue>>();
        for (const table of Object.keys(before)) {
          const key = table === 'portable_preferences' ? 'name' : 'id';
          const left = new Map(before[table].map(row => [row[key], row]));
          const right = new Map(after[table].map(row => [row[key], row]));
          changed.set(table, new Set([...left.keys(), ...right.keys()].filter(id => encode(left.get(id)) !== encode(right.get(id)))));
        }
        const remove = (table: string, onlyNew = false) => {
          const key = table === 'portable_preferences' ? 'name' : 'id';
          const previous = new Set(before[table].map(row => row[key]));
          for (const id of changed.get(table)!) if (!onlyNew || !previous.has(id)) this.sqlite.prepare(`DELETE FROM ${table} WHERE ${key}=?`).run(id);
        };
        const restore = (table: string) => {
          const key = table === 'portable_preferences' ? 'name' : 'id';
          for (const row of before[table]) {
            if (!changed.get(table)!.has(row[key])) continue;
            const columns = Object.keys(row);
            const updates = columns.filter(column => column !== key).map(column => `${column}=excluded.${column}`).join(',');
            this.sqlite.prepare(`INSERT INTO ${table}(${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')}) ON CONFLICT(${key}) DO UPDATE SET ${updates}`)
              .run(...columns.map(column => row[column]));
          }
        };
        remove('messages'); remove('conversations', true);
        restore('conversations'); restore('messages');
        for (const table of ['portable_preferences', 'sync_deletion_events']) { remove(table); restore(table); }
        this.sqlite.exec('COMMIT');
        consumed = true;
      } catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
    } };
  }

  exportSyncHistory(): SyncHistory {
    this.sqlite.exec('BEGIN');
    try {
      const ids = this.sqlite.prepare('SELECT id FROM conversations ORDER BY id').all();
      const snapshots = ids.map(row => this.readConversationSnapshot(row.id as string)!);
      const result: SyncHistory = { protocolVersion: 2, deletionEvents: this.readEvents(),
        conversations: snapshots.map(snapshot => snapshot.conversation), messages: snapshots.flatMap(snapshot => [...snapshot.messages]),
        preferences: this.getPreferences() };
      this.sqlite.exec('COMMIT');
      return result;
    } catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
  }

  constructor(ctx: Context, config: SqliteStorageConfig) {
    super(ctx, 'storage');
    if (config.dbPath !== ':memory:') {
      mkdirSync(dirname(config.dbPath), { recursive: true });
    }
    this.sqlite = new DatabaseSync(config.dbPath);
    this.sqlite.exec('PRAGMA journal_mode = WAL;');
    this.sqlite.exec('PRAGMA foreign_keys = ON;');
    this.sqlite.exec(INIT_SQL);

    this.db = drizzle(
      async (sql, params, method) => {
        const startedAt = performance.now();
        try {
        const stmt = this.sqlite.prepare(sql);
        const bound = bindParams(params);
        if (method === 'run') {
          const res = stmt.run(...bound);
          this.lastChanges = Number(res.changes);
          return { rows: [] };
        }
        if (method === 'get') {
          const row = stmt.get(...bound) as Record<string, unknown> | undefined;
          // Drizzle 用缺失值识别空查询，空数组会被映射成没有主键的记录。
          return { rows: row ? Object.values(row) : undefined! };
        }
        const rows = stmt.all(...bound) as Record<string, unknown>[];
        return { rows: rows.map((r) => Object.values(r)) };
        } finally {
          // 仅传入单调时钟起点。SQL 文本、绑定值和结果均留在存储插件。
          config.onQueryComplete?.(startedAt);
        }
      },
      { schema },
    );

    const stopBackup = scheduleDailyBackup(config.dbPath, 'history', config.onBackupError);
    ctx.effect(() => async () => {
      await stopBackup();
      this.sqlite.close();
    });
  }

  recoverInterruptedToolCalls(): { recoveredConversations: number; recoveredCalls: number; skippedConversations: number } {
    const summary = { recoveredConversations: 0, recoveredCalls: 0, skippedConversations: 0 };
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const ids = this.sqlite.prepare('SELECT id FROM conversations ORDER BY id').all();
      for (const row of ids) {
        const snapshot = this.readConversationSnapshot(row.id as string)!;
        if (hasBalancedToolMessages(snapshot.messages)) continue;
        const pending = new Set<string>();
        let damaged = false;
        for (const message of snapshot.messages) {
          if (!MessageSchema.safeParse(message).success) { damaged = true; break; }
          const uses = message.content.filter(part => part.type === 'tool_use');
          const results = message.content.filter(part => part.type === 'tool_result');
          if (message.role === 'tool') {
            if (!results.length || results.length !== message.content.length) { damaged = true; break; }
            for (const result of results) {
              if (!pending.delete(result.toolUseId)) { damaged = true; break; }
            }
          } else {
            // 非工具消息出现在尚未配对的调用之后，已不是确定的尾部中断，不能擅自改写。
            if (pending.size || results.length || (uses.length && message.role !== 'assistant')) { damaged = true; break; }
            for (const use of uses) {
              if (!use.id || pending.has(use.id)) { damaged = true; break; }
              pending.add(use.id);
            }
          }
          if (damaged) break;
        }
        const latest = Date.parse(snapshot.messages.at(-1)?.createdAt ?? '');
        const previous = Date.parse(snapshot.conversation.updatedAt);
        if (damaged || !pending.size || !Number.isFinite(latest) || !Number.isFinite(previous)) {
          summary.skippedConversations++;
          continue;
        }
        // 不重执行任何工具。硬中断前的副作用无法判断，错误结果必须明确“可能已执行”。
        const content = [...pending].map(toolUseId => ({ type: 'tool_result' as const, toolUseId,
          content: '上次运行中断，工具可能已执行，结果未知', isError: true }));
        const createdAt = new Date(Math.max(Date.now(), latest)).toISOString();
        this.sqlite.prepare(`INSERT INTO messages(id,conversation_id,role,content,created_at)
          VALUES (?,?, 'tool', ?,?)`).run(randomUUID(), snapshot.conversation.id, JSON.stringify(content), createdAt);
        const updatedAt = new Date(Math.max(Date.parse(createdAt), previous + 1)).toISOString();
        this.sqlite.prepare('UPDATE conversations SET updated_at=? WHERE id=?').run(updatedAt, snapshot.conversation.id);
        if (!hasBalancedToolMessages(this.readConversationSnapshot(snapshot.conversation.id)!.messages)) throw new MessageProtocolConflict();
        summary.recoveredConversations++;
        summary.recoveredCalls += content.length;
      }
      // 所有恢复消息与会话版本一起提交；崩溃发生在提交前可安全重试，提交后检测配对即为幂等。
      this.sqlite.exec('COMMIT');
      return summary;
    } catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
  }

  getPreferences(): PreferenceVersions {
    const rows = this.sqlite.prepare('SELECT name,value,updated_at FROM portable_preferences').all();
    return PreferenceVersionsSchema.parse(Object.fromEntries(rows.map(row => [row.name, { value: row.value, updatedAt: row.updated_at }])));
  }

  patchPreferences(input: Preferences): void {
    const patch = PreferencesSchema.parse(input);
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const current = this.getPreferences();
      for (const key of ['theme', 'language'] as const) {
        const value = patch[key];
        if (!value || current[key]?.value === value) continue;
        // 系统时钟回拨或同毫秒修改，也要让当前字段的新版本前进。
        const updated = Math.max(Date.now(), current[key] ? Date.parse(current[key].updatedAt) + 1 : 0);
        this.sqlite.prepare('INSERT OR REPLACE INTO portable_preferences VALUES (?,?,?)').run(key, value, new Date(updated).toISOString());
      }
      this.sqlite.exec('COMMIT');
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  async listAgents(): Promise<Agent[]> {
    const rows = await this.db.select().from(schema.agents).orderBy(asc(schema.agents.name), asc(schema.agents.id)).all();
    return rows.map(row => this.toAgent(row));
  }

  async getAgent(id: string): Promise<Agent | undefined> {
    const row = await this.db.select().from(schema.agents).where(eq(schema.agents.id, id)).get();
    return row && this.toAgent(row);
  }

  async createAgent(input: AgentInput): Promise<Agent> {
    const record = { ...AgentInputSchema.parse(input), id: randomUUID() };
    await this.db.insert(schema.agents).values(record);
    return record;
  }

  async updateAgent(id: string, input: AgentInput): Promise<Agent | undefined> {
    const values = AgentInputSchema.parse(input);
    // 完整替换时，省略旧模型或 Provider 即表示清除绑定。
    const row = await this.db.update(schema.agents).set({
      ...values, providerId: values.providerId ?? null, modelId: values.modelId ?? null,
    }).where(eq(schema.agents.id, id)).returning().get();
    return row && this.toAgent(row);
  }

  async deleteAgent(id: string): Promise<boolean> {
    // 单条删除语句保证并发安全，再将数据库约束错误映射为 API 可识别的类型。
    try {
      const result = this.sqlite.prepare('DELETE FROM agents WHERE id = ?').run(id);
      return result.changes !== 0;
    } catch (error) {
      if (error instanceof Error && error.message === 'agent in use') throw new AgentInUseError();
      throw error;
    }
  }

  private toAgent(row: typeof schema.agents.$inferSelect): Agent {
    return { ...row, providerId: row.providerId ?? undefined, modelId: row.modelId ?? undefined };
  }

  async createConversation(input: CreateConversationInput = {}): Promise<Conversation> {
    if (input.id) this.assertLive(input.id);
    const now = new Date().toISOString();
    const record = {
      id: input.id ?? randomUUID(),
      title: input.title ?? 'New Chat',
      agentId: input.agentId ?? null,
      modelId: input.modelId ?? null,
      createdAt: now,
      updatedAt: now,
      pinned: false,
      archived: false,
    };
    await this.db.insert(schema.conversations).values(record);
    return this.toConversation(record);
  }

  async getConversation(id: string): Promise<Conversation | undefined> {
    const row = await this.db
      .select()
      .from(schema.conversations)
      .where(eq(schema.conversations.id, id))
      .get();
    return row ? this.toConversation(row) : undefined;
  }

  async listConversations(options?: { includeArchived?: boolean; query?: string }): Promise<Conversation[]> {
    const query = options?.query?.trim();
    // 在库内检索正文，只返回去重后的会话；图片编码和工具调用元数据不属于可读正文。
    const matches = query ? sql`(
      instr(lower(${schema.conversations.title}), lower(${query})) > 0
      OR EXISTS (
        SELECT 1 FROM messages AS search_message, json_each(search_message.content) AS search_part
        WHERE search_message.conversation_id = ${schema.conversations.id}
          AND instr(lower(CASE
            WHEN json_extract(search_part.value, '$.type') IN ('text', 'thinking')
              THEN json_extract(search_part.value, '$.text')
            WHEN json_extract(search_part.value, '$.type') = 'tool_result'
              THEN json_extract(search_part.value, '$.content')
            ELSE '' END), lower(${query})) > 0
      )
    )` : undefined;
    const rows = await this.db
      .select()
      .from(schema.conversations)
      .where(and(options?.includeArchived ? undefined : eq(schema.conversations.archived, false), matches))
      .orderBy(desc(schema.conversations.pinned), desc(schema.conversations.updatedAt))
      .all();
    return rows.map((r) => this.toConversation(r));
  }

  async updateConversation(
    id: string,
    patch: Partial<Pick<Conversation, 'title' | 'modelId' | 'pinned' | 'archived'>> & { agentId?: string | null },
  ): Promise<Conversation | undefined> {
    const existing = await this.getConversation(id);
    if (!existing) return undefined;

    const updatedAt = new Date().toISOString();
    await this.db
      .update(schema.conversations)
      .set({
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.agentId !== undefined ? { agentId: patch.agentId } : {}),
        ...(patch.modelId !== undefined ? { modelId: patch.modelId } : {}),
        ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
        ...(patch.archived !== undefined ? { archived: patch.archived } : {}),
        updatedAt,
      })
      .where(eq(schema.conversations.id, id));

    return this.getConversation(id);
  }

  async deleteConversation(id: string): Promise<boolean> {
    return !!this.takeConversation(id);
  }

  private readConversationSnapshot(id: string): ConversationSnapshot | undefined {
      const row = this.sqlite.prepare(`SELECT id, title, agent_id AS agentId, model_id AS modelId,
        created_at AS createdAt, updated_at AS updatedAt, pinned, archived FROM conversations WHERE id=?`)
        .get(id) as typeof schema.conversations.$inferSelect | undefined;
      let snapshot: ConversationSnapshot | undefined;
      if (row) {
        const messages = this.sqlite.prepare(`SELECT id, conversation_id AS conversationId, role, content,
          provider_id AS providerId, model_id AS modelId, token_usage AS tokenUsage, latency_ms AS latencyMs,
          created_at AS createdAt, parent_id AS parentId FROM messages WHERE conversation_id=? ORDER BY created_at,rowid`)
          .all(id) as unknown as Array<typeof schema.messages.$inferSelect>;
        snapshot = { conversation: this.toConversation(row), messages: messages.map(message => this.toStoredMessage(message)) };
      }
      return snapshot;
  }

  snapshotConversation(id: string): ConversationSnapshot | undefined {
    // 分支只读取同一事务时点的元数据和消息；返回后原会话变化不会篡改这份副本。
    this.sqlite.exec('BEGIN');
    try {
      const snapshot = this.readConversationSnapshot(id);
      this.sqlite.exec('COMMIT');
      return snapshot;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  takeConversation(id: string): ConversationSnapshot | undefined {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const before = this.captureState();
      const snapshot = this.readConversationSnapshot(id);
      if (snapshot) {
        snapshot.deleteId = randomUUID();
        this.saveEvents([{ id: snapshot.deleteId, type: 'delete', target: { kind: 'conversation', conversationId: id } }]);
        this.sqlite.prepare('DELETE FROM conversations WHERE id=?').run(id);
        snapshot.rollbackDeletion = this.receipt(before, this.captureState()).rollback;
      }
      this.sqlite.exec('COMMIT');
      return snapshot;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  restoreConversation(snapshot: ConversationSnapshot, advanceVersion = true): Conversation {
    if (!advanceVersion && snapshot.rollbackDeletion) {
      snapshot.rollbackDeletion();
      return snapshot.conversation;
    }
    const original = snapshot.conversation;
    const updatedAt = advanceVersion
      ? new Date(Math.max(Date.now(), Date.parse(original.updatedAt) + 1)).toISOString()
      : original.updatedAt;
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const events = this.readEvents();
      const active = activeDeletionEvents(events).filter(event => event.target.conversationId === original.id &&
        (event.target.kind === 'conversation' || snapshot.messages.some(message => event.target.kind === 'message' && event.target.messageId === message.id)));
      if (active.some(event => event.id !== snapshot.deleteId)) throw new ConversationRestoreConflict('conversation-changed');
      if (snapshot.deleteId) {
        if (!active.some(event => event.id === snapshot.deleteId)) throw new ConversationRestoreConflict('conversation-changed');
        this.saveEvents(mergeDeletionEvents(events, [...events, { id: randomUUID(), type: 'restore', deleteId: snapshot.deleteId }]));
      }
      if (this.sqlite.prepare('SELECT 1 FROM conversations WHERE id=?').get(original.id)) {
        throw new ConversationRestoreConflict('conversation-exists');
      }
      if (original.agentId && !this.sqlite.prepare('SELECT 1 FROM agents WHERE id=?').get(original.agentId)) {
        throw new ConversationRestoreConflict('agent-missing');
      }
      const collision = this.sqlite.prepare('SELECT 1 FROM messages WHERE id=?');
      for (const message of snapshot.messages) {
        if (collision.get(message.id)) throw new ConversationRestoreConflict('message-exists');
        if (message.conversationId !== original.id) throw new Error('撤销快照包含其他会话的消息');
      }
      this.sqlite.prepare(`INSERT INTO conversations
        (id,title,agent_id,model_id,created_at,updated_at,pinned,archived) VALUES (?,?,?,?,?,?,?,?)`)
        .run(original.id, original.title, original.agentId ?? null, original.modelId ?? null,
          original.createdAt, updatedAt, Number(original.pinned), Number(original.archived));
      const insert = this.sqlite.prepare(`INSERT INTO messages
        (id,conversation_id,role,content,provider_id,model_id,token_usage,latency_ms,created_at,parent_id)
        VALUES (?,?,?,?,?,?,?,?,?,?)`);
      for (const message of snapshot.messages) {
        const metadata = message.metadata;
        insert.run(message.id, original.id, message.role, JSON.stringify(message.content), metadata?.providerId ?? null,
          metadata?.modelId ?? null, metadata?.tokens ? JSON.stringify(metadata.tokens) : null,
          metadata?.latencyMs ?? null, message.createdAt, message.parentId ?? null);
      }
      // 撤销仅追加这一份快照。严格 INSERT 遇到冲突全部回滚，绝不替换后来的同步或新建数据。
      this.sqlite.exec('COMMIT');
      return { ...original, updatedAt };
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  restoreDeletedConversation(snapshot: ConversationSnapshot): { conversation: Conversation; rollback(): void } {
    const before = this.captureState();
    const conversation = this.restoreConversation(snapshot);
    return { conversation, rollback: this.receipt(before, this.captureState()).rollback };
  }

  takeMessage(conversationId: string, messageId: string): DeletedMessageSnapshot | undefined {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const before = this.captureState();
      const snapshot = this.readConversationSnapshot(conversationId);
      const message = snapshot?.messages.find(item => item.id === messageId);
      let deleted: DeletedMessageSnapshot | undefined;
      if (snapshot && message) {
        const remaining = snapshot.messages.filter(item => item.id !== messageId);
        if (!hasBalancedToolMessages(remaining)) throw new MessageProtocolConflict();
        const statement = this.sqlite.prepare('SELECT rowid FROM messages WHERE conversation_id=? AND id=?');
        statement.setReadBigInts(true);
        const row = statement.get(conversationId, messageId)!;
        const deletedVersion = new Date(Math.max(Date.now(), Date.parse(snapshot.conversation.updatedAt) + 1)).toISOString();
        this.sqlite.prepare('DELETE FROM messages WHERE conversation_id=? AND id=?').run(conversationId, messageId);
        this.sqlite.prepare('UPDATE conversations SET updated_at=? WHERE id=?').run(deletedVersion, conversationId);
        this.saveEvents([{ id: randomUUID(), type: 'delete', target: { kind: 'message', conversationId, messageId } }]);
        deleted = { conversation: snapshot.conversation, deletedVersion, message, rowId: row.rowid as bigint, remaining,
          rollbackDeletion: this.receipt(before, this.captureState()).rollback };
      }
      this.sqlite.exec('COMMIT');
      return deleted;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  restoreMessage(snapshot: DeletedMessageSnapshot): void {
    if (snapshot.rollbackDeletion) { snapshot.rollbackDeletion(); return; }
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const current = this.readConversationSnapshot(snapshot.conversation.id)?.conversation;
      if (!current || JSON.stringify(current) !== JSON.stringify({ ...snapshot.conversation, updatedAt: snapshot.deletedVersion })) {
        throw new ConversationRestoreConflict('conversation-changed');
      }
      if (this.sqlite.prepare('SELECT 1 FROM messages WHERE id=? OR rowid=?').get(snapshot.message.id, snapshot.rowId)) {
        throw new ConversationRestoreConflict('message-exists');
      }
      const message = snapshot.message;
      const meta = message.metadata;
      // 显式恢复原 rowid，保证同一毫秒内的消息仍留在原位置，而非移至队尾。
      this.sqlite.prepare(`INSERT INTO messages
        (rowid,id,conversation_id,role,content,provider_id,model_id,token_usage,latency_ms,created_at,parent_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(snapshot.rowId, message.id, message.conversationId, message.role,
          JSON.stringify(message.content), meta?.providerId ?? null, meta?.modelId ?? null,
          meta?.tokens ? JSON.stringify(meta.tokens) : null, meta?.latencyMs ?? null, message.createdAt, message.parentId ?? null);
      this.sqlite.prepare('UPDATE conversations SET updated_at=? WHERE id=?').run(snapshot.conversation.updatedAt, snapshot.conversation.id);
      this.sqlite.exec('COMMIT');
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  async addMessage(input: AddMessageInput): Promise<StoredMessage> {
    const now = new Date().toISOString();
    const id = input.id ?? input.message.id ?? randomUUID();
    this.assertLive(input.conversationId, id);
    const record = {
      id,
      conversationId: input.conversationId,
      role: input.message.role,
      content: JSON.stringify(input.message.content),
      providerId: input.message.metadata?.providerId ?? null,
      modelId: input.message.metadata?.modelId ?? null,
      tokenUsage: input.message.metadata?.tokens
        ? JSON.stringify(input.message.metadata.tokens)
        : null,
      latencyMs: input.message.metadata?.latencyMs ?? null,
      createdAt: now,
      parentId: input.parentId ?? null,
    };

    await this.db.insert(schema.messages).values(record);
    await this.db
      .update(schema.conversations)
      .set({ updatedAt: now })
      .where(eq(schema.conversations.id, input.conversationId));

    return this.toStoredMessage(record);
  }

  async listMessages(conversationId: string): Promise<StoredMessage[]> {
    const rows = await this.db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.conversationId, conversationId))
      .orderBy(asc(schema.messages.createdAt), sql`rowid`)
      .all();
    return rows.map((r) => this.toStoredMessage(r));
  }

  async importSyncHistory(incoming: SyncHistory, baseline: SyncHistory): Promise<void> {
    this.applySyncHistory(incoming, baseline);
  }

  applySyncHistory(incoming: SyncHistory, baseline: SyncHistory): SyncApplyReceipt {
    if (incoming.protocolVersion !== 2 || baseline.protocolVersion !== 2) throw new Error('不支持的同步协议版本');
    mergeDeletionEvents(baseline.deletionEvents);
    const originals = new Map(baseline.conversations.map(item => [item.id, item]));
    const removed = new Set<string>();
    const exists = this.sqlite.prepare('SELECT 1 FROM conversations WHERE id = ?');
    const insert = this.sqlite.prepare(`INSERT INTO conversations
      (id, title, agent_id, model_id, created_at, updated_at, pinned, archived) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    // 同毫秒内也可能有两次编辑，因此连同可编辑字段一起比较，并使用 IS 匹配空绑定。
    const update = this.sqlite.prepare(`UPDATE conversations SET
      title=?, agent_id=?, model_id=?, created_at=?, updated_at=?, pinned=?, archived=?
      WHERE id=? AND title=? AND agent_id IS ? AND model_id IS ? AND created_at=? AND updated_at=? AND pinned=? AND archived=?`);
    const values = (item: Conversation) => [
      item.title, item.agentId ?? null, item.modelId ?? null, item.createdAt, item.updatedAt,
      Number(item.pinned), Number(item.archived),
    ];
    const append = this.sqlite.prepare(`INSERT INTO messages
      (id, conversation_id, role, content, provider_id, model_id, token_usage, latency_ms, created_at, parent_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`);

    // 同步事务内不让出执行权，后续消息写入失败时，会话改动也必须回滚。
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const before = this.captureState();
      const events = mergeDeletionEvents(this.readEvents(), incoming.deletionEvents);
      this.saveEvents(events);
      const targets = activeDeletionTargets(events);
      const deletedConversations = new Set(targets.filter(target => target.kind === 'conversation').map(target => target.conversationId));
      const deletedMessages = new Set(targets.filter(target => target.kind === 'message').map(target => JSON.stringify([target.conversationId, target.messageId])));
      for (const item of incoming.conversations) {
        if (deletedConversations.has(item.id)) { removed.add(item.id); continue; }
        const original = originals.get(item.id);
        if (!exists.get(item.id)) {
          // v2 已有持久删除事件，不能再用“基线见过但当前缺失”阻止合法撤销后的恢复。
          insert.run(item.id, ...values(item));
        } else if (original && Date.parse(item.updatedAt) > Date.parse(original.updatedAt)) {
          update.run(...values(item), item.id, ...values(original));
        }
      }
      const settings = PreferenceVersionsSchema.parse(incoming.preferences ?? {});
      const current = this.getPreferences();
      for (const key of ['theme', 'language'] as const) {
        const winner = settings[key];
        const original = baseline.preferences?.[key];
        if (winner && original?.updatedAt === current[key]?.updatedAt && original?.value === current[key]?.value) {
          this.sqlite.prepare('INSERT OR REPLACE INTO portable_preferences VALUES (?,?,?)').run(key, winner.value, winner.updatedAt);
        }
      }
      for (const item of incoming.messages) {
        if (removed.has(item.conversationId) || deletedConversations.has(item.conversationId) ||
          deletedMessages.has(JSON.stringify([item.conversationId, item.id]))) continue;
        const meta = item.metadata;
        append.run(item.id, item.conversationId, item.role, JSON.stringify(item.content),
          meta?.providerId ?? null, meta?.modelId ?? null, meta?.tokens ? JSON.stringify(meta.tokens) : null,
          meta?.latencyMs ?? null, item.createdAt, item.parentId ?? null);
      }
      for (const target of targets) {
        if (target.kind === 'conversation') this.sqlite.prepare('DELETE FROM conversations WHERE id=?').run(target.conversationId);
        else {
          const result = this.sqlite.prepare('DELETE FROM messages WHERE conversation_id=? AND id=?').run(target.conversationId, target.messageId);
          if (Number(result.changes) && !deletedConversations.has(target.conversationId)) {
            const conversation = this.readConversationSnapshot(target.conversationId)?.conversation;
            if (conversation) {
              // 远端删除同样是本机新变更，推进版本可阻止另一份旧基线覆盖这次删除后的状态。
              const version = new Date(Math.max(Date.now(), Date.parse(conversation.updatedAt) + 1)).toISOString();
              this.sqlite.prepare('UPDATE conversations SET updated_at=? WHERE id=?').run(version, target.conversationId);
            }
          }
        }
      }
      // 即便主库已不存在，向量库也可能残留；有效删除目标必须交给引擎再次清理。
      const deletedTargets: DeletionTarget[] = [...targets];
      const after = this.captureState();
      const survivingConversations = new Set(after.conversations.map(row => row.id));
      const survivingMessages = new Set(after.messages.map(row => row.id));
      for (const row of before.conversations) if (!survivingConversations.has(row.id))
        deletedTargets.push({ kind: 'conversation', conversationId: row.id as string });
      for (const row of before.messages) if (!survivingMessages.has(row.id))
        deletedTargets.push({ kind: 'message', conversationId: row.conversation_id as string, messageId: row.id as string });
      for (const row of after.conversations) {
        if (!hasBalancedToolMessages(this.readConversationSnapshot(row.id as string)!.messages)) throw new MessageProtocolConflict();
      }
      this.sqlite.exec('COMMIT');
      return this.receipt(before, after, deletedTargets);
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  private toConversation(row: typeof schema.conversations.$inferSelect): Conversation {
    return {
      id: row.id,
      title: row.title,
      agentId: row.agentId ?? undefined,
      modelId: row.modelId ?? undefined,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      pinned: Boolean(row.pinned),
      archived: Boolean(row.archived),
    };
  }

  private toStoredMessage(row: typeof schema.messages.$inferSelect): StoredMessage {
    return {
      id: row.id,
      conversationId: row.conversationId,
      role: row.role as MessageRole,
      content: JSON.parse(row.content) as ContentPart[],
      createdAt: row.createdAt,
      parentId: row.parentId ?? undefined,
      metadata: {
        providerId: row.providerId ?? undefined,
        modelId: row.modelId ?? undefined,
        tokens: row.tokenUsage ? (JSON.parse(row.tokenUsage) as TokenUsage) : undefined,
        latencyMs: row.latencyMs ?? undefined,
      },
    };
  }
}

export const sqliteStoragePlugin = {
  name: 'storage-sqlite',
  apply(ctx: Context, config: SqliteStorageConfig) {
    ctx.use(SqliteStorageService, config);
  },
};

export default sqliteStoragePlugin;

