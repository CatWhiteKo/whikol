import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { expect, it, vi } from 'vitest';
import { configureSync } from '../configure-sync.js';
import { WhikolKernel } from '../kernel.js';
import { startEngineServer } from '../server.js';

it.each(['webdav', 'gist'])('从引擎环境启用 %s 后手动同步', async backend => {
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  const server = await startEngineServer(kernel, { port: 0 });
  const remote = vi.fn(async (_url: string, options: RequestInit) => {
    if (options.method === 'GET') {
      return backend === 'gist' ? Response.json({ public: false, files: {} }) : new Response(null, { status: 404 });
    }
    return new Response(null, { status: 200 });
  });
  vi.stubGlobal('fetch', remote);
  try {
    await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath: ':memory:' }).await();
    const removed = await kernel.ctx.storage!.createConversation({ title: '同步必须携带的持久删除' });
    await kernel.ctx.storage!.deleteConversation(removed.id);
    const deletedHistory = kernel.ctx.storage!.exportSyncHistory();
    await configureSync(kernel, {
      WHIKOL_SYNC_BACKEND: backend, WHIKOL_SYNC_WEBDAV_URL: 'https://dav.test/snapshot.json',
      WHIKOL_SYNC_GIST_ID: 'abc', WHIKOL_SYNC_GIST_TOKEN: 'test',
    });
    expect(remote).not.toHaveBeenCalled();
    const result = await server.app.request('/sync', { method: 'POST', headers: { host: 'localhost', 'x-whikol-action': 'sync' } });
    expect(result.status).toBe(200);
    expect(remote.mock.calls.map(call => call[1].method)).toEqual(backend === 'gist' ? ['GET', 'GET', 'PATCH'] : ['GET', 'MKCOL', 'PUT']);
    const upload = remote.mock.calls.find(call => call[1].method === (backend === 'gist' ? 'PATCH' : 'PUT'))![1];
    const body = JSON.parse(String(upload.body)) as Record<string, unknown>;
    const snapshot = backend === 'gist'
      ? JSON.parse((body.files as Record<string, { content: string }>)['whikol-sync.json'].content) as unknown
      : body;
    // 宿主入口也要发送 v2 删除事件，不能仅在插件内部测试正确而实际同步遗漏墓碑。
    expect(snapshot).toMatchObject({ protocolVersion: 2, deletionEvents: deletedHistory.deletionEvents, conversations: [], messages: [] });
    expect(deletedHistory.deletionEvents).toEqual([{ id: expect.any(String), type: 'delete', target: { kind: 'conversation', conversationId: removed.id } }]);
  } finally {
    vi.unstubAllGlobals();
    await server.close();
    await kernel.dispose();
  }
});

it('S3 仅接受本机客户端显式同步并在触发后读取和写入', async () => {
  const kernel = new WhikolKernel({logLevel: 'silent'});
  const server = await startEngineServer(kernel, {port: 0});
  const requests: string[] = [];
  let uploaded: unknown;
  // 插件构造时捕获此内存实现，测试不会访问公网或使用实际凭据。
  vi.stubGlobal('fetch', async (_url: URL, options: RequestInit) => {
    requests.push(options.method!);
    if (options.method === 'PUT') uploaded = JSON.parse(String(options.body)) as unknown;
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
    expect(uploaded).toMatchObject({ protocolVersion: 2, deletionEvents: [], conversations: [], messages: [] });
  } finally {
    vi.unstubAllGlobals();
    await server.close();
    await kernel.dispose();
  }
});
