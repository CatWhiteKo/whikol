import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { SyncCloudService } from '@whikol/plugin-sync-cloud';
import { expect, it, vi } from 'vitest';
import { WhikolKernel } from '../kernel.js';
import { startEngineServer } from '../server.js';

it('两库独立编辑主题和语言，经手动同步收敛，并报告同字段冲突', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'whikol-pref-'));
  let remote = '';
  let version = 0;
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'GET') return remote ? new Response(remote, { headers: { etag: '"' + version + '"' } }) : new Response(null, { status: 404 });
    if (init.method === 'PUT') {
      const headers = new Headers(init.headers);
      if (version ? headers.get('if-match') !== '"' + version + '"' : headers.get('if-none-match') !== '*') {
        return new Response(null, { status: 412 });
      }
      remote = String(init.body);
      version++;
    }
    return new Response(null, { status: 201 });
  });
  const devices = await Promise.all(['one', 'two'].map(async name => {
    const kernel = new WhikolKernel({ logLevel: 'silent' });
    await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath: join(dir, name + '.db') }).await();
    await kernel.loadPlugin('sync', SyncCloudService, { type: 'webdav' as const, url: 'https://dav.test/preferences.json' }).await();
    const server = await startEngineServer(kernel, { port: 0 });
    return { kernel, server, patch: (values: unknown) => server.app.request('/preferences', {
      method: 'PATCH', headers: { host: 'localhost', 'content-type': 'application/json' }, body: JSON.stringify(values),
    }), sync: () => kernel.ctx.sync.sync() };
  }));
  try {
    const [one, two] = devices;
    expect((await one!.patch({ token: 'forbidden' })).status).toBe(400);
    expect((await one!.patch({ theme: 'dark' })).status).toBe(200);
    await two!.patch({ language: 'en' });
    await one!.sync();
    expect((await two!.sync()).conflicts).toEqual([]);
    await one!.sync();
    expect(await (await one!.server.app.request('/preferences', { headers: { host: 'localhost' } })).json())
      .toEqual({ preferences: { theme: 'dark', language: 'en' } });
    await two!.patch({ theme: 'light' });
    expect((await two!.sync()).conflicts).toEqual([expect.objectContaining({ kind: 'preference', id: 'theme', resolved: 'local' })]);
    await one!.sync();
    expect(one!.kernel.ctx.storage!.getPreferences!().theme?.value).toBe('light');
    expect(Object.keys(JSON.parse(remote).preferences).sort()).toEqual(['language', 'theme']);
  } finally {
    await Promise.all(devices.map(async d => { await d.server.close(); await d.kernel.dispose(); }));
    vi.unstubAllGlobals();
  }
});
