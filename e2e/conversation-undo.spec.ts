import { expect, test } from '@playwright/test';
import type { Conversation } from '../apps/desktop/src/lib/engine-client.js';

test('删除确认后支持单步撤销，文本编辑、弹层和输入法不被 Mod+Z 抢占', async ({ page, context }) => {
  const original: Conversation = { id: 'undo-source', title: '可撤销对话', pinned: false, archived: false,
    createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  let conversations = [original];
  let undoRequests = 0;
  await context.route('http://127.0.0.1:19831/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/health') return route.fulfill({ json: { status: 'ok', providers: 1, storage: true } });
    if (path === '/providers') return route.fulfill({ json: { providers: [] } });
    if (path === '/agents') return route.fulfill({ json: { agents: [] } });
    if (path === '/conversations') return route.fulfill({ json: { conversations } });
    if (path === '/conversations/undo-source' && request.method() === 'DELETE') {
      conversations = [];
      return route.fulfill({ json: { deleted: true, undoToken: '00000000-0000-4000-8000-000000000001' } });
    }
    if (path === '/conversations/undo') {
      undoRequests++;
      conversations = [original];
      return route.fulfill({ json: { conversation: original } });
    }
    if (path.endsWith('/messages')) return route.fulfill({ json: { messages: [{ id: 'old', role: 'user', content: [{ type: 'text', text: '历史正文' }] }] } });
    return route.fulfill({ status: 404 });
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await expect(page.getByRole('log')).toContainText('历史正文');
  await page.keyboard.press('ControlOrMeta+k');
  const row = page.getByRole('complementary').locator('.group').filter({ hasText: original.title });
  await row.hover();
  await row.getByRole('button', { name: '对话“可撤销对话”的更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '删除对话', exact: true }).click();
  const confirmation = page.getByRole('alertdialog');
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: '删除对话', exact: true }).click();
  await expect(page.getByRole('button', { name: '撤销最近删除（Ctrl/⌘+Z）', exact: true })).toBeVisible();
  const search = page.locator('[data-whikol-search]');
  const unconsumed = await search.evaluate(element => {
    const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    return !event.defaultPrevented;
  });
  expect(unconsumed).toBe(true);
  await page.keyboard.press('ControlOrMeta+b');
  const composer = page.locator('[data-whikol-chat-input]');
  await composer.fill('');
  await composer.pressSequentially('draft');
  await composer.press('ControlOrMeta+z');
  // 浏览器按实际编辑分组撤销；确认其原生撤销生效，而非假设整串文本属于同一步。
  await expect(composer).not.toHaveValue('draft');
  expect(undoRequests).toBe(0);

  const editableUnconsumed = await page.evaluate(() => {
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'plaintext-only');
    document.body.append(editor);
    const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true });
    editor.dispatchEvent(event);
    editor.remove();
    return !event.defaultPrevented;
  });
  expect(editableUnconsumed).toBe(true);

  await page.keyboard.press('ControlOrMeta+,');
  await expect(page.getByRole('dialog', { name: '设置', exact: true })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  expect(undoRequests).toBe(0);
  await page.keyboard.press('Escape');
  const imeUnconsumed = await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, isComposing: true, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return !event.defaultPrevented;
  });
  expect(imeUnconsumed).toBe(true);
  expect(undoRequests).toBe(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => undoRequests).toBe(1);
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByRole('button', { name: original.title, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '撤销最近删除（Ctrl/⌘+Z）', exact: true })).toHaveCount(0);
});
