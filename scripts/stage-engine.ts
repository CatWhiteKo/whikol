import { access, chmod, copyFile, cp, lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = fileURLToPath(new URL('../', import.meta.url));
const buildMajor = (await readFile(join(root, '.nvmrc'), 'utf8')).trim();
// 复制当前可执行文件前必须对齐批准的构建主版本，不能因开发机 PATH 静默带入另一套运行时。
if (!/^\d+$/.test(buildMajor) || process.versions.node.split('.')[0] !== buildMajor) {
  throw new Error(`请使用 .nvmrc 指定的 Node ${buildMajor}.x 暂存引擎，当前为 ${process.version}`);
}
const [argument, ...extra] = process.argv.slice(2);
if (!argument || extra.length) throw new Error('用法：node scripts/stage-engine.ts <空目标目录>');
const target = resolve(argument);
await mkdir(target, { recursive: true });
if ((await lstat(target)).isSymbolicLink() || (await readdir(target)).length) throw new Error('请选择空目标目录');

const rootModules = join(target, 'node_modules');
const staged = new Map<string, string>();

function runtimeFile(file: string) {
  // 仅排除已知的类型声明和 JS/声明源码映射；许可证、WASM、Worker 与原生资源保持原样。
  return !/(?:\.d\.[cm]?ts|\.[cm]?js\.map|\.d\.[cm]?ts\.map)$/.test(basename(file));
}

async function locate(source: string, name: string, optional: boolean) {
  // pnpm 的同级虚拟存储目录还可能提供 peer 依赖，所以从包本身按 Node 搜索顺序解析。
  const paths = createRequire(join(source, 'package.json')).resolve.paths(name);
  if (!paths) return;
  for (const directory of paths) {
    const candidate = join(directory, name);
    const found = await realpath(candidate).catch(error => {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && (error as NodeJS.ErrnoException).code !== 'ENOTDIR') throw error;
    });
    if (found) return found;
  }
  if (!optional) throw new Error(source + ' 缺少依赖 ' + name);
}

async function copyPackage(source: string, destination: string, ancestors: string[]): Promise<void> {
  const manifest = JSON.parse(await readFile(join(source, 'package.json'), 'utf8')) as { name: string; dependencies?: Record<string, string>; peerDependencies?: Record<string, string>; optionalDependencies?: Record<string, string>; peerDependenciesMeta?: Record<string, { optional?: boolean }> };
  const workspace = manifest.name.startsWith('@whikol/');
  staged.set(destination, source);
  await mkdir(destination, { recursive: true });
  if (workspace) {
    await copyFile(join(source, 'package.json'), join(destination, 'package.json'));
    await cp(join(source, 'dist'), join(destination, 'dist'), {
      // 工作区也有与源码同目录的测试；不把这些仅供开发的入口复制进发行运行时。
      recursive: true, filter: file => basename(file) !== '__tests__' && !/\.(?:test|spec)\.[cm]?js$/.test(basename(file)) && runtimeFile(file),
    });
  } else {
    // 将 pnpm 链接解析为普通文件，安装器搬移目录后仍能加载 Worker、WASM 和原生扩展。
    await cp(source, destination, {
      recursive: true, dereference: true,
      filter: file => basename(file) !== 'node_modules' && runtimeFile(file),
    });
  }
  const names = new Set(Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies, ...manifest.optionalDependencies }));
  for (const name of names) {
    // 类型包没有运行时入口，不进入最终安装包的生产依赖闭包。
    if (name.startsWith('@types/')) continue;
    // 存储统一走 node:sqlite；Drizzle 的该可选 peer 无需进入发行包及其依赖闭包。
    if (manifest.name === 'drizzle-orm' && name === 'better-sqlite3') continue;
    const optional = Object.hasOwn(manifest.optionalDependencies ?? {}, name) || manifest.peerDependenciesMeta?.[name]?.optional === true;
    const dependency = await locate(source, name, optional);
    if (!dependency) continue;
    const search = [join(destination, 'node_modules'), ...ancestors];
    const visible = search.map(dir => join(dir, name)).find(path => staged.has(path));
    if (visible && staged.get(visible) === dependency) continue;
    // 默认提升至根目录；同名版本冲突时只在当前引用方下面放置所需版本。
    const directory = visible ? search[0] : rootModules;
    const scoped = join(directory, name);
    await copyPackage(dependency, scoped, directory === rootModules ? [rootModules] : search);
  }
}

await access(join(root, 'packages', 'engine', 'dist', 'bin.js'));
await copyPackage(join(root, 'packages', 'engine'), join(target, 'engine'), [rootModules]);
await writeFile(join(target, 'engine', 'bin.js'), "import './dist/bin.js';\n");
const runtime = join(target, process.platform === 'win32' ? 'node.exe' : 'node');
await copyFile(process.execPath, runtime);
await chmod(runtime, 0o755);
// 官方压缩发行版的许可证位于 Windows 可执行文件旁边或 Unix bin 的父目录。
const licensePaths = [join(root, 'scripts', 'node-' + process.version + '-LICENSE.txt'), join(dirname(process.execPath), 'LICENSE')];
if (basename(dirname(process.execPath)) === 'bin') licensePaths.push(join(dirname(dirname(process.execPath)), 'LICENSE'));
let runtimeLicense: Buffer | string | undefined;
for (const path of licensePaths) {
  runtimeLicense = await readFile(path).catch(error => {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  });
  if (runtimeLicense) break;
}
if (!runtimeLicense) {
  const response = await fetch('https://raw.githubusercontent.com/nodejs/node/' + process.version + '/LICENSE');
  if (!response.ok) throw new Error('缺少当前 Node 发行版许可证：HTTP ' + response.status);
  runtimeLicense = await response.text();
}
await writeFile(join(target, 'NODE-LICENSE.txt'), runtimeLicense);
console.log(`已生成 ${process.platform}-${process.arch} 引擎资源，包含 ${staged.size} 个包。`);
