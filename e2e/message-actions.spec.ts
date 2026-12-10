import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { ChatMessage } from '../apps/desktop/src/lib/engine-client.js';

const image = { type: 'image' as const, source: { type: 'base64' as const, mediaType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT1sAAAAASUVORK5CYII=' } };
async function seed(context: BrowserContext) {
  let messages: ChatMessage[] = [
    { id: 'question', role: 'user', content: [{ type: 'text', text: '原始问题' }, image] },
    { id: 'answer', role: 'assistant', content: [{ type: 'text', text: '原始回答' }], metadata: { providerId: 'alpha', modelId: 'alpha-model' } },
    { id: 'tool', role: 'tool', content: [{ type: 'tool_result', toolUseId: 'call', content: '工具结果' }] },
  ];
  const fixture = { requests: [] as Record<string, unknown>[], deletes: 0, failDelete: true, holdDelete: false,
    releaseDelete: () => {}, complete: () => {}, failEdit: () => {} };
  let branch = false;
  const conversation = (id: string, title: string) => ({ id, title, pinned: false, archived: false, createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z' });
  const branchMessages = (): ChatMessage[] => [
    { id: 'edited', role: 'user', content: [{ type: 'text', text: '修改后的问题' }, image] },
    { id: 'branched-answer', role: 'assistant', content: [{ type: 'text', text: '分支回答' }] },
  ];
  await context.route('http://127.0.0.1:19831/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === 'DELETE') {
      fixture.deletes++;
      if (fixture.holdDelete) await new Promise<void>(resolve => { fixture.releaseDelete = resolve; });
      if (fixture.failDelete) return route.fulfill({ status: 409, json: { error: '工具配对依赖冲突' } });
      messages = messages.filter(message => message.id !== path.split('/').at(-1));
      return route.fulfill({ json: { deleted: true, messages } });
    }
    const json = path === '/health' ? { status: 'ok', providers: 1, storage: true }
      : path === '/providers' ? { providers: [{ id: 'alpha', name: 'alpha', models: ['alpha-model'] }] }
      : path === '/conversations' ? { conversations: [conversation('history', '原对话'), conversation('other', '其他对话'), ...(branch ? [conversation('branch', '编辑分支')] : [])] }
      : path === '/conversations/history/messages' ? { messages }
      : path === '/conversations/branch/messages' ? { messages: branchMessages() }
      : path === '/conversations/other/messages' ? { messages: [{ id: 'other-message', role: 'user', content: [{ type: 'text', text: '另一会话内容' }] }] }
      : { agents: [] };
    return route.fulfill({ json });
  });
  await context.routeWebSocket('ws://127.0.0.1:19831/ws', socket => {
    socket.onMessage(raw => {
      fixture.requests.push(JSON.parse(String(raw)) as Record<string, unknown>);
      fixture.complete = () => { branch = true; socket.send(JSON.stringify({ type: 'complete', conversationId: 'branch', message: branchMessages()[1] })); };
      fixture.failEdit = () => socket.send(JSON.stringify({ type: 'error', error: '模型暂时不可用，请重试' }));
    });
  });
  return fixture;
}

async function switchConversation(page: Page, id: string) {
  await page.evaluate(async id => {
    // 模拟外部会话切换；原生确认层期间侧栏不可点击，仍须防御迟到回执。
    const path = '/src/stores/chat-store.ts';
    const { useChatStore } = await import(path);
    await useChatStore.getState().selectConversation(id);
  }, id);
}

test('历史编辑仅开放用户正文，取消与输入法不提交，切换会话关闭编辑器', async ({ context, page }) => {
  const fixture = await seed(context);
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const log = page.getByRole('log');
  await expect(log.getByRole('button', { name: '编辑消息', exact: true })).toHaveCount(1);
  await expect(log.getByRole('button', { name: '删除消息', exact: true })).toHaveCount(3);
  await expect(log.getByRole('button', { name: '复制消息', exact: true }).last()).toBeDisabled();
  const edit = log.getByRole('button', { name: '编辑消息', exact: true });
  await edit.click();
  const editor = page.getByRole('textbox', { name: '修改消息正文' });
  await expect(editor).toBeFocused();
  await editor.fill('尚未保存');
  await editor.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await editor.dispatchEvent('keydown', { key: 'Escape', isComposing: true });
  await expect(editor).toBeVisible();
  expect(fixture.requests).toHaveLength(0);
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(edit).toBeFocused();
  await edit.click();
  await switchConversation(page, 'other');
  await expect(editor).toHaveCount(0);
  await expect(log).toContainText('另一会话内容');
});

test('编辑保留图片并提交新分支，原记录不变，迟到分支不抢回当前会话', async ({ context, page }, testInfo) => {
  const fixture = await seed(context);
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await page.getByRole('combobox', { name: '选择模型或自动路由策略' }).selectOption('auto:cost_first');
  await page.getByRole('button', { name: '编辑消息', exact: true }).click();
  await page.getByRole('textbox', { name: '修改消息正文' }).fill('修改后的问题');
  await page.screenshot({ path: testInfo.outputPath('message-editor.png') });
  await page.getByRole('button', { name: '保存并创建分支' }).click();
  await expect.poll(() => fixture.requests.length).toBe(1);
  expect(fixture.requests[0]).toMatchObject({ providerId: 'auto', strategy: 'cost_first', conversationId: 'history', request: { messages: [] }, editFrom: { messageId: 'question', content: [{ type: 'text', text: '修改后的问题' }, image] } });
  await expect(page.getByRole('textbox', { name: '修改消息正文' })).toBeDisabled();
  await expect(page.getByRole('log')).toContainText('原始问题');
  fixture.complete();
  await expect(page.getByRole('log')).toContainText('分支回答');
  await switchConversation(page, 'history');
  await expect(page.getByRole('log')).toContainText('原始问题');
  await expect(page.getByRole('log')).not.toContainText('修改后的问题');
  await page.getByRole('button', { name: '编辑消息', exact: true }).click();
  await page.getByRole('textbox', { name: '修改消息正文' }).fill('另一次修改');
  await page.getByRole('button', { name: '保存并创建分支' }).click();
  await expect.poll(() => fixture.requests.length).toBe(2);
  await switchConversation(page, 'other');
  fixture.complete();
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  await expect(page.getByRole('log')).toContainText('另一会话内容');
  await expect(page.getByRole('log')).not.toContainText('分支回答');
});

test('编辑请求失败保留草稿和图片，恢复编辑后可重试同一分支', async ({ context, page }) => {
  const fixture = await seed(context);
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await page.getByRole('button', { name: '编辑消息', exact: true }).click();
  const editor = page.getByRole('textbox', { name: '修改消息正文' });
  await editor.fill('失败后保留的草稿');
  const save = page.getByRole('button', { name: '保存并创建分支' });
  await save.click();
  await expect.poll(() => fixture.requests.length).toBe(1);
  await expect(editor).toBeDisabled();
  await expect(save).toBeDisabled();
  fixture.failEdit();
  await expect(page.getByRole('log')).toContainText('模型暂时不可用，请重试');
  await expect(page.getByRole('button', { name: '重新读取历史', exact: true })).toBeEnabled();
  await expect(editor).toBeEnabled();
  await expect(editor).toHaveValue('失败后保留的草稿');
  await expect(page.getByRole('button', { name: '放大图片：消息图片', exact: true })).toBeVisible();
  await save.click();
  await expect.poll(() => fixture.requests.length).toBe(2);
  expect(fixture.requests[1]).toMatchObject({ editFrom: { messageId: 'question', content: [{ type: 'text', text: '失败后保留的草稿' }, image] } });
  await expect(editor).toBeDisabled();
  fixture.complete();
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole('log')).toContainText('分支回答');
});

test('删除需确认，失败保留消息并可重试，保存中防重复，成功关闭', async ({ context, page }, testInfo) => {
  const fixture = await seed(context);
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const remove = page.getByRole('log').getByRole('button', { name: '删除消息', exact: true }).nth(1);
  await remove.click();
  const dialog = page.getByRole('dialog', { name: '确认删除这条消息？' });
  const cancel = dialog.getByRole('button', { name: '取消', exact: true });
  await expect(cancel).toBeFocused();
  await cancel.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: '删除消息', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(remove).toBeFocused();
  expect(fixture.deletes).toBe(0);
  await remove.click();
  await dialog.getByRole('button', { name: '删除消息', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('工具配对依赖冲突');
  await expect(page.getByRole('log')).toContainText('原始回答');
  await page.screenshot({ path: testInfo.outputPath('message-delete-conflict.png') });
  fixture.failDelete = false;
  fixture.holdDelete = true;
  await dialog.getByRole('button', { name: '删除消息', exact: true }).click();
  await expect(cancel).toBeDisabled();
  await expect(dialog.getByRole('button', { name: '正在删除…' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect.poll(() => fixture.deletes).toBe(2);
  fixture.releaseDelete();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('log')).not.toContainText('原始回答');
  await expect(page.locator('[data-whikol-chat-input]')).toBeFocused();
});

test('删除等待期间切换会话关闭确认层，旧回执不覆盖新历史', async ({ context, page }) => {
  const fixture = await seed(context);
  fixture.failDelete = false;
  fixture.holdDelete = true;
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await page.getByRole('log').getByRole('button', { name: '删除消息', exact: true }).nth(1).click();
  const dialog = page.getByRole('dialog', { name: '确认删除这条消息？' });
  await dialog.getByRole('button', { name: '删除消息', exact: true }).click();
  await expect.poll(() => fixture.deletes).toBe(1);
  await switchConversation(page, 'other');
  await expect(dialog).toHaveCount(0);
  fixture.releaseDelete();
  await expect(page.getByRole('button', { name: '编辑消息', exact: true })).toBeEnabled();
  await expect(page.getByRole('log')).toContainText('另一会话内容');
  await expect(page.getByRole('log')).not.toContainText('原始问题');
});
