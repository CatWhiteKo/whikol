import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { WhikolKernel } from '../kernel.js';
import { PluginManager, type CatalogItem } from '../plugins.js';
import { startEngineServer } from '../server.js';

const privateError = 'private-provider-credential-fixture';
function catalog(): CatalogItem[] {
  return ['enabled', 'disabled', 'uninstalled'].map(id => ({
    id, name: id, local: id === 'disabled',
    initial: { installed: id !== 'uninstalled', enabled: id === 'enabled',
      config: id === 'disabled' ? { models: ['old'], defaultModel: 'old' } : { defaultModel: 'old' } },
    create(config) {
      if (config.defaultModel === 'broken') throw new Error(privateError);
      return { id, name: id, models: config.models ?? [config.defaultModel ?? 'old'],
        capabilities: { supportsToolUse: false, supportsVision: false, supportsStreaming: true,
          supportedModalities: ['text'], maxContextTokens: 4096 },
        async healthCheck() { return { status: 'healthy' }; },
        async *chat() { yield { type: 'done' }; },
      };
    },
  }));
}

it('实际HTTP PUT沿用目录校验与回滚，配置重启持久化且保留启停状态', async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'whikol-provider-put-')), 'plugins.db');
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  await kernel.loadPlugin('manager', PluginManager, { catalog: catalog(), dbPath }).await();
  const server = await startEngineServer(kernel, { port: 0 });
  const base = `http://127.0.0.1:${server.port}`;
  const put = (body: unknown) => fetch(base + '/providers', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const raw = new DatabaseSync(dbPath);
  try {
    const listed = await (await fetch(base + '/providers')).json() as { providers: { id: string }[] };
    expect(Object.keys(listed)).toEqual(['providers']);
    expect(listed.providers.map(provider => provider.id)).toEqual(['enabled']);
    expect((await put({ id: 'unknown', config: {} })).status).toBe(404);
    expect((await put({ id: 'uninstalled', config: {} })).status).toBe(409);
    for (const body of [
      { id: 'enabled', config: { apiKey: privateError } },
      { id: 'enabled', apiKey: privateError, config: {} },
      { id: 'enabled', enabled: false, config: {} },
      { id: 'enabled', config: { defaultModel: 2 } },
      { id: 'enabled', config: { models: ['not-a-remote-field'] } },
      { id: 'disabled', config: { defaultModel: 'missing-models' } },
      { id: 'disabled', config: { models: ['one'], defaultModel: 'other' } },
      { id: '', config: {} }, { id: 'enabled' },
    ]) {
      const before = kernel.ctx.pluginManager!.list();
      const response = await put(body);
      expect(response.status).toBe(400);
      expect(await response.text()).not.toContain(privateError);
      expect(kernel.ctx.pluginManager!.list()).toEqual(before);
    }
    const malformed = await fetch(base + '/providers', { method: 'PUT', body: '{' });
    expect(malformed.status).toBe(400);
    const failure = await put({ id: 'enabled', config: { defaultModel: 'broken' } });
    expect(failure.status).toBe(422);
    expect(await failure.text()).not.toContain(privateError);
    expect(kernel.ctx.providerManager.get('enabled')!.models).toEqual(['old']);
    expect(kernel.ctx.pluginManager!.list()[0].config).toEqual({ defaultModel: 'old' });
    // 真实持久化失败必须走统一500，旧注册实例和旧配置均保留，不能泄露底层异常。
    raw.exec(`CREATE TRIGGER refuse_config BEFORE INSERT ON managed_plugins BEGIN SELECT RAISE(ABORT,'${privateError}'); END`);
    const failedSave = await put({ id: 'enabled', config: { defaultModel: 'unsaved' } });
    expect(failedSave.status).toBe(500);
    expect(await failedSave.text()).not.toContain(privateError);
    expect(kernel.ctx.pluginManager!.list()[0].config).toEqual({ defaultModel: 'old' });
    expect(kernel.ctx.providerManager.get('enabled')!.models).toEqual(['old']);
    raw.exec('DROP TRIGGER refuse_config');
    const enabled = await put({ id: 'enabled', config: { defaultModel: 'new' } });
    expect(enabled.status).toBe(200);
    expect(await enabled.json()).toMatchObject({ plugin: { id: 'enabled', installed: true, enabled: true, config: { defaultModel: 'new' } } });
    const disabled = await put({ id: 'disabled', config: { models: ['two', 'three'], defaultModel: 'three' } });
    expect(disabled.status).toBe(200);
    expect(await disabled.json()).toMatchObject({ plugin: { id: 'disabled', installed: true, enabled: false, config: { models: ['two', 'three'], defaultModel: 'three' } } });
    expect(kernel.ctx.providerManager.get('enabled')!.models).toEqual(['new']);
    expect(kernel.ctx.providerManager.get('disabled')).toBeUndefined();
  } finally { raw.close(); await server.close(); await kernel.dispose(); }
  const reopened = new WhikolKernel({ logLevel: 'silent' });
  try {
    await reopened.loadPlugin('manager', PluginManager, { catalog: catalog(), dbPath }).await();
    expect(reopened.ctx.pluginManager!.list()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'enabled', enabled: true, config: { defaultModel: 'new' } }),
      expect.objectContaining({ id: 'disabled', enabled: false, config: { models: ['two', 'three'], defaultModel: 'three' } }),
    ]));
    expect(reopened.ctx.providerManager.get('enabled')!.models).toEqual(['new']);
    expect(reopened.ctx.providerManager.get('disabled')).toBeUndefined();
  } finally { await reopened.dispose(); }
});

it('缺少PluginManager时实际HTTP明确503，不伪造成功或写另一个providers存储', async () => {
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  const server = await startEngineServer(kernel, { port: 0 });
  try {
    const response = await fetch(`http://127.0.0.1:${server.port}/providers`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'enabled', config: {} }) });
    expect(response.status).toBe(503);
  } finally { await server.close(); await kernel.dispose(); }
});
