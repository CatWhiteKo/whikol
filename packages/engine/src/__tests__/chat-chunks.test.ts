import type { ChatChunk } from '@whikol/core';
import type { ProviderHandler } from '@whikol/sdk';
import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { expect, it, onTestFinished, vi } from 'vitest';
import { runChat } from '../chat.js';
import { WhikolKernel } from '../kernel.js';

it.each([
  { type: 'text_delta', text: { secret: 'private provider payload' } },
  { type: 'tool_use', id: 'call', name: 'read', input: ['private provider payload'] },
  { type: 'usage', usage: { inputTokens: -1, outputTokens: 1 } },
  { type: 'done', stopReason: { secret: 'private provider payload' } },
])('畸形 $type 分片不广播、不执行工具、不保存助手记录，错误不包含原内容', async (invalid) => {
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  onTestFinished(() => kernel.dispose());
  await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath: ':memory:' }).await();
  const response = vi.fn();
  const complete = vi.fn();
  const callback = vi.fn();
  const execute = vi.spyOn(kernel.ctx.toolRegistry, 'execute');
  kernel.ctx.on('chat:response', response);
  kernel.ctx.on('chat:complete', complete);
  let closed = false;
  const provider: ProviderHandler = {
    id: 'fixture', name: 'fixture', models: ['model'],
    capabilities: { supportsStreaming: true, supportsToolUse: true, supportsVision: false,
      supportedModalities: ['text'], maxContextTokens: 100000 },
    async healthCheck() { return { status: 'healthy' }; },
    async *chat() {
      try {
        yield { type: 'text_delta' as const, text: 'valid prefix' };
        // 真实插件可能违背静态类型，测试必须越过 TypeScript 才能验证运行时边界。
        yield invalid as unknown as ChatChunk;
        yield { type: 'done' as const };
      } finally { closed = true; }
    },
  };
  const conversation = await kernel.ctx.storage!.createConversation();
  await expect(runChat(kernel, {
    id: 'session', conversationId: conversation.id, providerId: provider.id, modelId: 'model',
    request: { messages: [{ role: 'user', content: [{ type: 'text', text: 'question' }] }] },
  }, provider, ['read'], callback, undefined, false)).rejects.toThrow(/^模型返回了无效的流式分片$/);
  expect(callback.mock.calls).toEqual([[{ type: 'text_delta', text: 'valid prefix' }]]);
  expect(response).toHaveBeenCalledTimes(1);
  expect(complete).not.toHaveBeenCalled();
  expect(execute).not.toHaveBeenCalled();
  expect(closed).toBe(true);
  const saved = await kernel.ctx.storage!.listMessages(conversation.id);
  expect(saved.map(message => message.role)).toEqual(['user']);
  expect(JSON.stringify(saved)).not.toContain('private provider payload');
});
