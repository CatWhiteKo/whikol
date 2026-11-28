import type { ChatRequest, ProviderInfo } from '@whikol/core';
import { Context } from '@whikol/sdk';
import { describe, expect, it } from 'vitest';
import { NoRouteError, RouterService } from '../index.js';

const request: ChatRequest = { messages: [{ role: 'user', content: [{ type: 'text', text: '你好' }] }] };

function provider(id: string, price?: number, vision = false, tools = true): ProviderInfo {
  return {
    id, name: id, models: [id],
    capabilities: {
      supportsVision: vision, supportsToolUse: tools, supportsStreaming: true,
      maxContextTokens: 8192, supportedModalities: vision ? ['text', 'image'] : ['text'],
      pricing: price === undefined ? undefined : { inputPerMillion: price, outputPerMillion: price },
    },
  };
}

describe('路由策略', () => {
  it('成本使用声明价格，质量和速度使用配置，均衡模式综合三项排名', async () => {
    const ctx = new Context();
    const providers = [provider('local', 0), provider('deepseek', 1), provider('vision', 2), provider('unknown')];
    ctx.provide('providerManager', { list: () => providers });
    await ctx.use(RouterService, {
      strategy: 'quality_first',
      profiles: [
        { providerId: 'vision', modelId: 'vision', quality: 99, latencyMs: 120 },
        { providerId: 'deepseek', modelId: 'deepseek', quality: 95, latencyMs: 60 },
        { providerId: 'local', modelId: 'local', quality: 10, latencyMs: 500 },
      ],
    }).await();
    expect(ctx.router.select(request).modelId).toBe('vision');
    expect(ctx.router.select(request, 'speed_first').modelId).toBe('deepseek');
    expect(ctx.router.select(request, 'balanced').modelId).toBe('deepseek');
    expect(ctx.router.select(request, 'cost_first').modelId).toBe('local');
    providers.shift();
    expect(ctx.router.select(request, 'cost_first').modelId).toBe('deepseek');
    expect(ctx.router.stats().total).toBe(5);
  });

  it('视觉、工具和指定模型同时约束候选，失败不计入命中', async () => {
    const ctx = new Context();
    ctx.provide('providerManager', { list: () => [
      provider('text', 0), provider('vision', 1, true, false), provider('both', 2, true),
    ] });
    await ctx.use(RouterService).await();
    const image: ChatRequest = {
      messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'url', url: 'https://example.org/image.png' } }] }],
      tools: [{ name: 'lookup', description: '', inputSchema: {} }],
    };
    const selected = ctx.router.select(image, 'cost_first');
    expect(selected.modelId).toBe('both');
    expect(() => ctx.router.select({ ...image, model: 'vision' })).toThrow(NoRouteError);
    expect(ctx.router.stats()).toEqual({ total: 1, hits: [{ ...selected, count: 1 }] });
  });
});
