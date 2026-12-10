import { expect, test } from '@playwright/test';

test('代码复制拒绝可重试，不误报成功，卸载清理计时器并忽略迟到回执', async ({ context, page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.addInitScript(() => {
    const timers = new Set<number>();
    const fixture = { fail: true, hold: false, copied: [] as string[], timers, release: () => {} };
    Object.assign(window, { __codeCopy: fixture });
    // 所有剪贴板行为均留在内存，不访问用户操作系统剪贴板。
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => {
      if (fixture.fail) throw new Error('mock clipboard denied');
      if (fixture.hold) await new Promise<void>(resolve => { fixture.release = resolve; });
      fixture.copied.push(text);
    } } });
    const schedule = window.setTimeout.bind(window), cancel = window.clearTimeout.bind(window);
    window.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]) => {
      // 延长本用例中的复制反馈计时器，确保卸载清理断言不依赖机器点击速度。
      const id = schedule(handler, delay === 1500 ? 60_000 : delay, ...args);
      if (delay === 1500) timers.add(id);
      return id;
    }) as typeof window.setTimeout;
    window.clearTimeout = ((id?: number) => { if (id !== undefined) timers.delete(id); cancel(id); }) as typeof window.clearTimeout;
  });
  await context.route('http://127.0.0.1:19831/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path === '/health' ? { status: 'ok', storage: true }
      : path === '/conversations' ? { conversations: [{ id: 'code', title: '代码复制', createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z', archived: false, pinned: false }] }
      : path === '/conversations/code/messages' ? { messages: [{ id: 'answer', role: 'assistant', content: [{ type: 'text', text: '```js\n1 + 2\n```' }] }] }
      : path === '/providers' ? { providers: [{ id: 'alpha', name: 'alpha', models: ['alpha-model'] }] } : { agents: [] } });
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const copy = page.getByRole('button', { name: '复制', exact: true });
  const leaveChat = async () => {
    const workflow = page.getByRole('button', { name: '工作流', exact: true });
    if (!await workflow.isVisible()) await page.keyboard.press('ControlOrMeta+k');
    await workflow.click();
  };
  await copy.click();
  await expect(page.getByRole('alert')).toHaveText('复制失败，请重试。');
  await expect(copy).toHaveText('复制');
  expect(errors).toEqual([]);
  await page.evaluate(() => { (window as unknown as { __codeCopy: { fail: boolean } }).__codeCopy.fail = false; });
  await copy.click();
  await expect(copy).toHaveText('已复制');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __codeCopy: { copied: string[]; timers: Set<number> } }).__codeCopy.copied)).toEqual(['1 + 2']);
  expect(await page.evaluate(() => (window as unknown as { __codeCopy: { timers: Set<number> } }).__codeCopy.timers.size)).toBe(1);
  await leaveChat();
  await expect(copy).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __codeCopy: { timers: Set<number> } }).__codeCopy.timers.size)).toBe(0);
  // 页面路由已持久在地址栏，先回聊天再重建页面，不能依赖刷新工作流来重置旧store.page。
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await expect(copy).toBeVisible();
  await page.evaluate(() => { Object.assign((window as unknown as { __codeCopy: object }).__codeCopy, { fail: false, hold: true }); });
  await copy.click();
  await expect(copy).toBeDisabled();
  await leaveChat();
  await expect(copy).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { __codeCopy: { release: () => void } }).__codeCopy.release());
  expect(await page.evaluate(() => (window as unknown as { __codeCopy: { timers: Set<number> } }).__codeCopy.timers.size)).toBe(0);
  expect(errors).toEqual([]);
});
