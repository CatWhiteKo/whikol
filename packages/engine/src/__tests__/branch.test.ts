import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import type { ChatChunk, ChatRequest } from '@whikol/core';
import { expect, it } from 'vitest';
import { WhikolKernel } from '../kernel.js';
import { startEngineServer } from '../server.js';

it('从原始提问新建分支、关联原回复，并按最终用量计费', async () => {
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath: ':memory:' }).await();
  kernel.ctx.providerManager.register({
    id: 'fixture', name: 'fixture', models: ['first', 'second'],
    capabilities: { supportsVision: false, supportsToolUse: false, supportsStreaming: true,
      supportedModalities: ['text'], maxContextTokens: 1000, pricing: { inputPerMillion: 1, outputPerMillion: 2 } },
    async healthCheck() { return { status: 'healthy' }; },
    async *chat(request: ChatRequest): AsyncGenerator<ChatChunk> {
      expect(request.messages.map(message => message.role)).toEqual(['user']);
      yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 2 } };
      yield { type: 'text_delta', text: request.model ?? '' };
      yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } };
      yield { type: 'done' };
    },
  });
  const server = await startEngineServer(kernel, { port: 0 });
  const post = async (body: unknown) => {
    const response = await fetch(`http://127.0.0.1:${server.port}/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    expect(response.status).toBe(200);
    return await response.json() as { conversationId: string; message: { id: string; metadata: { estimatedCostUsd: number } } };
  };
  try {
    const original = await post({ providerId: 'fixture', request: { model: 'first',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }] } });
    const branch = await post({ providerId: 'fixture', conversationId: original.conversationId,
      regenerateFrom: original.message.id, request: { model: 'second', messages: [] } });
    expect(branch.conversationId).not.toBe(original.conversationId);
    expect(branch.message.metadata.estimatedCostUsd).toBe(0.00002);
    const history = await kernel.ctx.storage!.listMessages(branch.conversationId);
    expect(history.map(item => item.role)).toEqual(['user', 'assistant']);
    expect(history[1].parentId).toBe(original.message.id);
    expect(history[1].content).toEqual([{ type: 'text', text: 'second' }]);
    expect(await kernel.ctx.storage!.listMessages(original.conversationId)).toHaveLength(2);
  } finally {
    await server.close();
    await kernel.dispose();
  }
});

