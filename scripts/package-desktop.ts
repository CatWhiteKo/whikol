import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import process from 'node:process';
import { releaseVersion } from './release-version.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
// 使用仓库解析出的绝对加载器 URL，子进程工作目录变化时仍能运行 TypeScript 构建入口。
const tsxLoader = import.meta.resolve('tsx');
// 先拒绝 Node、Cargo 与 Tauri 版本漂移，避免构建出无法对应同一发行标签的安装包。
const { version: releaseVersionNumber } = await releaseVersion(root);
const buildMajor = (await readFile(join(root, '.nvmrc'), 'utf8')).trim();
// 在构建或创建暂存目录前拒绝偏离批准工具链，避免产物随本机 PATH 变化。
if (!/^\d+$/.test(buildMajor) || process.versions.node.split('.')[0] !== buildMajor) {
  throw new Error(`桌面打包需要 Node ${buildMajor}.x，当前为 ${process.version}`);
}
const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error('请运行 pnpm package:desktop');

function run(args: string[]) {
  const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit' });
  return new Promise<void>((accept, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) accept();
      else reject(new Error(`子进程退出：${signal ?? code}`));
    });
  });
}

const args = process.argv.slice(2);
const target = args.indexOf('--target');
const platforms: Record<string, string> = {
  'x86_64-pc-windows-msvc': 'win32-x64',
  'x86_64-unknown-linux-gnu': 'linux-x64',
  'aarch64-apple-darwin': 'darwin-arm64',
  'x86_64-apple-darwin': 'darwin-x64',
};
// Node 和 sqlite-vec 都是本机二进制，必须在目标架构的 runner 上生成。
if (target >= 0 && platforms[args[target + 1]] !== process.platform + '-' + process.arch) {
  throw new Error('打包目标必须与 Node 运行时的平台和架构一致');
}
let config: { version?: string; bundle?: { resources?: Record<string, string> } } = {};
const index = args.indexOf('--config');
if (index >= 0) {
  config = JSON.parse(await readFile(resolve(args[index + 1]), 'utf8'));
  // 自定义打包配置同样不能覆盖已核对的发行版本，否则标签检查会与实际安装包脱节。
  if (config.version !== undefined && config.version !== releaseVersionNumber) throw new Error('自定义打包版本必须与工作区发行版本一致');
  args.splice(index, 2);
}
const parent = join(root, 'apps/desktop/src-tauri/target');
await mkdir(parent, { recursive: true });
// 每次使用独立目录，避免重试或并行打包混入旧版原生依赖。
const stage = await mkdtemp(join(parent, 'package-'));
const runtime = join(stage, 'runtime');
await run([pnpm, 'turbo', 'build', '--filter=@whikol/engine...']);
await run(['--import', tsxLoader, join(root, 'scripts/stage-engine.ts'), runtime]);
await run(['--import', tsxLoader, join(root, 'scripts/smoke-staged-engine.ts'), runtime]);
config.bundle ??= {};
// shadcn组件属于复制到源码的MIT实现，必须随发行包保留完整授权，不能只依赖npm闭包的许可证。
const uiLicense = join(root, 'apps/desktop/src/components/ui/SHADCN-LICENSE.txt');
config.bundle.resources = { ...config.bundle.resources, [runtime]: 'runtime', [uiLicense]: 'licenses/SHADCN-LICENSE.txt' };
const path = join(stage, 'bundle.json');
await writeFile(path, JSON.stringify(config));
await run([pnpm, '--filter', '@whikol/desktop', 'tauri', 'build', ...args, '--config', path]);
