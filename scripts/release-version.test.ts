import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import console from 'node:console';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import { releaseVersion } from './release-version.ts';

const repository = fileURLToPath(new URL('../', import.meta.url));
const requireCli = createRequire(createRequire(import.meta.url).resolve('@changesets/cli'));
const getReleasePlan = requireCli('@changesets/get-release-plan').default as (root: string) => Promise<{ releases: { name: string; newVersion: string }[] }>;

test('固定组包含私有桌面包，原生版本同步只改目标字段并拒绝版本分裂', async () => {
  const root = await mkdtemp(join(tmpdir(), 'whikol-release-version-'));
  console.log(`保留版本专项 fixture：${root}`);
  for (const path of ['packages/core', 'plugins', 'apps/desktop/src-tauri', '.changeset']) {
    await mkdir(join(root, path), { recursive: true });
  }
  const json = (path: string, value: unknown) => writeFile(join(root, path), JSON.stringify(value, null, 2) + '\n');
  await json('package.json', { name: 'fixture-root', version: '0.1.0', private: true, packageManager: 'pnpm@9.15.4' });
  await writeFile(join(root, 'pnpm-workspace.yaml'), "packages:\n  - 'packages/*'\n  - 'plugins/*'\n  - 'apps/*'\n");
  await json('packages/core/package.json', { name: '@whikol/core', version: '0.1.0' });
  await json('apps/desktop/package.json', { name: '@whikol/desktop', version: '0.1.0', private: true });
  await writeFile(join(root, '.changeset/config.json'), await readFile(join(repository, '.changeset/config.json')));
  await writeFile(join(root, '.changeset/fixture.md'), '---\n"@whikol/core": patch\n---\n\n仅临时专项的发行计划，不执行 version。\n');
  // 只计算真实 Changesets 计划，不能用正式 version 消耗变更集或修改项目版本。
  const plan = await getReleasePlan(root);
  await json('plan.json', plan);
  assert.deepEqual(plan.releases.map(item => [item.name, item.newVersion]).sort(), [
    ['@whikol/core', '0.1.1'], ['@whikol/desktop', '0.1.1'],
  ]);
  assert.equal(JSON.parse(await readFile(join(root, 'apps/desktop/package.json'), 'utf8')).version, '0.1.0');
  await json('apps/desktop/src-tauri/tauri.conf.json', { version: '0.1.0', bundle: { active: true } });
  await writeFile(join(root, 'apps/desktop/src-tauri/Cargo.toml'), '[package]\nname = "whikol-agent"\nversion = "0.1.0"\n[dependencies]\nexample = "0.1.0"\n');
  await writeFile(join(root, 'apps/desktop/src-tauri/Cargo.lock'), 'version = 4\n[[package]]\nname = "whikol-agent"\nversion = "0.1.0"\n[[package]]\nname = "example"\nversion = "0.1.0"\n');
  assert.equal((await releaseVersion(root, 'check', 'v0.1.0')).version, '0.1.0');
  await assert.rejects(releaseVersion(root, 'check', 'v9.0.0'), /发行标签/);
  await json('packages/core/package.json', { name: '@whikol/core', version: '0.1.1' });
  await assert.rejects(releaseVersion(root, 'sync'), /工作区包/);
  assert.equal(JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version, '0.1.0');
  await json('apps/desktop/package.json', { name: '@whikol/desktop', version: '0.1.1', private: true });
  await assert.rejects(releaseVersion(root), /发行版本不一致/);
  assert.equal((await releaseVersion(root, 'sync')).changed.length, 4);
  assert.equal((await releaseVersion(root, 'check', 'v0.1.1')).changed.length, 0);
  assert.match(await readFile(join(root, 'apps/desktop/src-tauri/Cargo.toml'), 'utf8'), /example = "0.1.0"/);
  assert.match(await readFile(join(root, 'apps/desktop/src-tauri/Cargo.lock'), 'utf8'), /name = "example"\nversion = "0.1.0"/);
  assert.match(await readFile(join(root, '.changeset/fixture.md'), 'utf8'), /core/);
});
