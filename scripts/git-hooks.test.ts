import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
import { fileURLToPath, URL, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import console from 'node:console';
import assert from 'node:assert/strict';
import test from 'node:test';
import { installGitHooks } from './install-git-hooks.ts';

const repository = fileURLToPath(new URL('../', import.meta.url));

test('显式安装保留其他 hook、拒绝覆盖，并只读检查临时暂存的 TS/TSX 和格式文件', async () => {
  const root = await mkdtemp(join(tmpdir(), 'whikol-git-hooks-'));
  console.log(`保留 hook 专项 fixture：${root}`);
  const env = { ...process.env, PATH: join(repository, 'node_modules/.bin') + delimiter + process.env.PATH };
  const git = (args: string[]) => spawnSync('git', args, { cwd: root, encoding: 'utf8', env, timeout: 30000 });
  assert.equal(git(['init', '--initial-branch=main']).status, 0);
  await writeFile(join(root, 'package.json'), '{ "name": "hook-fixture", "private": true, "type": "module" }\n');
  for (const name of ['.simple-git-hooks.json', 'lint-staged.config.mjs', '.prettierrc']) {
    await writeFile(join(root, name), await readFile(join(repository, name)));
  }
  await writeFile(join(root, 'eslint.config.mjs'), `import config from ${JSON.stringify(pathToFileURL(join(repository, 'eslint.config.mjs')).href)};\nexport default config;\n`);
  await mkdir(join(root, '.git/hooks'), { recursive: true });
  const other = join(root, '.git/hooks/post-commit');
  await writeFile(other, '#!/bin/sh\n# 用户原有 hook\n');
  const hook = await installGitHooks(root);
  assert.match(await readFile(hook, 'utf8'), /lint-staged --fail-on-changes/);
  assert.equal(await readFile(other, 'utf8'), '#!/bin/sh\n# 用户原有 hook\n');
  await assert.rejects(installGitHooks(root), /拒绝覆盖/);
  assert.equal(git(['config', 'core.hooksPath', '.git/custom-hooks']).status, 0);
  await assert.rejects(installGitHooks(root), /core.hooksPath/);
  assert.equal(git(['config', '--unset', 'core.hooksPath']).status, 0);
  const staged = {
    'sample.ts': 'export const value: number = 1;\n',
    'view.tsx': 'export const View = () => <div />;\n',
    'data.json': '{\n  "ok": true\n}\n',
    'config.yaml': 'ok: true\n',
    'readme.md': '# Fixture\n',
  };
  for (const [name, text] of Object.entries(staged)) await writeFile(join(root, name), text);
  assert.equal(git(['add', '--', ...Object.keys(staged)]).status, 0);
  let result = git(['hook', 'run', 'pre-commit']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  await writeFile(join(root, 'sample.ts'), 'const unused: number = 1;\n');
  assert.equal(git(['add', '--', 'sample.ts']).status, 0);
  result = git(['hook', 'run', 'pre-commit']);
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /no-unused-vars/);
  await writeFile(join(root, 'sample.ts'), staged['sample.ts']);
  await writeFile(join(root, 'data.json'), '{"ok":true}\n');
  assert.equal(git(['add', '--', 'sample.ts', 'data.json']).status, 0);
  result = git(['hook', 'run', 'pre-commit']);
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /prettier --check/);
  // 检查失败仍保留原文，证明配置没有借提交检查执行 --fix 或 --write。
  assert.equal(await readFile(join(root, 'data.json'), 'utf8'), '{"ok":true}\n');
});
