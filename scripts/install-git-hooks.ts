import { lstatSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import console from 'node:console';
import hooks from 'simple-git-hooks';

function git(root: string, args: string[], allowMissing = false) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0 && !(allowMissing && result.status === 1)) throw new Error(result.stderr || 'Git hook 路径查询失败');
  return result.stdout.trim();
}

export async function installGitHooks(root: string) {
  // 自定义路径可能属于其他 hook 管理器；已有文件甚至断链也不能被本项目悄悄替换。
  if (git(root, ['config', '--get', 'core.hooksPath'], true)) throw new Error('已配置 core.hooksPath，请先人工确认 hook 管理方式');
  const hook = resolve(root, git(root, ['rev-parse', '--git-path', 'hooks']), 'pre-commit');
  if (lstatSync(hook, { throwIfNoEntry: false })) throw new Error('pre-commit 已存在，拒绝覆盖；请人工合并检查命令');
  const configFile = join(root, '.simple-git-hooks.json');
  const config = JSON.parse(await readFile(configFile, 'utf8'));
  // simple-git-hooks 默认会删除未配置的 hook，必须显式保留用户已有的其他 hook。
  if (config.preserveUnused !== true || typeof config['pre-commit'] !== 'string' || !config['pre-commit'].trim()
    || Object.keys(config).some(key => !['pre-commit', 'preserveUnused'].includes(key))) {
    throw new Error('安装配置只能包含 pre-commit，且必须 preserveUnused=true');
  }
  await hooks.setHooksFromConfig(root, ['node', 'simple-git-hooks', configFile]);
  return hook;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 2) throw new Error('用法：pnpm hooks:install');
  console.log(await installGitHooks(fileURLToPath(new URL('../', import.meta.url))));
}
