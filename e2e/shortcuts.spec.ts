import { expect, test, type BrowserContext } from '@playwright/test';
import type { ChatMessage, Conversation } from '../apps/desktop/src/lib/engine-client.js';

async function seed(context: BrowserContext) {
  const conversation: Conversation = {
    id: 'history', title: '快捷键历史', pinned: false, archived: false,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
  const messages: ChatMessage[] = [
    { id: 'question', role: 'user', content: [{ type: 'text', text: '原始问题' }] },
    { id: 'answer', role: 'assistant', content: [{ type: 'text', text: '已保存的回答' }], metadata: { providerId: 'alpha', modelId: 'alpha-model' } },
  ];
  await context.route('http://127.0.0.1:19831/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/health') return route.fulfill({ json: { status: 'ok', providers: 1, storage: true } });
    if (path === '/providers') return route.fulfill({ json: { providers: [{ id: 'alpha', name: 'alpha', models: ['alpha-model'] }] } });
    if (path === '/conversations') return route.fulfill({ json: { conversations: [conversation] } });
    if (path === '/conversations/history/messages') return route.fulfill({ json: { messages } });
    if (path === '/agents') return route.fulfill({ json: { agents: [] } });
    return route.fulfill({ status: 404 });
  });
}

test('搜索和设置快捷键管理焦点，输入法与其他编辑器保留按键', async ({ page, context }) => {
  await seed(context);
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await expect(page.getByRole('log')).toContainText('已保存的回答');
  const composer = page.locator('[data-whikol-chat-input]');
  const search = page.locator('[data-whikol-search]');
  await page.keyboard.press('ControlOrMeta+k');
  await expect(search).toBeFocused();
  await page.keyboard.press('ControlOrMeta+,');
  const settings = page.getByRole('dialog', { name: '设置', exact: true });
  await expect(settings).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  // 窄屏打开设置会收起抽屉并卸载搜索框；直接确认焦点留在设置，不依赖背景控件仍挂载。
  expect(await settings.evaluate(node => node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(composer).toBeFocused();
  await composer.dispatchEvent('keydown', { key: 'k', ctrlKey: true, isComposing: true });
  await expect(composer).toBeFocused();
  await composer.evaluate(element => {
    const consume = (event: Event) => event.preventDefault();
    element.addEventListener('keydown', consume, { once: true });
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
  });
  await expect(composer).toBeFocused();
  if (await search.count() === 0) await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.press('ControlOrMeta+b');
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+k');
  await expect(search).toBeFocused();
  const row = page.getByRole('complementary').locator('.group').filter({ hasText: '快捷键历史' });
  await row.hover();
  await row.getByRole('button', { name: '更多操作', exact: false }).click();
  await page.getByRole('menuitem', { name: '重命名对话' }).click();
  const rename = page.getByRole('textbox', { name: '重命名对话' });
  await expect(rename).toBeFocused();
  await rename.press('ControlOrMeta+k');
  await expect(rename).toBeFocused();
});

test('重新生成复用已保存回复，设置弹层优先于 Escape 停止且禁用时不触发', async ({ page, context }) => {
  await seed(context);
  const requests: Array<{ providerId: string; regenerateFrom: string; request: { model: string } }> = [];
  let closed = false;
  await context.routeWebSocket('ws://127.0.0.1:19831/ws', socket => {
    socket.onMessage(raw => requests.push(JSON.parse(String(raw))));
    socket.onClose(() => { closed = true; });
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await expect(page.getByRole('log')).toContainText('已保存的回答');
  await page.keyboard.press('Escape');
  const composer = page.locator('[data-whikol-chat-input]');
  await expect(composer).toBeFocused();
  const regenerate = page.locator('[data-whikol-regenerate="answer"]');
  await regenerate.evaluate(element => { (element as HTMLSelectElement).disabled = true; });
  await page.keyboard.press('ControlOrMeta+Shift+r');
  await expect(page.getByRole('button', { name: '停止生成' })).toHaveCount(0);
  expect(requests).toHaveLength(0);
  await regenerate.evaluate(element => { (element as HTMLSelectElement).disabled = false; });
  await page.keyboard.press('ControlOrMeta+Shift+r');
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0]).toMatchObject({ providerId: 'alpha', regenerateFrom: 'answer', request: { model: 'alpha-model' } });
  await expect(page.getByRole('button', { name: '停止生成' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Shift+r');
  expect(requests).toHaveLength(1);
  await page.keyboard.press('ControlOrMeta+,');
  await expect(page.getByRole('dialog', { name: '设置', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '设置', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '停止生成' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: '停止生成' })).toHaveCount(0);
  await expect.poll(() => closed).toBe(true);
  await page.keyboard.press('Escape');
  await expect(composer).toBeFocused();
});
