import { Context } from '@whikol/sdk';
import { AGENT_TEMPLATES, AgentInUseError } from '@whikol/core';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SqliteStorageService } from '../index.js';

describe('SqliteStorageService', () => {
  it('保存角色，保护归档对话的绑定并允许解绑后删除', async () => {
    const ctx = new Context();
    const fiber = await ctx.use(SqliteStorageService, { dbPath: ':memory:' }).await();
    try {
      const storage = ctx.storage!;
      const agent = await storage.createAgent({
        ...AGENT_TEMPLATES[0], providerId: 'local', modelId: 'model', allowedTools: ['read_file', 'read_file'],
      });
      expect((await storage.listAgents())[0].allowedTools).toEqual(['read_file']);
      const conversation = await storage.createConversation({ agentId: agent.id });
      await storage.updateConversation(conversation.id, { archived: true });
      await expect(storage.deleteAgent(agent.id)).rejects.toBeInstanceOf(AgentInUseError);
      const updated = await storage.updateAgent(agent.id, AGENT_TEMPLATES[1]);
      expect(updated?.modelId).toBeUndefined();
      expect((await storage.getAgent(agent.id))?.allowedTools).toEqual([]);
      await storage.updateConversation(conversation.id, { agentId: null });
      expect(await storage.deleteAgent(agent.id)).toBe(true);
      expect(await storage.deleteAgent(agent.id)).toBe(false);
      await expect(storage.updateConversation(conversation.id, { agentId: agent.id })).rejects.toThrow();
    } finally {
      await fiber.dispose();
    }
  });
  it('persists conversations and messages across reopen', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'whikol-sqlite-'));
    const dbPath = join(dir, 'test.db');

    try {
      const ctx1 = new Context();
      const fiber1 = ctx1.use(SqliteStorageService, { dbPath });
      await new Promise((r) => setTimeout(r, 10));

      const conv = await ctx1.storage!.createConversation({ title: 'Test Session' });
      await ctx1.storage!.addMessage({
        conversationId: conv.id,
        message: {
          role: 'user',
          content: [{ type: 'text', text: 'Hello SQLite' }],
        },
      });
      await ctx1.storage!.addMessage({
        conversationId: conv.id,
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'Hi there!' }],
          metadata: { providerId: 'claude', modelId: 'claude-sonnet-4', latencyMs: 120 },
        },
      });

      await fiber1.dispose();

      // Reopen database in a fresh Cordis context
      const ctx2 = new Context();
      const fiber2 = ctx2.use(SqliteStorageService, { dbPath });
      await new Promise((r) => setTimeout(r, 10));

      const list = await ctx2.storage!.listConversations();
      expect(list).toHaveLength(1);
      expect(list[0].title).toBe('Test Session');

      const messages = await ctx2.storage!.listMessages(conv.id);
      expect(messages).toHaveLength(2);
      expect(messages[0].content).toEqual([{ type: 'text', text: 'Hello SQLite' }]);
      expect(messages[1].metadata?.providerId).toBe('claude');

      await fiber2.dispose();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
