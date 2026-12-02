import { expect, test } from '@playwright/test';

test('Hash 路由支持直接打开、刷新、侧栏与历史导航，新建快捷键回到聊天', async ({ page, context }) => {
  let created = 0;
  const history = { id: 'history', title: '路由历史', pinned: false, archived: false, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  await context.route('http://127.0.0.1:19831/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/health') return route.fulfill({ json: { status: 'ok', providers: 1, storage: true } });
    if (path === '/providers') return route.fulfill({ json: { providers: [{ id: 'alpha', name: 'alpha', models: ['alpha-model'] }] } });
    if (path === '/conversations' && route.request().method() === 'POST') {
      created++;
      return route.fulfill({ json: { conversation: { ...history, id: 'new', title: '新对话' } } });
    }
    if (path === '/conversations') return route.fulfill({ json: { conversations: [history] } });
    if (path.endsWith('/messages')) return route.fulfill({ json: { messages: [] } });
    if (path === '/agents') return route.fulfill({ json: { agents: [] } });
    if (path === '/memories') return route.fulfill({ json: { memories: [] } });
    if (path === '/plugins' || path === '/marketplace/plugins') return route.fulfill({ json: { plugins: [] } });
    if (path === '/marketplace') return route.fulfill({ json: { version: 1, entries: [] } });
    return route.fulfill({ status: 404 });
  });
  const base = process.env.WHIKOL_E2E_URL!;
  await page.goto(base + '/#/workflow', { waitUntil: 'domcontentloaded' });
  const workflow = page.getByRole('heading', { name: '工作流', exact: true });
  await expect(workflow).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(workflow).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: '返回聊天' }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator('[data-whikol-chat-input]')).toBeVisible();

  const openSidebar = async () => {
    const sidebar = page.getByRole('complementary');
    // 工作流等独立页面保留全局侧栏快捷键，不依赖只在聊天头部出现的切换按钮。
    if (!await sidebar.isVisible()) await page.keyboard.press('ControlOrMeta+b');
    return sidebar;
  };
  await (await openSidebar()).getByRole('button', { name: '记忆管理', exact: true }).click();
  await expect(page).toHaveURL(/#\/memory$/);
  await expect(page.getByRole('main').getByRole('searchbox')).toBeVisible();
  await page.goBack();
  await expect(page.locator('[data-whikol-chat-input]')).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/#\/memory$/);
  for (const [name, path] of [['插件管理', 'plugins'], ['社区市场', 'marketplace'], ['工作流', 'workflow']] as const) {
    await (await openSidebar()).getByRole('button', { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp('#/' + path + '$'));
    await expect(page.getByRole('main')).toBeVisible();
  }
  // 全局新建不能依赖旧页面状态；路由切回聊天后仍复用已有创建动作。
  await page.getByRole('heading', { name: '工作流', exact: true }).click();
  await page.keyboard.press('ControlOrMeta+n');
  await expect(page).toHaveURL(/#\/$/);
  await expect.poll(() => created).toBe(1);
  await expect(page.locator('[data-whikol-chat-input]')).toBeVisible();
  await page.goto(base + '/#/missing-page', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator('[data-whikol-chat-input]')).toBeVisible();
});
