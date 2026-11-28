import type { ChatChunk, ChatRequest, ProviderCapabilities } from '@whikol/core';
import { BaseProvider, type Context } from '@whikol/sdk';
import { describe, expect, it } from 'vitest';
import { WhikolKernel } from '../kernel.js';
import { startEngineServer } from '../server.js';

class StubProvider extends BaseProvider {
  readonly id = 'stub';
  readonly name = 'Stub';
  readonly models = ['stub-1'];
  readonly capabilities: ProviderCapabilities = {
    maxContextTokens: 4096,
    supportsStreaming: true,
    supportsToolUse: false,
    supportsVision: false,
    supportedModalities: ['text'],
  };

  async *chat(_request: ChatRequest): AsyncGenerator<ChatChunk> {
    yield { type: 'text_delta', text: 'pong' };
    yield { type: 'done', stopReason: 'end_turn' };
  }
}

describe('EngineServer', () => {
  it('serves /health, /providers, and /chat', async () => {
    const kernel = new WhikolKernel({ logLevel: 'silent' });
    kernel.loadPlugin('stub', {
      name: 'stub',
      inject: ['providerManager'],
      apply(ctx: Context) {
        const unregister = ctx.providerManager.register(new StubProvider());
        ctx.effect(() => unregister);
      },
    });
    await new Promise((r) => setTimeout(r, 10));

    const server = await startEngineServer(kernel, { port: 0 });
    try {
      const baseUrl = `http://127.0.0.1:${server.port}`;

      const healthRes = await fetch(`${baseUrl}/health`);
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toEqual({ status: 'ok', providers: 1, storage: false });

      const chatRes = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: 'stub',
          request: {
            messages: [{ role: 'user', content: [{ type: 'text', text: 'ping' }] }],
          },
        }),
      });
      expect(chatRes.status).toBe(200);
      const chatJson = (await chatRes.json()) as {
        message: { content: Array<{ type: string; text: string }> };
      };
      expect(chatJson.message.content[0].text).toBe('pong');
    } finally {
      await server.close();
      await kernel.dispose();
    }
  });
});
