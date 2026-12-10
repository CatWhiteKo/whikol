import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import process from 'node:process';
import console from 'node:console';
import { spawn } from 'node:child_process';

const repository = fileURLToPath(new URL('../', import.meta.url));

function replaceVersion(text: string, expression: RegExp, version: string, label: string) {
  let count = 0;
  const updated = text.replace(expression, (_match, before, _old, after) => {
    count++;
    return before + version + after;
  });
  if (count !== 1) throw new Error(`${label} 必须恰好包含一个发行版本字段`);
  return updated;
}

export async function releaseVersion(root: string, mode = 'check', tag?: string) {
  if (!['check', 'sync'].includes(mode)) throw new Error('版本操作仅支持 check 或 sync');
  const packages: { filename: string; name: string; version: string }[] = [];
  for (const group of ['packages', 'plugins', 'apps']) {
    for (const entry of await readdir(join(root, group), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const filename = join(root, group, entry.name, 'package.json');
      const data = JSON.parse(await readFile(filename, 'utf8'));
      packages.push({ filename, ...data });
    }
  }
  const desktop = packages.find(pkg => pkg.name === '@whikol/desktop');
  const version = desktop?.version;
  // 原生安装与更新按正式三段版本校验；不能把未知版本或工作区分裂静默传播到发行元数据。
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('桌面发行版本必须是 MAJOR.MINOR.PATCH');
  if (!packages.length || packages.some(pkg => !pkg.name?.startsWith('@whikol/') || pkg.version !== version)) {
    throw new Error('全部工作区包必须属于 @whikol 固定组且版本一致');
  }
  if (tag !== undefined && tag !== `v${version}`) throw new Error(`发行标签必须为 v${version}，收到 ${tag}`);
  const rootFile = join(root, 'package.json');
  const cargoFile = join(root, 'apps/desktop/src-tauri/Cargo.toml');
  const lockFile = join(root, 'apps/desktop/src-tauri/Cargo.lock');
  const tauriFile = join(root, 'apps/desktop/src-tauri/tauri.conf.json');
  const inputs = await Promise.all([rootFile, cargoFile, lockFile, tauriFile].map(path => readFile(path, 'utf8')));
  // 只修改 Cargo 根包的字段，避免误把依赖版本或 Rust 最低版本当成应用版本。
  const outputs = [
    replaceVersion(inputs[0], /^(\s*"version"\s*:\s*")([^"]+)(")/gm, version, rootFile),
    replaceVersion(inputs[1], /(\[package\][\s\S]*?^version\s*=\s*")([^"]+)(")/m, version, cargoFile),
    replaceVersion(inputs[2], /(\[\[package\]\]\r?\nname = "whikol-agent"\r?\nversion = ")([^"]+)(")/g, version, lockFile),
    replaceVersion(inputs[3], /^(\s*"version"\s*:\s*")([^"]+)(")/gm, version, tauriFile),
  ];
  const files = [rootFile, cargoFile, lockFile, tauriFile];
  const changed = files.filter((_file, index) => outputs[index] !== inputs[index]);
  if (mode === 'check' && changed.length) throw new Error(`发行版本不一致：${changed.join(', ')}`);
  // 所有输入校验完成才开始写入；失败保留明确错误，后续 check 会阻止半完成版本进入打包。
  if (mode === 'sync') for (const [index, filename] of files.entries()) {
    if (outputs[index] !== inputs[index]) await writeFile(filename, outputs[index].replace(/\r\n/g, '\n'), 'utf8');
  }
  return { version, packages: packages.length, changed };
}

async function run(args: string[]) {
  const pnpm = process.env.npm_execpath;
  if (!pnpm) throw new Error('请通过 pnpm 运行正式版本流程');
  await new Promise<void>((accept, reject) => {
    const child = spawn(process.execPath, [pnpm, ...args], { cwd: repository, stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', (code, signal) => code === 0 ? accept() : reject(new Error(`版本子进程失败：${signal ?? code}`)));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode = 'check', ...extra] = process.argv.slice(2);
  if (extra.length || !['check', 'sync', 'version'].includes(mode)) throw new Error('用法：release-version.ts check|sync|version');
  if (mode === 'version') {
    await releaseVersion(repository);
    await run(['exec', 'changeset', 'version']);
    await releaseVersion(repository, 'sync');
    await run(['install', '--lockfile-only']);
  }
  const tag = process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : undefined;
  console.log(JSON.stringify(await releaseVersion(repository, mode === 'sync' ? 'sync' : 'check', tag)));
}
