import { expect, test } from '@playwright/test';
import type { ChatMessage, Conversation } from '../apps/desktop/src/lib/engine-client.js';

test('新建会话、切换模型、流式代码与刷新恢复', async ({ page, context }) => {
  let conversation: Conversation | undefined;
  const messages: ChatMessage[] = [];
  const requests: string[] = [];
  const providers = ['alpha', 'beta'].map((id) => ({ id, name: id, models: [id + '-model'] }));
  // 真实浏览器使用内存中的引擎协议夹具。刷新可读回同一份历史，测试不会连接用户的本地引擎。
  await context.route('http://127.0.0.1:19831/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/health') return route.fulfill({ json: { status: 'ok', storage: true, providers: 2 } });
    if (path === '/providers') return route.fulfill({ json: { providers } });
    if (path === '/agents') return route.fulfill({ json: { agents: [] } });
    if (path === '/conversations' && route.request().method() === 'POST') {
      const date = new Date().toISOString();
      conversation = { id: 'example', title: '新对话', createdAt: date, updatedAt: date, pinned: false, archived: false };
      return route.fulfill({ json: { conversation } });
    }
    if (path === '/conversations') return route.fulfill({ json: { conversations: conversation ? [conversation] : [] } });
    if (path === '/conversations/example/messages') return route.fulfill({ json: { messages } });
    return route.fulfill({ status: 404 });
  });
  let finishStream: (() => void) | undefined;
  await context.routeWebSocket('ws://127.0.0.1:19831/ws', (socket) => {
    socket.onMessage((raw) => {
      const { providerId, conversationId, request } = JSON.parse(String(raw));
      requests.push(providerId + '/' + request.model);
      const first = requests.length === 1;
      const prefix = first ? '```js\nconst answer = 42;' : '第二轮答复';
      const suffix = first ? '\n```\n第一轮完成' : '已完成';
      const send = (message: object) => socket.send(JSON.stringify(message));
      send({ type: 'chunk', chunk: { type: 'text_delta', text: prefix } });
      // 测试观察到中间结果后才允许完成，避免只检查了最终一次渲染。
      finishStream = () => {
        const user = request.messages.at(-1);
        const assistant: ChatMessage = {
          id: 'answer-' + requests.length, role: 'assistant', content: [{ type: 'text', text: prefix + suffix }],
          metadata: { modelId: request.model, providerId },
        };
        messages.push({ ...user, id: 'user-' + requests.length }, assistant);
        send({ type: 'chunk', chunk: { type: 'text_delta', text: suffix } });
        send({ type: 'complete', conversationId, message: assistant });
      };
    });
  });

  await page.goto(process.env.WHIKOL_E2E_URL!);
  await expect(page.getByText('引擎已连接')).toBeVisible();
  const sidebar = page.getByRole('complementary');
  if (!await sidebar.isVisible()) await page.getByRole('button', { name: '切换侧栏' }).click();
  await sidebar.getByRole('button', { name: '新对话', exact: true }).click();
  await expect.poll(() => conversation?.id).toBe('example');
  const selector = page.getByRole('combobox', { name: '选择模型或自动路由策略' });
  const composer = page.locator('textarea');
  const send = page.getByRole('button', { name: '发送', exact: true });
  const log = page.getByRole('log');
  await selector.selectOption('alpha:alpha-model');
  await composer.fill('写一行代码');
  await send.click();
  await expect(log.locator('pre code')).toHaveText('const answer = 42;');
  await expect(page.getByRole('button', { name: '停止生成' })).toBeVisible();
  finishStream!();
  await expect(log.getByText('第一轮完成')).toBeVisible();
  await selector.selectOption('beta:beta-model');
  await composer.fill('继续说明');
  await composer.press('Enter');
  await expect(log.getByText('第二轮答复', { exact: true })).toBeVisible();
  finishStream!();
  await expect(log.getByText('第二轮答复已完成')).toBeVisible();
  expect(requests).toEqual(['alpha/alpha-model', 'beta/beta-model']);
  await page.reload();
  await expect(log.locator('pre code')).toHaveText('const answer = 42;');
  for (const text of ['写一行代码', 'alpha-model', '第一轮完成', '继续说明', 'beta-model', '第二轮答复已完成']) {
    await expect(log.getByText(text, { exact: true })).toBeVisible();
  }
  const width = page.viewportSize()!.width;
  for (const control of [selector, composer, send]) {
    const box = await control.boundingBox();
    expect(box).toBeTruthy();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});
