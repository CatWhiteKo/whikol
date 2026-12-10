import { mkdtemp, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { toolsConfigSchema } from '../configure-tools.js';
import { restoreConfig, watchConfigBackups } from '../config-backups.js';

it('跟踪编辑器替换配置，快照可认证恢复且拒绝覆盖', async () => {
  const root = await mkdtemp(join(tmpdir(), 'whikol-config-'));
  const path = join(root, 'tools.json');
  const first = JSON.stringify({ servers: [] });
  const next = JSON.stringify({ servers: [{ id: 'demo', transport: 'stdio', command: 'demo-command', allowedTools: [] }] });
  await writeFile(path, first);
  const error = vi.fn();
  const stop = await watchConfigBackups(root, [{ name: 'tools', path, validate: toolsConfigSchema.parse }], error);
  const directory = join(root, 'backups', 'config', 'tools');
  try {
    await writeFile(path + '.new', next);
    await rename(path + '.new', path);
    await vi.waitFor(async () => expect(await readdir(directory)).toHaveLength(2), { timeout: 5000 });
    const versions = (await readdir(directory)).sort();
    const snapshot = join(directory, versions[1]!);
    const data = await readFile(snapshot);
    expect(data.includes('demo-command')).toBe(false);
    const restored = join(root, 'restored.json');
    const key = join(root, 'config-backup.key');
    await restoreConfig(key, snapshot, restored);
    expect(await readFile(restored, 'utf8')).toBe(next);
    await expect(restoreConfig(key, snapshot, restored)).rejects.toMatchObject({ code: 'EEXIST' });
    data[12] = data[12]! ^ 1;
    await writeFile(snapshot, data);
    await expect(restoreConfig(key, snapshot, restored + '.bad')).rejects.toThrow();
    expect(error).not.toHaveBeenCalled();
  } finally { await stop(); }
});
