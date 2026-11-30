import { AgentInUseError, AgentInputSchema, type Agent, type AgentInput, type ContentPart, type Conversation, type MessageRole, type TokenUsage } from '@whikol/core';
import {
  Service,
  type AddMessageInput,
  type Context,
  type CreateConversationInput,
  type StorageService,
  type StoredMessage,
  type SyncHistory,
} from '@whikol/sdk';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { drizzle, type SqliteRemoteDatabase } from 'drizzle-orm/sqlite-proxy';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import * as schema from './schema.js';

export interface SqliteStorageConfig {
  dbPath: string;
}

const INIT_SQL = `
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
      },
      { schema },
    );

    ctx.effect(() => () => {
      this.sqlite.close();
    });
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

  async listConversations(options?: { includeArchived?: boolean }): Promise<Conversation[]> {
    const rows = options?.includeArchived
      ? await this.db
          .select()
          .from(schema.conversations)
          .orderBy(desc(schema.conversations.pinned), desc(schema.conversations.updatedAt))
          .all()
      : await this.db
          .select()
          .from(schema.conversations)
          .where(eq(schema.conversations.archived, false))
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
    this.lastChanges = 0;
    await this.db.delete(schema.conversations).where(eq(schema.conversations.id, id));
    return this.lastChanges > 0;
  }

  async addMessage(input: AddMessageInput): Promise<StoredMessage> {
    const now = new Date().toISOString();
    const id = input.id ?? input.message.id ?? randomUUID();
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
    const originals = new Map(baseline.conversations.map(item => [item.id, item]));
    const knownMessages = new Set(baseline.messages.map(item => item.id));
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
      for (const item of incoming.conversations) {
        const original = originals.get(item.id);
        if (!exists.get(item.id)) {
          if (original) removed.add(item.id);
          else insert.run(item.id, ...values(item));
        } else if (original && Date.parse(item.updatedAt) > Date.parse(original.updatedAt)) {
          update.run(...values(item), item.id, ...values(original));
        }
      }
      for (const item of incoming.messages) {
        if (knownMessages.has(item.id) || removed.has(item.conversationId)) continue;
        const meta = item.metadata;
        append.run(item.id, item.conversationId, item.role, JSON.stringify(item.content),
          meta?.providerId ?? null, meta?.modelId ?? null, meta?.tokens ? JSON.stringify(meta.tokens) : null,
          meta?.latencyMs ?? null, item.createdAt, item.parentId ?? null);
      }
      this.sqlite.exec('COMMIT');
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

