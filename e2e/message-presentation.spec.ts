import { expect, test, type BrowserContext } from '@playwright/test';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT1sAAAAASUVORK5CYII=';

async function seed(context: BrowserContext) {
  await context.addInitScript(() => {
    const fixture = { copied: [] as string[], fail: false, scrolls: [] as string[] };
    Object.assign(window, { __messageFixture: fixture });
    // 浏览器测试只记录复制请求，不读写操作系统剪贴板。
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => {
      if (fixture.fail) throw new Error('mock denied');
      fixture.copied.push(text);
    } } });
    Element.prototype.scrollIntoView = function (options) {
      fixture.scrolls.push(typeof options === 'object' ? options.behavior ?? 'auto' : 'auto');
    };
  });
  await context.route('https://images.test/preview.png', route => route.fulfill({
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360" fill="#e4e7ec"/><path d="M0 240L180 100L340 240L470 150L640 280V360H0Z" fill="#687888"/><circle cx="500" cy="85" r="32" fill="#aab8c5"/></svg>',
    contentType: 'image/svg+xml',
  }));
  await context.route('http://127.0.0.1:19831/**', route => {
    const path = new URL(route.request().url()).pathname;
    const json = path === '/health' ? { status: 'ok', providers: 1, storage: true }
      : path === '/providers' ? { providers: [{ id: 'alpha', name: 'alpha', models: ['alpha-model'] }] }
      : path === '/conversations' ? { conversations: [{ id: 'history', title: '消息展示验收', pinned: false, archived: false, createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z' }] }
      : path === '/conversations/history/messages' ? { messages: [
        { id: 'question', role: 'user', content: [{ type: 'text', text: '原始问题' }] },
        { id: 'answer', role: 'assistant', createdAt: '2026-12-01T08:05:00Z', metadata: { providerId: 'alpha', modelId: 'alpha-model', tokens: { inputTokens: 12, outputTokens: 34 } }, content: [
          { type: 'text', text: '真实回答\n\n![示意图](https://images.test/preview.png)' },
          { type: 'image', source: { type: 'base64', mediaType: 'image/png', data: png } },
        ] },
      ] } : { agents: [] };
    return route.fulfill({ json });
  });
}

test('整条复制仅含正文与图片说明，真实元数据可见，失败允许重试', async ({ page, context }) => {
  await seed(context);
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const log = page.getByRole('log');
  await expect(log).toContainText('真实回答');
  await expect(log.locator('time')).toHaveAttribute('datetime', '2026-12-01T08:05:00Z');
  await expect(log.getByText('46 token', { exact: true })).toHaveAttribute('title', '输入 12 / 输出 34 token');
  expect(await log.locator('time').count()).toBe(1);
  const copy = log.getByRole('button', { name: '复制消息', exact: true }).last();
  await copy.click();
  await expect(log.getByRole('status')).toHaveText('消息已复制');
  const copied = await page.evaluate(() => (window as unknown as { __messageFixture: { copied: string[] } }).__messageFixture.copied);
  expect(copied).toEqual(['真实回答\n\n![示意图](https://images.test/preview.png)\n[消息图片]']);
  expect(copied[0]).not.toContain(png);
  await page.evaluate(() => { (window as unknown as { __messageFixture: { fail: boolean } }).__messageFixture.fail = true; });
  await copy.click();
  await expect(log.getByRole('alert')).toHaveText('复制失败，请重试。');
  await page.evaluate(() => { (window as unknown as { __messageFixture: { fail: boolean } }).__messageFixture.fail = false; });
  await copy.click();
  await expect(log.getByRole('status')).toHaveText('消息已复制');
});

test('消息、Markdown和草稿图片可键盘放大，Escape只关闭图片且归还焦点', async ({ page, context }, testInfo) => {
  await seed(context);
  await context.routeWebSocket('ws://127.0.0.1:19831/ws', socket => { socket.onMessage(() => {}); });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await expect(page.getByRole('log')).toContainText('真实回答');
  for (const name of ['放大图片：示意图', '放大图片：消息图片']) {
    const trigger = page.getByRole('button', { name, exact: true });
    await trigger.focus();
    await trigger.press('Enter');
    const viewer = page.getByRole('dialog', { name: '图片查看' });
    await expect(viewer).toBeVisible();
    await expect(viewer.getByRole('button', { name: '关闭' })).toBeFocused();
    if (name === '放大图片：示意图') {
      await page.screenshot({ path: testInfo.outputPath('image-viewer.png') });
      await testInfo.attach('image-viewer', { path: testInfo.outputPath('image-viewer.png'), contentType: 'image/png' });
    }
    await page.keyboard.press('Tab');
    await expect(viewer.getByRole('button', { name: '关闭' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  await page.locator('input[type=file]').setInputFiles({ name: 'draft.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.getByLabel('预览 draft.png', { exact: false }).click();
  const draft = page.getByRole('button', { name: '放大图片：draft.png' });
  await draft.click();
  await expect(page.getByRole('dialog', { name: '图片查看' })).toBeVisible();
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(draft).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('message-footer.png') });
  await testInfo.attach('message-footer', { path: testInfo.outputPath('message-footer.png'), contentType: 'image/png' });
  await page.keyboard.press('ControlOrMeta+Shift+r');
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '放大图片：示意图', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '图片查看' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible();
});

test('减少动画偏好使消息滚动与实际过渡立即完成', async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seed(context);
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await expect(page.getByRole('log')).toContainText('真实回答');
  const scrolls = await page.evaluate(() => (window as unknown as { __messageFixture: { scrolls: string[] } }).__messageFixture.scrolls);
  expect(scrolls.length).toBeGreaterThan(0);
  expect(scrolls.every(value => value === 'auto')).toBe(true);
  const duration = await page.getByRole('button', { name: '发送', exact: true }).evaluate(element => getComputedStyle(element).transitionDuration);
  expect(parseFloat(duration)).toBeLessThan(0.001);
});
