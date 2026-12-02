import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { MarketplacePlugins } from '../community-plugins.js';
import { marketplaceRoutes } from '../marketplace.js';
import { WhikolKernel } from '../kernel.js';

it('安装目录工具后按权限执行，重启可离线恢复，卸载后停止执行', async () => {
  const catalog = await readFile(new URL('../../../../marketplace/catalog.json', import.meta.url), 'utf8');
  const dir = await mkdtemp(join(tmpdir(), 'whikol-market-'));
  const dbPath = join(dir, 'community.db');
  const name = 'community_action_item';
  const input = { task: '更新清单', owner: '小李', due: '周一' };
  for (const phase of ['install', 'restore', 'removed']) {
    const kernel = new WhikolKernel({ logLevel: 'silent' });
    try {
      await kernel.loadPlugin('community', MarketplacePlugins, { dbPath }).await();
      const routes = marketplaceRoutes(async () => new Response(catalog), kernel.ctx.marketplacePlugins);
      if (phase === 'install') expect((await routes.request('/plugins/action-item/install', { method: 'POST' })).status).toBe(200);
      const tools = kernel.ctx.toolRegistry;
      if (phase === 'removed') { expect(tools.list([name])).toEqual([]); continue; }
      expect((await tools.execute({ id: '1', name, input }, [])).isError).toBe(true);
      expect((await tools.execute({ id: '2', name, input }, [name])).content).toBe('- [ ] 更新清单（负责人：小李，截止：周一）');
      if (phase === 'restore') {
        expect((await routes.request('/plugins/action-item', { method: 'DELETE' })).status).toBe(200);
        expect(tools.list([name])).toEqual([]);
      }
    } finally { await kernel.dispose(); }
  }
});
