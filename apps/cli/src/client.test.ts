import { expect, it, vi } from 'vitest';
import { WhikolKernel, startEngineServer } from '@whikol/engine';
import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { EngineClient } from './client.js';

it('终端通过 WS 续接桌面 HTTP 对话，双方均能读到分片汇总后的 SQLite 历史', async () => {
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  await kernel.loadPlugin('test-storage', sqliteStoragePlugin, { dbPath: ':memory:' }).await();
  const seen: string[][] = [];
  kernel.ctx.providerManager.register({
    id: 'fixture', name: 'Fixture', models: ['test'],
    capabilities: { maxContextTokens: 8192, supportedModalities: ['text'], supportsStreaming: true,
      supportsToolUse: false, supportsVision: false },
    async healthCheck() { return { status: 'healthy' }; },
    async *chat(request) {
      seen.push(request.messages.map(message => message.role));
      yield { type: 'text_delta', text: '收到' };
      yield { type: 'text_delta', text: '消息' };
      yield { type: 'done' };
    },
  });
  const server = await startEngineServer(kernel, { port: 0 });
  const client = new EngineClient(`http://127.0.0.1:${server.port}`);
  try {
    const { conversationId } = await client.request<{ conversationId: string }>('/chat', 'POST', {
      providerId: 'fixture', request: { messages: [{ role: 'user', content: [{ type: 'text', text: '桌面提问' }] }] },
    });
    const chunks: string[] = [];
    const requests = vi.spyOn(client, 'request');
    const id = await client.chat('终端续问', { conversationId, providerId: 'fixture' }, chunk => {
      if (chunk.type === 'text_delta') chunks.push(chunk.text);
    });
    expect(id).toBe(conversationId);
    expect(chunks).toEqual(['收到', '消息']);
    // 权威历史在引擎锁内读取，续聊不能再依赖另一次 HTTP 历史读取成功。
    expect(requests).not.toHaveBeenCalled();
    expect(seen[1]).toEqual(['user', 'assistant', 'user']);
    const history = await kernel.ctx.storage!.listMessages(id);
    expect(history.map(message => message.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(history[3].content).toEqual([{ type: 'text', text: '收到消息' }]);
  } finally {
    await server.close();
    await kernel.dispose();
  }
});
