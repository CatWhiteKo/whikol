import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const agents = sqliteTable('agents', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  systemPrompt: text('system_prompt').notNull(),
  providerId: text('provider_id'),
  modelId: text('model_id'),
  allowedTools: text('allowed_tools', { mode: 'json' }).$type<string[]>().notNull(),
});

export const conversations = sqliteTable('conversations', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  agentId: text('agent_id'),
  modelId: text('model_id'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
  archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
});

export const messages = sqliteTable('messages', {
  id: text('id').primaryKey(),
  conversationId: text('conversation_id')
    .notNull()
    .references(() => conversations.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  content: text('content').notNull(),
  providerId: text('provider_id'),
  modelId: text('model_id'),
  tokenUsage: text('token_usage'),
  latencyMs: integer('latency_ms'),
  createdAt: text('created_at').notNull(),
  parentId: text('parent_id'),
});

export const providers = sqliteTable('providers', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  config: text('config').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
});
