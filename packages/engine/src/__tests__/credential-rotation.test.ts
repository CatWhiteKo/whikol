import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { expect, it, vi } from 'vitest';
import { PluginManager, providerCatalog } from '../plugins.js';
import { WhikolKernel } from '../kernel.js';

it('轮换后 OpenAI 请求使用新密钥，删除后实时停用并在重启后保持停用', async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'whikol-credential-test-')), 'state.sqlite');
  const first = randomUUID(), next = randomUUID();
  let expected: string = first;
  let accepted = 0;
  // 仅监听 localhost。断言只比较真假，失败时也不会输出 Authorization。
  const server = createServer((req, res) => {
    if (req.headers.authorization === 'Bearer ' + expected) accepted++;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end('data: [DONE]\n\n');
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('测试服务未启动');
  vi.stubEnv('OPENAI_BASE_URL', 'http://127.0.0.1:' + addr.port);
  async function open() {
    const kernel = new WhikolKernel({ logLevel: 'silent' });
    await kernel.ctx.use(PluginManager, { dbPath, catalog: providerCatalog({ OPENAI_API_KEY: first }) }).await();
    return kernel;
  }
  const kernel = await open();
  try {
    for (const value of [first, next]) {
      expected = value;
      kernel.ctx.pluginManager!.applyCredential('openai', value);
      for await (const _part of kernel.ctx.providerManager.get('openai')!.chat({
        messages: [{ role: 'user', content: [{ type: 'text', text: 'fixture' }] }],
      })) { /* 读取至 SDK 完成请求。 */ }
    }
    expect(accepted).toBe(2);
    kernel.ctx.pluginManager!.applyCredential('openai', null);
    expect(kernel.ctx.providerManager.get('openai')).toBeUndefined();
  } finally {
    await kernel.dispose();
    vi.unstubAllEnvs();
    server.close();
  }
  const reopened = await open();
  try {
    expect(reopened.ctx.providerManager.get('openai')).toBeUndefined();
  } finally { await reopened.dispose(); }
});
