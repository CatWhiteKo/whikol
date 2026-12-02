import { expect, test } from '@playwright/test';

test('输入自动长高复位，系统消息区别展示，光标遵循流状态与减少动画', async ({ page, context }, testInfo) => {
  await context.route('http://127.0.0.1:19831/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path === '/health' ? { status: 'ok', storage: true }
      : path === '/providers' ? { providers: [{ id: 'local', name: 'local', models: ['local-model'] }] }
      : path === '/conversations' ? { conversations: [{ id: 'history', title: '反馈验收', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' }] }
      : path.endsWith('/messages') ? { messages: [
        { id: 'system', role: 'system', content: [{ type: 'text', text: '当前工作区仅供本地验证。' }] },
        { id: 'old', role: 'assistant', content: [{ type: 'text', text: '历史回答' }] },
      ] } : { agents: [] } });
  });
  let finish: ((failed?: boolean) => void) | undefined;
  await context.routeWebSocket('ws://127.0.0.1:19831/ws', socket => {
    socket.onMessage(() => {
      socket.send(JSON.stringify({ type: 'chunk', chunk: { type: 'text_delta', text: '正在生成的回答' } }));
      finish = failed => socket.send(JSON.stringify(failed ? { type: 'error', error: '模拟流失败' } : { type: 'complete' }));
    });
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const system = page.getByRole('note', { name: '系统消息' });
  await expect(system).toContainText('当前工作区仅供本地验证。');
  expect(await system.evaluate(node => getComputedStyle(node.parentElement!).justifyContent)).toBe('center');
  const input = page.locator('[data-whikol-chat-input]');
  const emptyHeight = await input.evaluate(node => node.clientHeight);
  // 窄屏空态提示词会折行，正文收缩必须与同一短正文比较，不能混用 placeholder 的高度。
  await input.fill('开始生成');
  const initialHeight = await input.evaluate(node => node.clientHeight);
  await input.fill('第一行\n第二行\n第三行');
  await expect.poll(() => input.evaluate(node => node.clientHeight)).toBeGreaterThan(initialHeight);
  await input.fill(Array.from({ length: 25 }, (_, n) => `第${n}行`).join('\n'));
  expect(await input.evaluate(node => node.clientHeight)).toBeLessThanOrEqual(160);
  expect(await input.evaluate(node => node.scrollHeight > node.clientHeight && getComputedStyle(node).overflowY === 'auto')).toBe(true);
  await input.fill('开始生成');
  await expect.poll(() => input.evaluate(node => node.clientHeight)).toBe(initialHeight);
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(input).toHaveValue('');
  await expect.poll(() => input.evaluate(node => node.clientHeight)).toBe(emptyHeight);
  const cursor = page.locator('[data-whikol-stream-cursor]');
  await expect(cursor).toHaveCount(1);
  await expect(page.getByRole('log')).toContainText('正在生成的回答');
  expect(await cursor.evaluate(node => getComputedStyle(node).animationName)).toBe('whikol-cursor-blink');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await cursor.evaluate(node => getComputedStyle(node).animationName)).toBe('none');
  await page.screenshot({ path: testInfo.outputPath('composer-feedback.png') });
  finish!();
  await expect(cursor).toHaveCount(0);
  await input.fill('停止这一轮');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(cursor).toHaveCount(1);
  await page.getByRole('button', { name: '停止生成', exact: true }).click();
  await expect(cursor).toHaveCount(0);
  await input.fill('失败这一轮');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(cursor).toHaveCount(1);
  finish!(true);
  await expect(cursor).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('模拟流失败');
});
