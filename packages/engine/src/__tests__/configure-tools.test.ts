import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { configureTools } from '../configure-tools.js';
import { WhikolKernel } from '../kernel.js';

it('真实配置文件的全部 MCP 服务必须具有唯一 ID，停用项也在启动前校验', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'whikol-mcp-config-'));
  const filename = join(directory, 'tools.json');
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  const load = vi.spyOn(kernel, 'loadPlugin');
  try {
    // 同时覆盖混合启用与全停用，确保过滤连接前完成整份配置校验，且不会启动错误命令。
    for (const enabled of [true, false]) {
      await writeFile(filename, JSON.stringify({ servers: [
        { id: 'duplicate', transport: 'stdio', command: 'must-not-launch', allowedTools: ['echo'], enabled },
        { id: 'duplicate', transport: 'sse', url: 'http://127.0.0.1:1/sse', allowedTools: [], enabled: false },
      ] }), 'utf8');
      await expect(configureTools(kernel, filename)).rejects.toMatchObject({
        issues: expect.arrayContaining([expect.objectContaining({ path: ['servers', 1, 'id'], message: 'MCP 服务 ID 重复' })]),
      });
    }
    expect(load).not.toHaveBeenCalled();
  } finally {
    await kernel.dispose();
  }
});
