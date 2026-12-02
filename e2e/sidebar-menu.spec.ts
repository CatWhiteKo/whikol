import { expect, test, type BrowserContext } from '@playwright/test';
import type { Conversation } from '../apps/desktop/src/lib/engine-client.js';

test.use({ timezoneId: 'Europe/Berlin' });

const make = (id: string, title: string, updatedAt: string, archived = false): Conversation => ({
  id, title, createdAt: updatedAt, updatedAt, pinned: false, archived,
});

async function fixture(context: BrowserContext, initial: Conversation[]) {
  let conversations = [...initial];
  let deleted: Conversation | undefined;
  const patches: { id: string; patch: Partial<Conversation> }[] = [];
  await context.route('http://127.0.0.1:19831/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path === '/health') return route.fulfill({ json: { status: 'ok', storage: true } });
    if (path === '/conversations') {
      const query = url.searchParams.get('q') ?? '';
      return route.fulfill({ json: { conversations: conversations.filter(item =>
        (url.searchParams.get('includeArchived') === 'true' || !item.archived) && item.title.includes(query)) } });
    }
    if (path === '/conversations/undo') {
      conversations.push(deleted!);
      return route.fulfill({ json: { conversation: deleted } });
    }
    if (path.endsWith('/messages')) return route.fulfill({ json: { messages: [] } });
    if (path.startsWith('/conversations/')) {
      const id = path.split('/')[2];
      if (request.method() === 'DELETE') {
        deleted = conversations.find(item => item.id === id);
        conversations = conversations.filter(item => item.id !== id);
        return route.fulfill({ json: { deleted: true, undoToken: '00000000-0000-4000-8000-000000000001' } });
      }
      const patch = request.postDataJSON() as Partial<Conversation>;
      patches.push({ id, patch });
      conversations = conversations.map(item => item.id === id ? { ...item, ...patch } : item);
      return route.fulfill({ json: { conversation: conversations.find(item => item.id === id) } });
    }
    return route.fulfill({ json: { [path.slice(1)]: [] } });
  });
  return patches;
}

test('日历分组及右键、键盘和更多菜单支持置顶、归档恢复与确认删除', async ({ page, context }, info) => {
  await page.clock.install({ time: new Date('2026-12-03T12:00:00+01:00') });
  const patches = await fixture(context, [
    make('today', '今日记录', '2026-12-03T09:00:00+01:00'),
    make('yesterday', '昨日记录', '2026-12-02T00:15:00+01:00'),
    make('week', '周一记录', '2026-11-30T10:00:00+01:00'),
    make('older', '周日记录', '2026-11-29T23:30:00+01:00'),
    make('archived', '旧归档记录', '2026-11-28T10:00:00+01:00', true),
  ]);
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await page.keyboard.press('ControlOrMeta+k');
  const side = page.getByRole('complementary');
  for (const [group, title] of [['今天', '今日记录'], ['昨天', '昨日记录'], ['本周', '周一记录'], ['更早', '周日记录']])
    await expect(side.getByRole('group', { name: group, exact: true })).toContainText(title);
  await expect(side).not.toContainText('旧归档记录');
  const today = side.locator('[data-conversation-id="today"]');
  await today.click({ button: 'right' });
  const menu = page.getByRole('menu', { name: '对话操作' });
  await expect(menu.getByRole('menuitem', { name: '重命名对话' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: '置顶', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(side.getByRole('group', { name: '已置顶', exact: true })).toContainText('今日记录');
  expect(patches).toContainEqual({ id: 'today', patch: { pinned: true } });
  await today.getByRole('button', { name: '今日记录', exact: true }).focus();
  await page.keyboard.press('Shift+F10');
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: '取消置顶', exact: true }).click();
  await expect(side.getByRole('group', { name: '已置顶', exact: true })).toHaveCount(0);
  const more = today.getByRole('button', { name: '对话“今日记录”的更多操作' });
  await more.click();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  await more.click();
  const box = await menu.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await page.screenshot({ path: info.outputPath('sidebar-menu.png') });
  await menu.getByRole('menuitem', { name: '归档', exact: true }).click();
  await expect(today).toHaveCount(0);
  await side.getByRole('button', { name: '已归档对话', exact: true }).click();
  const archivedToday = side.locator('[data-conversation-id="today"]');
  await expect(archivedToday).toContainText('今日记录');
  await expect(side).toContainText('旧归档记录');
  const search = side.locator('[data-whikol-search]');
  await search.fill('今日');
  await expect(side).not.toContainText('旧归档记录');
  await search.fill('');
  await expect(side).toContainText('旧归档记录');
  await page.screenshot({ path: info.outputPath('sidebar-archived.png') });
  await archivedToday.getByRole('button', { name: '更多操作', exact: false }).click();
  await menu.getByRole('menuitem', { name: '恢复到对话列表' }).click();
  await expect(archivedToday).toHaveCount(0);
  await side.getByRole('button', { name: '返回对话列表', exact: true }).click();
  await expect(today).toBeVisible();
  await today.getByRole('button', { name: '更多操作', exact: false }).click();
  await menu.getByRole('menuitem', { name: '删除对话' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '取消', exact: true }).click();
  await expect(today).toBeVisible();
  await side.getByRole('button', { name: '已归档对话', exact: true }).click();
  const archived = side.locator('[data-conversation-id="archived"]');
  await archived.getByRole('button', { name: '更多操作', exact: false }).click();
  await menu.getByRole('menuitem', { name: '删除对话' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '删除对话', exact: true }).click();
  await expect(archived).toHaveCount(0);
  await side.getByRole('button', { name: '撤销最近删除（Ctrl/⌘+Z）', exact: true }).click();
  await expect(archived).toBeVisible();
  await side.getByRole('button', { name: '返回对话列表', exact: true }).click();
  await expect(side).not.toContainText('旧归档记录');
});

test('夏令时后的昨天使用本地零点，周日深夜仍属于更早', async ({ page, context }) => {
  await page.clock.install({ time: new Date('2026-03-30T00:30:00+02:00') });
  await fixture(context, [
    make('sunday', '周日凌晨', '2026-03-29T00:30:00+01:00'),
    make('saturday', '周六深夜', '2026-03-28T23:30:00+01:00'),
  ]);
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await page.keyboard.press('ControlOrMeta+k');
  const side = page.getByRole('complementary');
  await expect(side.getByRole('group', { name: '昨天', exact: true })).toContainText('周日凌晨');
  await expect(side.getByRole('group', { name: '更早', exact: true })).toContainText('周六深夜');
  await expect(side.getByRole('group', { name: '本周', exact: true })).toHaveCount(0);
});

test('元数据更新失败保留原记录并在侧栏显示可重试错误', async ({ page, context }) => {
  await fixture(context, [make('today', '待更新记录', new Date().toISOString())]);
  let fail = true;
  await context.route('http://127.0.0.1:19831/conversations/today', route => {
    if (route.request().method() === 'PATCH' && fail) {
      fail = false;
      return route.fulfill({ status: 503, json: { error: 'fixture unavailable' } });
    }
    return route.fallback();
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await page.keyboard.press('ControlOrMeta+k');
  const side = page.getByRole('complementary');
  const more = side.getByRole('button', { name: '对话“待更新记录”的更多操作', exact: true });
  await more.click();
  await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
  await expect(side.getByRole('alert')).toHaveText('无法更新对话，请检查引擎连接后重试。');
  await expect(side.getByRole('group', { name: '已置顶', exact: true })).toHaveCount(0);
  await more.click();
  await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
  await expect(side.getByRole('group', { name: '已置顶', exact: true })).toContainText('待更新记录');
  await expect(side.getByRole('alert')).toHaveCount(0);
});
