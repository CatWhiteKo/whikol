import { mkdtemp, mkdir, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Context, type ToolHandler } from '@whikol/sdk';
import { expect, it } from 'vitest';
import { filesystemPlugin } from '../index.js';

it('允许在工作区内创建和读取文件，拒绝覆盖、越界以及目录链接', async () => {
  const fixture = await mkdtemp(join(tmpdir(), 'whikol-fs-'));
  const root = join(fixture, 'workspace');
  try {
    await mkdir(root);
    const handlers = new Map<string, ToolHandler>();
    const ctx = {
      toolRegistry: {
        register(definition: { name: string }, handler: ToolHandler) {
          handlers.set(definition.name, handler);
          return () => handlers.delete(definition.name);
        },
      },
      effect: () => {},
    } as unknown as Context;
    filesystemPlugin.apply(ctx, { root, allowedTools: ['read_file'] });
    expect([...handlers.keys()]).toEqual(['read_file']);
    filesystemPlugin.apply(ctx, { root, allowedTools: ['write_file'] });
    const read = handlers.get('read_file')!;
    const write = handlers.get('write_file')!;
    await write({ path: 'notes.txt', content: '首次写入' });
    await expect(write({ path: 'notes.txt', content: '覆盖' })).rejects.toThrow();
    expect(await read({ path: 'notes.txt' })).toEqual({ content: '首次写入' });
    await expect(write({ path: '../outside.txt', content: '越界' })).rejects.toThrow();
    await symlink(fixture, join(root, 'outside'), 'junction');
    await expect(write({ path: 'outside/test.txt', content: '越界' })).rejects.toThrow();
  } finally {
    // 仅清理本用例新建的临时目录，不触碰用户工作区。
    await rm(fixture, { recursive: true, force: true });
  }
});
