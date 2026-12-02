import { mkdtemp, mkdir, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { expect, it, vi } from 'vitest';
import { configurePlugins } from '../configure-plugins.js';
import { WhikolKernel } from '../kernel.js';

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'whikol-local-plugins-'));
  await mkdir(join(root, 'installed'));
  const path = join(root, 'plugins.json');
  const save = (plugins: unknown[]) => writeFile(path, JSON.stringify({ directory: 'installed', plugins }));
  return { root, path, save };
}

it('显式目录配置复用Cordis注册、卸载及监听清理，未配置不自动扫描', async () => {
  const { root, path, save } = await fixture();
  await writeFile(join(root, 'installed', 'provider.mjs'), `export default {
    inject: ['providerManager'],
    apply(ctx, config) {
      const unregister = ctx.providerManager.register({id: 'directory-fixture', name: config.name,
        models: ['directory-model'], capabilities: {supportsStreaming: true}});
      ctx.on('provider:unregister', id => {
        if (id === 'trigger') ctx.emit('provider:unregister', 'fixture-listener');
      });
      ctx.effect(() => unregister);
    }
  };`);
  await save([{ name: 'local-fixture', entry: 'provider.mjs', config: { name: '目录配置' } }]);
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  const events: string[] = [];
  kernel.ctx.on('provider:unregister', id => events.push(id));
  try {
    expect(await configurePlugins(kernel)).toEqual([]);
    expect(await configurePlugins(kernel, path)).toEqual(['local-fixture']);
    expect(kernel.ctx.providerManager.get('directory-fixture')?.name).toBe('目录配置');
    kernel.ctx.emit('provider:unregister', 'trigger');
    expect(events).toContain('fixture-listener');
    await kernel.unloadPlugin('local-fixture');
    expect(kernel.ctx.providerManager.get('directory-fixture')).toBeUndefined();
    events.length = 0;
    kernel.ctx.emit('provider:unregister', 'trigger');
    expect(events).toEqual(['trigger']);
  } finally { await kernel.dispose(); }
});

it('整份路径先校验，拒绝穿越、符号链接逃逸和重复名而不执行前置插件', async () => {
  const { root, path, save } = await fixture();
  await writeFile(join(root, 'outside.mjs'), 'throw new Error("不得执行");');
  await writeFile(join(root, 'installed', 'first.mjs'), 'throw new Error("不得执行");');
  await mkdir(join(root, 'outside'));
  await writeFile(join(root, 'outside', 'escape.mjs'), 'throw new Error("不得执行");');
  await symlink(join(root, 'outside'), join(root, 'installed', 'linked'), 'junction');
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  try {
    for (const entry of ['../outside.mjs', 'linked/escape.mjs', join(root, 'outside.mjs')]) {
      await save([{ name: 'first', entry: 'first.mjs' }, { name: 'escape', entry }]);
      await expect(configurePlugins(kernel, path)).rejects.toThrow(/插件入口必须/);
    }
    await save([{ name: 'same', entry: 'first.mjs' }, { name: 'same', entry: 'first.mjs' }]);
    await expect(configurePlugins(kernel, path)).rejects.toThrow('插件名称必须唯一');
  } finally { await kernel.dispose(); }
});

it('缺失inject依赖时撤销本批已加载作用域并保留先前插件', async () => {
  const { root, path, save } = await fixture();
  await writeFile(join(root, 'installed', 'first.mjs'), `export default {
    apply(ctx) { ctx.provide('localBatchMarker', true); }
  };`);
  await writeFile(join(root, 'installed', 'missing.mjs'), `export default {
    inject: ['notAvailable'], apply() { throw new Error('不应执行'); }
  };`);
  await save([{ name: 'first', entry: 'first.mjs' }, { name: 'missing', entry: 'missing.mjs' }]);
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  try {
    await kernel.loadPlugin('existing', { apply() {} }).await();
    await expect(configurePlugins(kernel, path)).rejects.toThrow('缺少依赖服务：notAvailable');
    expect(await kernel.unloadPlugin('first')).toBe(false);
    expect(await kernel.unloadPlugin('existing')).toBe(true);
  } finally { await kernel.dispose(); }
});

it('实际bin在监听前加载目录配置并在宿主EOF时释放插件', async () => {
  const { root, path, save } = await fixture();
  const disposed = join(root, 'disposed.txt');
  await writeFile(join(root, 'installed', 'provider.mjs'), `import {writeFileSync} from 'node:fs';
    export default { inject: ['providerManager'], apply(ctx) {
      const unregister = ctx.providerManager.register({id:'directory-bin',name:'Directory bin',models:['local-fixture'],
        capabilities:{supportsToolUse:false,supportsVision:false,supportsStreaming:true,supportedModalities:['text'],maxContextTokens:4096}});
      ctx.effect(() => () => { unregister(); writeFileSync(${JSON.stringify(disposed)}, 'disposed'); });
    }};`);
  await save([{ name: 'directory-bin', entry: 'provider.mjs' }]);
  const child = spawn(process.execPath, [fileURLToPath(new URL('../../dist/bin.js', import.meta.url))], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: {
      SystemRoot: process.env.SystemRoot, PATH: process.env.PATH,
      WHIKOL_DB_PATH: ':memory:', WHIKOL_MEMORY_DB_PATH: ':memory:',
      WHIKOL_ENGINE_PORT: '0', WHIKOL_DESKTOP_PIPE: '1', WHIKOL_PLUGINS_CONFIG: path,
      WHIKOL_LOCAL_MODELS: 'fixture', WHIKOL_APP_VERSION: '0.1.0',
    },
  });
  const closed = once(child, 'close');
  let output = '';
  child.stdout.on('data', data => { output += String(data); });
  child.stderr.on('data', data => { output += String(data); });
  try {
    await vi.waitFor(() => expect(output).toContain('whikol engine listening'), { timeout: 15000 });
    const records = output.split('\n').filter(line => line.startsWith('{'))
      .map(line => JSON.parse(line) as { msg: string; port?: number });
    const port = records.find(record => record.msg === 'whikol engine listening')!.port;
    const response = await fetch(`http://127.0.0.1:${port}/providers`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ providers: expect.arrayContaining([
      expect.objectContaining({ id: 'directory-bin', models: ['local-fixture'] }),
    ]) });
    child.stdin.end();
    await vi.waitFor(() => expect(child.exitCode).toBe(0), { timeout: 5000 });
    await closed;
    const { readFile } = await import('node:fs/promises');
    expect(await readFile(disposed, 'utf8')).toBe('disposed');
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
    await closed;
  }
});
