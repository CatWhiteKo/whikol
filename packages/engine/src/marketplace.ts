import { AgentInputSchema } from '@whikol/core';
import { WorkflowSchema } from '@whikol/plugin-orchestrator-workflow';
import { Hono } from 'hono';
import { z } from 'zod';
import { communityName, templateSchema, type MarketplacePlugins } from './community-plugins.js';

const metadata = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(500),
});
const entry = z.discriminatedUnion('kind', [
  metadata.extend({ kind: z.literal('plugin'), definition: templateSchema }).strict(),
  metadata.extend({ kind: z.literal('agent'), definition: AgentInputSchema }).strict(),
  metadata.extend({ kind: z.literal('workflow'), definition: WorkflowSchema }).strict(),
]);
export const CatalogSchema = z.object({ version: z.literal(1), entries: z.array(entry).max(1000) })
  .strict().superRefine(({ entries }, ctx) => {
    const ids = new Set<string>();
    for (const item of entries) {
      if (ids.has(item.id)) ctx.addIssue({ code: 'custom', message: '目录标识重复：' + item.id });
      ids.add(item.id);
    }
  });

const catalogUrl = 'https://raw.githubusercontent.com/CatWhiteKo/whikol-agent/main/marketplace/catalog.json';
export function marketplaceRoutes(read: typeof fetch = fetch, plugins?: MarketplacePlugins) {
  const app = new Hono();
  const load = async () => {
    // 只读取项目主分支的审核目录，模板预览和下载不执行其中的工作流。
    const response = await read(catalogUrl, { redirect: 'error', signal: AbortSignal.timeout(8000) })
      .catch(() => undefined);
    if (!response?.ok) return undefined;
    const catalog = CatalogSchema.safeParse(await response.json().catch(() => null));
    return catalog.success ? catalog.data : undefined;
  };
  app.get('/', async c => {
    const catalog = await load();
    return catalog ? c.json(catalog) : c.json({ error: '无法读取有效的 GitHub 社区目录' }, 502);
  });
  app.get('/plugins', c => c.json({ plugins: plugins?.list() ?? [] }));
  app.post('/plugins/:id/install', async c => {
    if (!plugins) return c.json({ error: '安装服务未启动' }, 503);
    const catalog = await load();
    if (!catalog) return c.json({ error: '无法读取有效的 GitHub 社区目录' }, 502);
    const item = catalog.entries.find(item => item.kind === 'plugin' && item.id === c.req.param('id'));
    if (item?.kind !== 'plugin') return c.json({ error: '目录中无此插件' }, 404);
    plugins.install(item);
    return c.json({ id: item.id, toolName: communityName(item.id) });
  });
  app.delete('/plugins/:id', c => {
    if (!plugins) return c.json({ error: '安装服务未启动' }, 503);
    const id = c.req.param('id');
    if (!plugins.list().some(item => item.id === id)) return c.json({ error: '插件未安装' }, 404);
    plugins.uninstall(id);
    return c.json({ id, toolName: communityName(id) });
  });
  return app;
}
