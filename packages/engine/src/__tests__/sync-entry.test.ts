import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { expect, it, vi } from 'vitest';
import { configureSync } from '../configure-sync.js';
import { WhikolKernel } from '../kernel.js';
import { startEngineServer } from '../server.js';

it('S3 仅接受本机客户端显式同步并在触发后读取和写入', async () => {
  const kernel = new WhikolKernel({logLevel: 'silent'});
  const server = await startEngineServer(kernel, {port: 0});
  const requests: string[] = [];
  // 插件构造时捕获此内存实现，测试不会访问公网或使用实际凭据。
  vi.stubGlobal('fetch', async (_url: URL, options: RequestInit) => {
    requests.push(options.method!);
    return new Response(null, {status: options.method === 'GET' ? 404 : 200});
  });
  const post = (headers: Record<string, string>) => server.app.request('/sync', {
    method: 'POST', headers: { host: 'localhost', ...headers },
  });
  try {
    await configureSync(kernel, {});
    expect((await post({ 'x-whikol-action': 'sync' })).status).toBe(503);
    await kernel.loadPlugin('storage', sqliteStoragePlugin, {dbPath: ':memory:'}).await();
    await configureSync(kernel, {
      WHIKOL_SYNC_BACKEND: 's3', WHIKOL_SYNC_S3_BUCKET: 'fixture', AWS_REGION: 'us-east-1',
      AWS_ACCESS_KEY_ID: 'test', AWS_SECRET_ACCESS_KEY: 'test',
    });
    expect((await post({})).status).toBe(403);
    expect((await post({ origin: 'http://localhost:1420', 'x-whikol-action': 'sync' })).status).toBe(403);
    expect(requests).toEqual([]);
    const result = await post({ 'x-whikol-action': 'sync' });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({pulled: false, conflicts: []});
    expect(requests).toEqual(['GET', 'PUT']);
  } finally {
    vi.unstubAllGlobals();
    await server.close();
    await kernel.dispose();
  }
});
