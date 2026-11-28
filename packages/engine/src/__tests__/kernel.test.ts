import type { ChatChunk, ChatRequest, ProviderCapabilities } from '@whikol/core';
import { BaseProvider, type Context } from '@whikol/sdk';
import { describe, expect, it } from 'vitest';
import { WhikolKernel } from '../kernel.js';

class MockProvider extends BaseProvider {
  readonly id = 'mock';
  readonly name = 'Mock Provider';
  readonly models = ['mock-1'];
  readonly capabilities: ProviderCapabilities = {
    maxContextTokens: 8192,
    supportsStreaming: true,
    supportsToolUse: false,
    supportsVision: false,
    supportedModalities: ['text'],
  };

  async *chat(_request: ChatRequest): AsyncGenerator<ChatChunk> {
    yield { type: 'text_delta', text: 'hello' };
    yield { type: 'done', stopReason: 'end_turn' };
  }
}

const mockPlugin = {
  name: 'mock-provider',
  inject: ['providerManager'] as const,
  apply(ctx: Context) {
    const provider = new MockProvider();
    const unregister = ctx.providerManager.register(provider);
    ctx.effect(() => unregister);
  },
};

describe('WhikolKernel', () => {
  it('registers provider on load and cleans up on unload', async () => {
    const kernel = new WhikolKernel({ logLevel: 'silent' });
    const registered: string[] = [];
    const unregistered: string[] = [];

    kernel.ctx.on('provider:register', (info) => registered.push(info.id));
    kernel.ctx.on('provider:unregister', (id) => unregistered.push(id));

    kernel.loadPlugin('mock-provider', {
      name: 'mock-provider',
      inject: ['providerManager'],
      apply(ctx: Context) {
        const provider = new MockProvider();
        const unregister = ctx.providerManager.register(provider);
        // Cordis automatically runs returned cleanup or effect when fiber disposes
        ctx.effect(() => unregister);
      },
    });

    // Wait one microtask for Cordis inject resolution
    await new Promise((r) => setTimeout(r, 10));

    expect(registered).toEqual(['mock']);
    expect(kernel.ctx.providerManager.list()).toHaveLength(1);
    expect(kernel.ctx.providerManager.get('mock')).toBeDefined();

    const unloaded = await kernel.unloadPlugin('mock-provider');
    expect(unloaded).toBe(true);
    expect(unregistered).toEqual(['mock']);
    expect(kernel.ctx.providerManager.list()).toHaveLength(0);

    await kernel.dispose();
  });

  it('prevents loading duplicate plugin names', async () => {
    const kernel = new WhikolKernel({ logLevel: 'silent' });
    kernel.loadPlugin('dup', mockPlugin);
    expect(() => kernel.loadPlugin('dup', mockPlugin)).toThrow(
      'Plugin "dup" is already loaded',
    );
    await kernel.dispose();
  });
});
