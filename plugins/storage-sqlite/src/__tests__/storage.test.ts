import { Context } from '@whikol/sdk';
import { AGENT_TEMPLATES, AgentInUseError } from '@whikol/core';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SqliteStorageService } from '../index.js';

describe('SqliteStorageService', () => {
  it('按标题及消息正文检索，字面量查询不匹配元数据且遵循归档过滤', async () => {
    const ctx = new Context();
    const fiber = await ctx.use(SqliteStorageService, { dbPath: ':memory:' }).await();
    try {
      const storage = ctx.storage!;
      const titleMatch = await storage.createConversation({ title: 'Release Notes' });
      const bodyMatch = await storage.createConversation({ title: '日常记录' });
      const metadataOnly = await storage.createConversation({ title: '图片附件' });
      await storage.addMessage({ conversationId: bodyMatch.id, message: { role: 'user', content: [
        { type: 'text', text: '跨日退款\nRelease 进度 100%_done' },
        { type: 'thinking', text: '核对思考记录' },
      ] } });
      await storage.addMessage({ conversationId: bodyMatch.id, message: { role: 'tool', content: [
        { type: 'tool_result', toolUseId: 'run', content: 'Release 工具输出' },
      ] } });
      await storage.addMessage({ conversationId: metadataOnly.id, message: { role: 'user', content: [
        { type: 'image', source: { type: 'url', url: 'https://example.com/release.png' } },
        { type: 'tool_use', id: 'run', name: 'release', input: { text: 'Release' } },
      ] } });
      const ids = async (query: string) => (await storage.listConversations({ query })).map(c => c.id);
      expect(await ids('  RELEASE  ')).toEqual(expect.arrayContaining([titleMatch.id, bodyMatch.id]));
      expect(await ids('RELEASE')).toHaveLength(2);
      expect(await ids('跨日退款')).toEqual([bodyMatch.id]);
      expect(await ids('思考记录')).toEqual([bodyMatch.id]);
      expect(await ids('工具输出')).toEqual([bodyMatch.id]);
      expect(await ids('100%_done')).toEqual([bodyMatch.id]);
      expect(await ids('%')).toEqual([bodyMatch.id]);
      expect(await ids("' OR 1=1 --")).toEqual([]);
      await storage.updateConversation(bodyMatch.id, { archived: true });
      expect(await ids('跨日退款')).toEqual([]);
      expect((await storage.listConversations({ query: '跨日退款', includeArchived: true })).map(c => c.id)).toEqual([bodyMatch.id]);
      expect(await storage.listConversations({ query: '   ' })).toHaveLength(2);
    } finally {
      await fiber.dispose();
    }
  });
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
