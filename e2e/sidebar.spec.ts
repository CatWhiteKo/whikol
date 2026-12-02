import { expect, test } from '@playwright/test';
import type { Conversation } from '../apps/desktop/src/lib/engine-client.js';

test('全文搜索使用引擎结果，迟到响应不覆盖新查询且清空后恢复列表', async ({ context, page }) => {
  const make = (id: string, title: string): Conversation => ({
    id, title, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), pinned: false, archived: false,
  });
  const bodyMatch = make('body-match', '日常记录');
  const previousMatch = make('previous-match', '另一条历史');
  let releasePrevious!: () => void;
  const previousReleased = new Promise<void>(resolve => { releasePrevious = resolve; });
  let startedPrevious!: () => void;
  const previousStarted = new Promise<void>(resolve => { startedPrevious = resolve; });
  let previousFinished = false;
  const messageRequests: string[] = [];
  await context.route('http://127.0.0.1:19831/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/conversations') {
      const query = url.searchParams.get('q');
      if (query === '退款') {
        startedPrevious();
        await previousReleased;
        await route.fulfill({ json: { conversations: [previousMatch] } });
        previousFinished = true;
        return;
      }
      if (query === '失败') return route.fulfill({ status: 500, json: { error: 'fixture failure' } });
      return route.fulfill({ json: { conversations: query === '细节 & ?' ? [bodyMatch] : [bodyMatch, previousMatch] } });
    }
    if (url.pathname.endsWith('/messages')) {
      messageRequests.push(url.pathname);
      return route.fulfill({ json: { messages: [] } });
    }
    return route.fulfill({ json: { [url.pathname.slice(1)]: [] } });
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const side = page.getByRole('complementary');
  if (!await side.isVisible()) await page.getByRole('button', { name: '切换侧栏' }).click();
  const search = side.getByRole('textbox', { name: '搜索对话…' });
  await expect(side.getByRole('button', { name: '另一条历史', exact: true })).toBeVisible();
  await search.fill('退款');
  await previousStarted;
  await search.fill('细节 & ?');
  await expect(side.getByRole('button', { name: '日常记录', exact: true })).toBeVisible();
  await expect(side.getByRole('button', { name: '另一条历史', exact: true })).toHaveCount(0);
  releasePrevious();
  await expect.poll(() => previousFinished).toBe(true);
  await expect(side.getByRole('button', { name: '日常记录', exact: true })).toBeVisible();
  await expect(side.getByRole('button', { name: '另一条历史', exact: true })).toHaveCount(0);
  // 搜索只下载匹配会话列表，不能为了查询而读取所有历史正文。
  expect(messageRequests).toEqual(['/conversations/body-match/messages']);
  await search.fill('失败');
  await expect(side.getByRole('alert')).toHaveText('搜索失败，请检查引擎连接。');
  await search.fill('');
  await expect(side.getByRole('button', { name: '日常记录', exact: true })).toBeVisible();
  await expect(side.getByRole('button', { name: '另一条历史', exact: true })).toBeVisible();
  await expect(side.getByRole('alert')).toHaveCount(0);
});

test('侧栏新建、重命名、切换及确认删除后恢复下一条历史', async ({ context, page }) => {
  const make = (id: string, title: string): Conversation => ({
    id, title, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), pinned: false, archived: false,
  });
  const older = make('older', '已有会话');
  let rows = [older];
  await context.route('http://127.0.0.1:19831/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/conversations') {
      if (req.method() === 'POST') {
        const created = make('new', '新对话');
        rows.unshift(created);
        return route.fulfill({ json: { conversation: created } });
      }
      return route.fulfill({ json: { conversations: rows } });
    }
    if (path === '/conversations/new') {
      if (req.method() === 'DELETE') {
        rows = rows.filter((row) => row.id !== 'new');
        return route.fulfill({ json: { deleted: true, undoToken: '00000000-0000-4000-8000-000000000001' } });
      }
      const edited = rows.find((row) => row.id === 'new')!;
      edited.title = req.postDataJSON().title;
      return route.fulfill({ json: { conversation: edited } });
    }
    if (path.endsWith('/messages')) return route.fulfill({ json: { messages: [{ id: 'msg', role: 'user', content: [{ type: 'text', text: path.includes('/older/') ? '原有历史正文' : '新会话正文' }] }] } });
    return route.fulfill({ json: { [path.slice(1)]: [] } });
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const side = page.getByRole('complementary');
  async function show() {
    if (!await side.isVisible()) await page.getByRole('button', { name: '切换侧栏' }).click();
  }
  const log = page.getByRole('log');
  await expect(log).toContainText('原有历史正文');
  await show();
  await side.getByRole('button', { name: '新对话', exact: true }).click();
  await show();
  const row = side.locator('.group').filter({ has: page.getByRole('button', { name: '新对话', exact: true }) });
  await row.hover();
  await row.getByRole('button', { name: '对话“新对话”的更多操作' }).click();
  await page.getByRole('menuitem', { name: '重命名对话' }).click();
  const rename = side.getByRole('textbox', { name: '重命名对话' });
  await rename.fill('研发记录');
  await rename.press('Enter');
  await side.getByRole('button', { name: '已有会话', exact: true }).click();
  await expect(log).toContainText('原有历史正文');
  await show();
  await side.getByRole('button', { name: '研发记录', exact: true }).click();
  await expect(log).toContainText('新会话正文');
  await show();
  const saved = side.locator('.group').filter({ hasText: '研发记录' });
  await saved.hover();
  await saved.getByRole('button', { name: '对话“研发记录”的更多操作' }).click();
  await page.getByRole('menuitem', { name: '删除对话' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '取消' }).click();
  await expect(saved).toBeVisible();
  await saved.getByRole('button', { name: '对话“研发记录”的更多操作' }).click();
  await page.getByRole('menuitem', { name: '删除对话' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '删除对话' }).click();
  await expect(saved).toHaveCount(0);
  await expect(log).toContainText('原有历史正文');
});

