import { expect, test, type BrowserContext } from '@playwright/test';
import type { ChatMessage } from '../apps/desktop/src/lib/engine-client.js';

async function seed(context: BrowserContext, failHistory = false) {
  const histories = new Map<string, ChatMessage[]>([['history', [
    { id: 'old-user', role: 'user', content: [{ type: 'text', text: '旧问题' }] },
    { id: 'old-answer', role: 'assistant', content: [{ type: 'text', text: '旧回答' }] },
  ]]]);
  const requests: { conversationId: string; request: { messages: { role: string; content: { type: string; text?: string }[] }[] } }[] = [];
  await context.route('http://127.0.0.1:19831/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/messages')) {
      if (failHistory) { failHistory = false; return route.fulfill({ status: 503, json: { error: 'fixture read failed' } }); }
      return route.fulfill({ json: { messages: histories.get(path.split('/')[2]) ?? [] } });
    }
    return route.fulfill({ json: path === '/health' ? { status: 'ok', storage: true }
      : path === '/providers' ? { providers: ['alpha', 'beta'].map(id => ({ id, name: id, models: [id + '-model'] })) }
      : path === '/conversations' ? { conversations: [...histories.keys()].map(id => ({ id, title: id, pinned: false, archived: false, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' })) }
      : { agents: [] } });
  });
  await context.routeWebSocket('ws://127.0.0.1:19831/ws', socket => {
    socket.onMessage(raw => {
      const request = JSON.parse(String(raw)) as typeof requests[number];
      requests.push(request);
      const index = requests.length;
      const reply: ChatMessage = { id: `real-answer-${index}`, role: 'assistant', content: [{ type: 'text', text: `真实回答 ${index}` }] };
      histories.set(request.conversationId, [...(histories.get(request.conversationId) ?? []),
        { id: `real-user-${index}`, role: 'user', content: request.request.messages[0].content as ChatMessage['content'] }, reply]);
      socket.send(JSON.stringify({ type: 'chunk', chunk: { type: 'text_delta', text: `真实回答 ${index}` } }));
      socket.send(JSON.stringify({ type: 'complete', conversationId: request.conversationId, message: reply }));
    });
  });
  return requests;
}

test('已有历史两轮发送均只提交本轮user正文，完整历史保留显示', async ({ page, context }) => {
  const requests = await seed(context);
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await expect(page.getByRole('log')).toContainText('旧回答');
  for (const text of ['第一轮新问题', '第二轮新问题']) {
    await page.locator('[data-whikol-chat-input]').fill(text);
    await page.getByRole('button', { name: '发送', exact: true }).click();
    const index = text === '第一轮新问题' ? 1 : 2;
    await expect.poll(() => requests.length).toBe(index);
    await expect(page.getByRole('log')).toContainText(`真实回答 ${index}`);
    expect(requests[index - 1].request.messages).toEqual([{ role: 'user', content: [{ type: 'text', text }] }]);
  }
  await expect(page.getByRole('log')).toContainText('旧问题');
  await expect(page.getByRole('log')).toContainText('第一轮新问题');
});

test('模型对比首次请求与选择回答后的续聊都不回传历史', async ({ page, context }) => {
  const requests = await seed(context);
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await expect(page.getByRole('log')).toContainText('旧回答');
  await page.locator('[data-whikol-chat-input]').fill('对比问题');
  await page.getByRole('button', { name: '模型对比', exact: true }).click();
  await page.getByRole('button', { name: '开始对比', exact: true }).click();
  await expect(page.getByRole('button', { name: '继续此回答', exact: true })).toHaveCount(2);
  expect(requests).toHaveLength(2);
  for (const request of requests) expect(request.request.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: '对比问题' }] }]);
  await page.getByRole('button', { name: '继续此回答', exact: true }).first().click();
  await expect(page.locator('[data-whikol-chat-input]')).toBeVisible();
  await page.locator('[data-whikol-chat-input]').fill('对比后的续问');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect.poll(() => requests.length).toBe(3);
  expect(requests[2].request.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: '对比后的续问' }] }]);
});

test('空历史加载失败显示错误和明确重读入口，重试成功恢复消息', async ({ page, context }) => {
  await seed(context, true);
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const log = page.getByRole('log');
  await expect(log.getByRole('alert')).toBeVisible();
  await expect(log).not.toContainText('基于 Cordis 微内核');
  const retry = log.getByRole('button', { name: '重新读取历史', exact: true });
  await expect(retry).toBeEnabled();
  await retry.click();
  await expect(log).toContainText('旧回答');
  await expect(log.getByRole('alert')).toHaveCount(0);
});
