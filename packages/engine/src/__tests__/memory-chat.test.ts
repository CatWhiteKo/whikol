import { MemoryVectorService } from '@whikol/plugin-memory-vector';
import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import type { ChatChunk, ChatRequest } from '@whikol/core';
import { expect, it } from 'vitest';
import { WhikolKernel } from '../kernel.js';
import { startEngineServer } from '../server.js';
import { importChatHistory } from '../memories.js';

it('升级旧会话后可跨会话召回，编辑和删除同步影响后续模型请求', async () => {
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath: ':memory:' }).await();
  await kernel.loadPlugin('memory-vector', MemoryVectorService, { dbPath: ':memory:' }).await();
  const storage = kernel.ctx.storage!;
  const source = await storage.createConversation({ title: '旧会话' });
  await storage.addMessage({ conversationId: source.id, message: {
    role: 'user', content: [{ type: 'text', text: '交接暗号是银杏' }],
  } });
  await importChatHistory(kernel);
  const [entry] = kernel.ctx.memoryVector.list();
  const captured: ChatRequest[] = [];
  kernel.ctx.providerManager.register({
    id: 'fixture', name: 'fixture', models: ['fixture'],
    capabilities: { maxContextTokens: 8192, supportedModalities: ['text'], supportsToolUse: false,
      supportsVision: false, supportsStreaming: true },
    async healthCheck() { return { status: 'healthy' }; },
    async *chat(request): AsyncGenerator<ChatChunk> {
      captured.push(request);
      yield { type: 'text_delta', text: '收到' };
    },
  });
  const server = await startEngineServer(kernel, { port: 0 });
  const base = 'http://127.0.0.1:' + server.port;
  const send = async () => {
    const response = await fetch(base + '/chat', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ providerId: 'fixture', request: { messages: [
        { role: 'user', content: [{ type: 'text', text: '交接暗号是什么' }] } ] } }) });
    expect(response.status).toBe(200);
    return JSON.stringify(captured.at(-1)?.messages);
  };
  try {
    expect(await send()).toContain('银杏');
    expect(kernel.ctx.memoryVector.list().some(item => item.text === '交接暗号是什么')).toBe(true);
    const url = base + '/memories/' + entry.id;
    expect(await fetch(url, { method: 'PATCH', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: '交接暗号是青松' }) })).toHaveProperty('status', 200);
    expect(await send()).toContain('青松');
    expect((await fetch(url, { method: 'DELETE' })).status).toBe(200);
    await importChatHistory(kernel);
    expect(await send()).not.toMatch(/银杏|青松/);
  } finally {
    await server.close();
    await kernel.dispose();
  }
});
