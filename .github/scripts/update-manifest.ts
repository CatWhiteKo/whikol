import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { addDelta, type PreviousManifest, type UpdateEntry } from './update-delta.ts';
import { selectAssets } from './release-assets.ts';

// 验签子进程复用仓库中的加载器，不依赖调用者工作目录中的 node_modules。
const tsxLoader = import.meta.resolve('tsx');

const [artifacts, destination] = process.argv.slice(2);
const { GITHUB_REF_NAME: tag, GITHUB_REPOSITORY: repository, GITHUB_SERVER_URL: host } = process.env;
if (!artifacts || !destination || !tag?.startsWith('v') || !repository || !host) {
  throw new Error('缺少构件目录、输出目录或 GitHub tag 上下文');
}
const platforms = [
  ['windows-x86_64', 'x86_64-pc-windows-msvc'],
  ['darwin-aarch64', 'aarch64-apple-darwin'],
  ['darwin-x86_64', 'x86_64-apple-darwin'],
  ['linux-x86_64', 'x86_64-unknown-linux-gnu'],
];
const manifest: { version: string; pub_date: string; platforms: Record<string, UpdateEntry> } = { version: tag.slice(1), pub_date: new Date().toISOString(), platforms: {} };
await mkdir(destination, { recursive: true });
const previousFeed = await fetch(`${host}/${repository}/releases/latest/download/latest.json`, { signal: AbortSignal.timeout(30000) });
if (!previousFeed.ok && previousFeed.status !== 404) throw new Error('读取上一发布清单失败 ' + previousFeed.status);
const previous = previousFeed.ok ? await previousFeed.json() as PreviousManifest : undefined;
for (const [platform, target] of platforms) {
  const source = join(artifacts, 'whikol-agent-' + target);
  const files = await readdir(source, { recursive: true });
  const { update, assets } = selectAssets(platform, files);
  execFileSync(process.execPath, ['--import', tsxLoader, 'scripts/verify-updater-signature.ts', join(source, update), join(source, update + '.sig')], { stdio: 'inherit' });
  const signature = (await readFile(join(source, update + '.sig'), 'utf8')).trim();
  if (!signature) throw new Error(`${target} 更新包签名为空`);
  // 两个 macOS 架构的 app.tar.gz 可能同名，发布文件名须包含架构。
  const published = (name: string) => target + '-' + basename(name).replace(/[^A-Za-z0-9._-]/g, '_');
  for (const path of assets) {
    await copyFile(join(source, path), join(destination, published(path)));
  }
  manifest.platforms[platform] = {
    signature, url: `${host}/${repository}/releases/download/${encodeURIComponent(tag)}/${published(update)}`,
  };
  await addDelta({ previous, platform, entry: manifest.platforms[platform], next: await readFile(join(source, update)),
    file: join(destination, published(update)), prefix: `${host}/${repository}/releases/download/` });
}
await writeFile(join(destination, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');
