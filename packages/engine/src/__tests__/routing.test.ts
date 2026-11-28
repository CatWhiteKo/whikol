import { once } from 'node:events';
import type { ChatChunk, ChatRequest, ProviderCapabilities } from '@whikol/core';
import { BaseProvider, type Context } from '@whikol/sdk';
import { expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { WhikolKernel } from '../kernel.js';
import { startEngineServer } from '../server.js';

class RoutingProvider extends BaseProvider {
  readonly models: string[];
  readonly name: string;
  readonly capabilities: ProviderCapabilities;

  constructor(readonly id: string, vision: boolean, price: number) {
    super();
    this.name = id;
    this.models = [`${id}-model`];
    this.capabilities = {
      // 视觉路由样例需要能容纳图片预留以及回复，才能验证首分片前的选模事件。
      maxContextTokens: vision ? 8192 : 4096, supportsStreaming: true, supportsToolUse: false,
      supportsVision: vision, supportedModalities: vision ? ['text', 'image'] : ['text'],
      pricing: { inputPerMillion: price, outputPerMillion: price },
    };
  }

  async *chat(request: ChatRequest): AsyncGenerator<ChatChunk> {
    // 回显实际调用目标，可区分路由报告的模型和实际收到请求的模型。
    yield { type: 'text_delta', text: `${this.id}/${request.model ?? this.models[0]}` };
    yield { type: 'done', stopReason: 'end_turn' };
  }
}

it('HTTP 按成本选模并保留手动选择，WebSocket 在首个分片前报告具备视觉能力的模型', async () => {
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  await kernel.loadPlugin('routing-fixtures', {
    inject: ['providerManager'],
    apply(ctx: Context) {
      for (const provider of [new RoutingProvider('vision', true, 9), new RoutingProvider('text', false, 0)]) {
        const unregister = ctx.providerManager.register(provider);
        ctx.effect(() => unregister);
      }
    },
  }).await();
  const server = await startEngineServer(kernel, { port: 0 });
  const address = `127.0.0.1:${server.port}`;
  const textRequest = { messages: [{ role: 'user', content: [{ type: 'text', text: '你好' }] }] };
  let socket: WebSocket | undefined;
  try {
    for (const [selection, expected] of [['auto', 'text'], ['vision', 'vision']]) {
      const response = await fetch(`http://${address}/chat`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ providerId: selection, request: textRequest,
          ...(selection === 'auto' ? { strategy: 'cost_first' } : {}) }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ message: {
        metadata: { providerId: expected, modelId: `${expected}-model` },
        content: [{ type: 'text', text: `${expected}/${expected}-model` }],
      } });
    }

    socket = new WebSocket(`ws://${address}/ws`);
    await once(socket, 'open');
    const events: Array<{ type: string; chunk?: ChatChunk }> = [];
    const complete = new Promise<void>((resolve, reject) => {
      socket!.on('message', (raw) => {
        const event = JSON.parse(raw.toString());
        events.push(event);
        if (event.type === 'complete') resolve();
        if (event.type === 'error') reject(new Error(event.error));
      });
      socket!.once('error', reject);
      socket!.once('close', () => reject(new Error('模型回复完成前连接已关闭')));
    });
    // 省略策略时也必须先按输入模态过滤，不可把图片交给仅支持文本的低价模型。
    socket.send(JSON.stringify({ type: 'chat', providerId: 'auto', request: {
      messages: [{ role: 'user', content: [{ type: 'image',
        source: { type: 'base64', mediaType: 'image/png', data: 'AA==' } }] }],
    } }));
    await complete;
    expect(events[0].type).toBe('route');
    expect(events).toContainEqual(expect.objectContaining({
      type: 'chunk', chunk: { type: 'text_delta', text: 'vision/vision-model' },
    }));
    const stats = await fetch(`http://${address}/router/stats`);
    expect(stats.status).toBe(200);
    expect(await stats.json()).toMatchObject({ total: 2, hits: expect.arrayContaining([
      { providerId: 'text', modelId: 'text-model', strategy: 'cost_first', count: 1 },
      { providerId: 'vision', modelId: 'vision-model', strategy: 'balanced', count: 1 },
    ]) });
  } finally {
    socket?.terminate();
    await server.close();
    await kernel.dispose();
  }
});
