import type { ChatChunk, ChatRequest, ProviderCapabilities } from '@whikol/core';
import { BaseProvider, type Context } from '@whikol/sdk';
import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { describe, expect, it, vi } from 'vitest';
import { WhikolKernel } from '../kernel.js';
import { startEngineServer } from '../server.js';
import { WebSocket } from 'ws';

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
  it('HTTP运行异常只输出固定事件，响应与stderr不泄露Provider正文或认证头', async () => {
    let logs = '';
    const kernel = new WhikolKernel({ logOutput: { write: text => { logs += text; } } });
    class FailingProvider extends StubProvider {
      override async *chat(): AsyncGenerator<ChatChunk> {
        yield { type: 'text_delta', text: 'partial' };
        throw Object.assign(new Error('private-provider-response'), { headers: { authorization: 'Bearer private-api-key' } });
      }
    }
    await kernel.loadPlugin('failing-provider', {
      inject: ['providerManager'],
      apply(ctx: Context) { ctx.effect(() => ctx.providerManager.register(new FailingProvider())); },
    }).await();
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const server = await startEngineServer(kernel, { port: 0 });
    try {
      const response = await fetch(`http://127.0.0.1:${server.port}/chat`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'stub', request: {
          messages: [{ role: 'user', content: [{ type: 'text', text: 'private-question' }] }],
        } }) });
      expect(response.status).toBe(500);
      const output = await response.text();
      expect(output).toContain('引擎处理请求失败');
      expect(stderr).not.toHaveBeenCalled();
      expect(logs).toContain('engine http request failed');
      for (const secret of ['private-provider-response', 'private-api-key', 'private-question']) {
        expect(logs + output).not.toContain(secret);
      }
    } finally { stderr.mockRestore(); await server.close(); await kernel.dispose(); }
  });
  it('在创建监听器之前拒绝非127.0.0.1绑定，HTTP与WS拒绝伪造来源和非回环Host', async () => {
    const kernel = new WhikolKernel({ logLevel: 'silent' });
    try {
      for (const host of ['0.0.0.0', '::', '192.168.1.10', 'localhost']) {
        await expect(startEngineServer(kernel, { host, port: 0 })).rejects.toThrow('只允许监听 127.0.0.1');
      }
      const server = await startEngineServer(kernel, { port: 0 });
      try {
        expect((await fetch(`http://127.0.0.1:${server.port}/health`)).status).toBe(200);
        for (const headers of [{ host: 'evil.example' }, { host: 'localhost', origin: 'https://evil.example' }]) {
          expect((await server.app.request('/health', { headers })).status).toBe(403);
          const status = await new Promise<number>((resolve, reject) => {
            const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, { headers });
            socket.on('error', reject);
            socket.once('open', () => { socket.close(); reject(new Error('不可信WebSocket被接受')); });
            socket.once('unexpected-response', (request, response) => {
              response.resume();
              request.destroy();
              resolve(response.statusCode ?? 0);
            });
          });
          expect(status).toBe(401);
        }
      } finally { await server.close(); }
    } finally { await kernel.dispose(); }
  });
  it('会话列表通过 q 检索历史正文，仅返回匹配会话并保留归档规则', async () => {
    const kernel = new WhikolKernel({ logLevel: 'silent' });
    await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath: ':memory:' }).await();
    const storage = kernel.ctx.storage!;
    const match = await storage.createConversation({ title: '普通标题' });
    await storage.createConversation({ title: '无关会话' });
    await storage.addMessage({ conversationId: match.id, message: { role: 'assistant', content: [
      { type: 'text', text: '特殊字符 & ? 中文检索' },
    ] } });
    const server = await startEngineServer(kernel, { port: 0 });
    try {
      const url = new URL(`http://127.0.0.1:${server.port}/conversations`);
      url.searchParams.set('q', '& ? 中文');
      const response = await fetch(url);
      expect(response.status).toBe(200);
      const payload = await response.json() as { conversations: Array<{ id: string; title: string }> };
      expect(payload.conversations).toHaveLength(1);
      expect(payload.conversations[0]).toMatchObject({ id: match.id, title: '普通标题' });
      expect(JSON.stringify(payload)).not.toContain('特殊字符');
      await storage.updateConversation(match.id, { archived: true });
      expect(await (await fetch(url)).json()).toEqual({ conversations: [] });
      url.searchParams.set('includeArchived', 'true');
      expect(await (await fetch(url)).json()).toMatchObject({ conversations: [{ id: match.id }] });
    } finally {
      await server.close();
      await kernel.dispose();
    }
  });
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
      const metrics = await (await fetch(baseUrl + '/diagnostics/performance')).json() as ReturnType<typeof kernel.performance.snapshot>;
      expect(metrics).toMatchObject({ timings: { firstText: { count: 1 }, pluginReady: { count: 1 } } });
      expect(metrics.rssBytes).toBeGreaterThan(0);
    } finally {
      await server.close();
      await kernel.dispose();
    }
  });
});
