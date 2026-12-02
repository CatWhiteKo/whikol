import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { watchFile, unwatchFile } from 'node:fs';
import { link, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface ConfigSource {
  name: 'router' | 'tools' | 'plugins';
  path: string;
  validate: (data: unknown) => unknown;
}

async function archiveKey(directory: string) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, 'config-backup.key');
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  // 两个引擎同时启动也只能发布一把完整密钥，文件可见时内容已写完。
  const temporary = join(directory, '.key-' + randomBytes(16).toString('hex'));
  await writeFile(temporary, randomBytes(32), { mode: 0o600, flag: 'wx' });
  try {
    await link(temporary, path).catch(error => {
      if (error.code !== 'EEXIST') throw error;
    });
  } finally {
    await unlink(temporary);
  }
  return readFile(path);
}

export async function watchConfigBackups(directory: string, sources: ConfigSource[], onError: () => void) {
  const key = await archiveKey(directory);
  const stops: (() => Promise<void>)[] = [];
  for (const source of sources) {
    const archive = join(directory, 'backups', 'config', source.name);
    await mkdir(archive, { recursive: true, mode: 0o700 });
    let previous = '';
    async function capture() {
      const data = await readFile(source.path);
      source.validate(JSON.parse(data.toString('utf8')));
      const digest = createHash('sha256').update(data).digest('hex');
      if (digest === previous) return;
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
      // 使用随机数使同一毫秒内的修改各自拥有快照，工具参数只写入密文。
      const stamp = new Date().toISOString().replaceAll(':', '-');
      const path = join(archive, stamp + '-' + iv.toString('hex') + '.enc');
      await writeFile(path, Buffer.concat([iv, cipher.getAuthTag(), ciphertext]), { mode: 0o600, flag: 'wx' });
      previous = digest;
    }
    let queue = Promise.resolve();
    const enqueue = () => { queue = queue.then(capture).catch(onError); };
    // 监视路径可处理编辑器通过重命名替换文件的保存方式。
    watchFile(source.path, { persistent: false, interval: 400 }, enqueue);
    enqueue();
    await queue;
    stops.push(async () => { unwatchFile(source.path, enqueue); await queue; });
  }
  return async () => { await Promise.all(stops.map(stop => stop())); };
}

export async function restoreConfig(keyPath: string, snapshot: string, destination: string) {
  const data = await readFile(snapshot);
  const cipher = createDecipheriv('aes-256-gcm', await readFile(keyPath), data.subarray(0, 12));
  cipher.setAuthTag(data.subarray(12, 28));
  const plaintext = Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]);
  // 认证成功才创建文件，恢复路径已存在时交给用户选择新路径。
  await writeFile(destination, plaintext, { flag: 'wx', mode: 0o600 });
}
