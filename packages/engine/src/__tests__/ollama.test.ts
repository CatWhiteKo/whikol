import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { WhikolKernel } from '../kernel.js';
import { PluginManager, startupProviderCatalog } from '../plugins.js';
import { startEngineServer } from '../server.js';

it('常规启动发现 Ollama 模型，引擎通过原生聊天端点读取 NDJSON', async () => {
  let payload: unknown;
  const upstream = createServer(async (req, res) => {
    if (req.url === '/api/tags') return void res.end(JSON.stringify({ models: [{ name: 'fixture:1' }] }));
    if (req.url !== '/api/chat') { res.writeHead(404).end(); return; }
    let input = '';
    for await (const chunk of req) input += chunk;
    payload = JSON.parse(input);
    res.write('{"message":{"content":"你好"},"done":false}\n');
    res.end('{"message":{"content":"！"},"done":true,"prompt_eval_count":2,"eval_count":3}');
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  try {
    const target = 'http://127.0.0.1:' + (upstream.address() as AddressInfo).port;
    const catalog = await startupProviderCatalog({ WHIKOL_LOCAL_BASE_URL: target }, () => {});
    await kernel.loadPlugin('plugin-manager', PluginManager, { dbPath: ':memory:', catalog }).await();
    const server = await startEngineServer(kernel, { port: 0 });
    try {
      expect(kernel.ctx.providerManager.list().map(p => p.models)).toEqual([['fixture:1']]);
      const messages = [{ role: 'user', content: [{ type: 'text', text: 'ping' }] }];
      const reply = await fetch('http://127.0.0.1:' + server.port + '/chat', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ providerId: 'local', request: { model: 'fixture:1', messages } }),
      });
      expect(reply.status).toBe(200);
      expect(await reply.json()).toMatchObject({ message: { content: [{ type: 'text', text: '你好！' }] } });
      expect(payload).toMatchObject({ model: 'fixture:1', stream: true, messages: [{ role: 'user', content: 'ping' }] });
    } finally {
      await server.close();
    }
  } finally {
    await kernel.dispose();
    await new Promise<void>(resolve => upstream.close(() => resolve()));
  }
});
