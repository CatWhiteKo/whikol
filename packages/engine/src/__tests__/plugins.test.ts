import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChatChunk } from '@whikol/core';
import { expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { WhikolKernel } from '../kernel.js';
import { PluginManager, providerCatalog, type CatalogItem } from '../plugins.js';
import { startEngineServer } from '../server.js';

it('仅显式开启演示时注册无密钥模型，并分块返回本轮消息', async () => {
  expect(providerCatalog({}).some(item => item.id === 'demo')).toBe(false);
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  try {
    const catalog = providerCatalog({ WHIKOL_DEMO_MODE: '1' });
    await kernel.loadPlugin('plugin-manager', PluginManager, { dbPath: ':memory:', catalog }).await();
    const provider = kernel.ctx.providerManager.get('demo')!;
    expect(provider.models).toEqual(['whikol-demo']);
    const chunks: string[] = [];
    const stream = provider.chat({ messages: [{ role: 'user', content: [{ type: 'text', text: '你好' }] }] });
    for await (const chunk of stream) {
      if (chunk.type === 'text_delta') chunks.push(chunk.text);
    }
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toContain('已收到「你好」');
  } finally {
    await kernel.dispose();
  }
});

it('持久化目录操作，重载失败保留配置，切换实例不中断正在输出的 WebSocket 会话', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'whikol-plugins-'));
  const dbPath = join(folder, 'state.sqlite');
  let release!: () => void;
  const streamGate = new Promise<void>(resolve => { release = resolve; });
  const item: CatalogItem = {
    id: 'fixture', name: 'Fixture', initial: { installed: false, enabled: false, config: {} },
    create({ defaultModel = 'first' }) {
      if (defaultModel === 'broken') throw new Error('初始化失败');
      return {
        id: 'fixture', name: 'Fixture', models: [defaultModel],
        capabilities: { supportsToolUse: false, supportsVision: false, supportsStreaming: true,
          supportedModalities: ['text'], maxContextTokens: 4096 },
        async healthCheck() { return { status: 'healthy' }; },
        async *chat(): AsyncGenerator<ChatChunk> {
          yield { type: 'text_delta', text: defaultModel + ':start' };
          await streamGate;
          yield { type: 'text_delta', text: defaultModel + ':end' };
          yield { type: 'done' };
        },
      };
    },
  };
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  await kernel.loadPlugin('plugin-manager', PluginManager, { dbPath, catalog: [item] }).await();
  const server = await startEngineServer(kernel, { port: 0 });
  const address = '127.0.0.1:' + server.port;
  const request = (suffix: string, method = 'GET', config?: unknown) => fetch('http://' + address + '/plugins' + suffix, {
    method, headers: { 'content-type': 'application/json' },
    body: config === undefined ? undefined : JSON.stringify({ config }),
  });
  const socket = new WebSocket('ws://' + address + '/ws');
  try {
    await once(socket, 'open');
    expect((await request('/fixture/install', 'POST', { apiKey: 'rejected' })).status).toBe(400);
    expect((await request('/fixture/install', 'POST', { defaultModel: 'first' })).status).toBe(200);
    const chunks: string[] = [];
    let started!: () => void;
    const firstChunk = new Promise<void>(resolve => { started = resolve; });
    const done = new Promise<void>((resolve, reject) => {
      socket.on('message', data => {
        const event = JSON.parse(data.toString());
        if (event.type === 'chunk' && event.chunk.type === 'text_delta') {
          chunks.push(event.chunk.text);
          started();
        }
        if (event.type === 'error') reject(new Error(event.error));
        if (event.type === 'complete') resolve();
      });
      socket.once('error', reject);
    });
    socket.send(JSON.stringify({ type: 'chat', providerId: 'fixture',
      request: { messages: [{ role: 'user', content: [{ type: 'text', text: '开始' }] }] } }));
    await firstChunk;
    expect((await request('/fixture/reload', 'POST', { defaultModel: 'broken' })).status).toBe(422);
    expect(kernel.ctx.providerManager.get(item.id)?.models).toEqual(['first']);
    expect((await request('/fixture/reload', 'POST', { defaultModel: 'second' })).status).toBe(200);
    expect(kernel.ctx.providerManager.get(item.id)?.models).toEqual(['second']);
    release();
    await done;
    expect(chunks).toEqual(['first:start', 'first:end']);
    expect((await request('/fixture/disable', 'POST')).status).toBe(200);
    expect(kernel.ctx.providerManager.get(item.id)).toBeUndefined();

    const reopened = new WhikolKernel({ logLevel: 'silent' });
    try {
      await reopened.loadPlugin('plugin-manager', PluginManager, { dbPath, catalog: [item] }).await();
      expect(reopened.ctx.pluginManager!.list()[0]).toMatchObject({
        installed: true, enabled: false, config: { defaultModel: 'second' },
      });
      reopened.ctx.pluginManager!.change('fixture', 'enable');
      expect(reopened.ctx.providerManager.get(item.id)?.models).toEqual(['second']);
      reopened.ctx.pluginManager!.change('fixture', 'uninstall');
      expect(reopened.ctx.providerManager.get(item.id)).toBeUndefined();
    } finally { await reopened.dispose(); }
  } finally {
    release();
    socket.terminate();
    await server.close();
    await kernel.dispose();
    rmSync(folder, { recursive: true, force: true });
  }
});
