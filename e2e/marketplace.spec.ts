import { expect, test } from '@playwright/test';
import catalog from '../marketplace/catalog.json' with { type: 'json' };

test('市场搜索、安装三类条目、重开并卸载插件', async ({ page, context }) => {
  const agent = catalog.entries.find((entry) => entry.kind === 'agent')!;
  const workflow = catalog.entries.find((entry) => entry.kind === 'workflow')!;
  const plugin = { kind: 'plugin', id: 'format', name: '社区格式工具', description: '文本模板', definition: { type: 'text-template', fields: ['text'], template: '{{text}}' } };
  const installed = { id: plugin.id, toolName: 'community_format' };
  let hasPlugin = false;
  const agents: object[] = [];
  await context.route('http://127.0.0.1:19831/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/marketplace') return route.fulfill({ json: { version: 1, entries: [agent, workflow, plugin] } });
    if (path === '/marketplace/plugins') return route.fulfill({ json: { plugins: hasPlugin ? [installed] : [] } });
    if (path.startsWith('/marketplace/plugins/format')) {
      hasPlugin = request.method() === 'POST';
      return route.fulfill({ json: installed });
    }
    if (path === '/agents' && request.method() === 'POST') {
      const saved = { ...request.postDataJSON(), id: 'role' };
      agents.push(saved);
      return route.fulfill({ json: { agent: saved } });
    }
    if (path === '/agents') return route.fulfill({ json: { agents } });
    return route.fulfill({ json: { [path.slice(1)]: [] } });
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const enter = async () => {
    const button = page.getByRole('button', { name: '社区市场' });
    if (!await button.isVisible()) await page.getByRole('button', { name: '切换侧栏' }).click();
    await button.click();
  };
  await enter();
  await expect(page.getByRole('link', { name: '通过 PR 投稿' })).toHaveAttribute('href', 'https://github.com/CatWhiteKo/whikol-agent/blob/main/marketplace/README.md');
  await page.getByRole('textbox', { name: '搜索社区目录' }).fill(agent.name);
  await expect(page.getByRole('article')).toHaveCount(1);
  await page.getByRole('button', { name: '添加到本地' }).click();
  await expect(page.getByRole('button', { name: '已添加' })).toBeDisabled();
  await page.getByRole('textbox', { name: '搜索社区目录' }).fill('');
  const category = page.getByRole('combobox', { name: '条目类别' });
  await category.selectOption('workflow');
  await page.getByRole('button', { name: '添加到本地' }).click();
  await expect(page.getByRole('button', { name: '已添加' })).toBeDisabled();
  await category.selectOption('plugin');
  await page.getByRole('button', { name: '安装', exact: true }).click();
  await expect(page.getByText('工具名 · community_format')).toBeVisible();
  await page.reload();
  await enter();
  await expect(page.getByRole('button', { name: '已添加' })).toHaveCount(2);
  await page.getByRole('button', { name: '卸载' }).click();
  await expect(page.getByRole('button', { name: '安装', exact: true })).toBeVisible();
});
