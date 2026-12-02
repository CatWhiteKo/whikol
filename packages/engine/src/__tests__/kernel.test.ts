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
  it('健康探测在空响应、首片后中断和完整流之间作出区分', async () => {
    const provider = new MockProvider();
    expect(await provider.healthCheck()).toEqual({ status: 'healthy' });
    provider.chat = async function* () {
      yield { type: 'text_delta', text: '片段' };
      throw new Error('连接中断');
    };
    expect(await provider.healthCheck()).toEqual({ status: 'unhealthy', error: '连接中断' });
    provider.chat = async function* () { yield* []; };
    expect((await provider.healthCheck()).status).toBe('unhealthy');
  });

  it('registers provider on load and cleans up on unload', async () => {
    const kernel = new WhikolKernel({ logLevel: 'silent' });
    const registered: string[] = [];
    const unregistered: string[] = [];

    kernel.ctx.on('provider:register', (info) => registered.push(info.id));
    kernel.ctx.on('provider:unregister', (id) => unregistered.push(id));

    await kernel.loadPlugin('mock-provider', {
      name: 'mock-provider',
      inject: ['providerManager'],
      apply(ctx: Context) {
        const provider = new MockProvider();
        const unregister = ctx.providerManager.register(provider);
        // Provider 必须跟随插件作用域注销，避免同名重载时留下旧实例。
        ctx.effect(() => unregister);
      },
    }).await();

    expect(registered).toEqual(['mock']);
    expect(kernel.ctx.providerManager.list()).toHaveLength(1);
    expect(kernel.ctx.providerManager.get('mock')).toBeDefined();

    const unloaded = await kernel.unloadPlugin('mock-provider');
    expect(unloaded).toBe(true);
    expect(unregistered).toEqual(['mock']);
    expect(kernel.ctx.providerManager.list()).toHaveLength(0);

    // 完整关闭还应清理根作用域，而显式卸载单个插件应保留可用的核心服务。
    let released = false;
    kernel.ctx.effect(() => () => { released = true; });
    await kernel.loadPlugin('mock-provider', mockPlugin).await();
    await kernel.dispose();
    expect(unregistered).toEqual(['mock', 'mock']);
    expect(released).toBe(true);
  });

  it('报告缺少的服务且允许补齐后按同名重试', async () => {
    const kernel = new WhikolKernel({ logLevel: 'silent' });
    let calls = 0;
    const plugin = { inject: ['exampleService'], apply: () => { calls++; } };
    expect(() => kernel.loadPlugin('example', plugin)).toThrow('缺少依赖服务：exampleService');
    kernel.ctx.provide('exampleService', {});
    await kernel.loadPlugin('example', plugin).await();
    expect(calls).toBe(1);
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
