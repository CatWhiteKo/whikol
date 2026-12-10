import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { WhikolKernel } from '../kernel.js';
import { startEngineServer } from '../server.js';
import { ToolPermissions } from '../tool-permissions.js';

it('撤销已发布的工具、拒绝越权修改并在重启后继续执行限制', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'whikol-permissions-'));
  const path = join(directory, 'tools.sqlite');
  const permissions = new ToolPermissions(path, ['read_file']);
  const kernel = new WhikolKernel({ toolPolicy: permissions });
  const server = await startEngineServer(kernel, { permissions, allowedTools: ['read_file'], permissionToken: 'test-token', port: 0 });
  const handler = vi.fn(async () => ({ content: 'read' }));
  const update = (name: string, allowed: boolean, token?: string, origin?: string) => fetch(
    'http://127.0.0.1:' + server.port + '/permissions/tools/' + name, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', ...(token && { authorization: 'Bearer ' + token }), ...(origin && { origin }) },
      body: JSON.stringify({ allowed }),
    });
  try {
    kernel.ctx.toolRegistry.register({ name: 'read_file', description: '', inputSchema: {} }, handler);
    const captured = kernel.ctx.toolRegistry.list(['read_file']).map(tool => tool.name);
    expect(captured).toEqual(['read_file']);
    expect((await update('read_file', false)).status).toBe(403);
    expect((await update('read_file', false, 'test-token', 'https://external.test')).status).toBe(403);
    expect((await update('outside', true, 'test-token')).status).toBe(403);
    expect((await update('read_file', false, 'test-token')).status).toBe(200);
    expect(kernel.ctx.toolRegistry.list(captured)).toEqual([]);
    expect((await kernel.ctx.toolRegistry.execute({ id: 'late', name: 'read_file', input: {} }, captured)).isError).toBe(true);
    expect(handler).not.toHaveBeenCalled();
  } finally {
    await server.close();
    await kernel.dispose();
    permissions.close();
  }
  const reopened = new ToolPermissions(path, ['read_file']);
  try { expect(reopened.allows('read_file')).toBe(false); } finally { reopened.close(); }
});
