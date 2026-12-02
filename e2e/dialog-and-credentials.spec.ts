import { expect, test } from '@playwright/test';

test('整会话删除确认独立限制焦点，Escape取消归还入口且不关闭抽屉', async ({ page, context }, info) => {
  await context.route('http://127.0.0.1:19831/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path === '/health' ? { status: 'ok', storage: true }
      : path === '/conversations' ? { conversations: [{ id: 'history', title: '确认层验收', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' }] }
      : path.endsWith('/messages') ? { messages: [] } : { [path.slice(1)]: [] } });
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await page.keyboard.press('ControlOrMeta+k');
  const side = page.getByRole('complementary');
  const opener = side.getByRole('button', { name: '更多操作', exact: false });
  await opener.click();
  await page.getByRole('menuitem', { name: '删除对话', exact: true }).click();
  const dialog = page.getByRole('alertdialog');
  const cancel = dialog.getByRole('button', { name: '取消', exact: true });
  const remove = dialog.getByRole('button', { name: '删除对话', exact: true });
  await expect(cancel).toBeFocused();
  await expect(dialog).toHaveJSProperty('open', true);
  await page.keyboard.press('Shift+Tab');
  await expect(remove).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(cancel).toBeFocused();
  await page.screenshot({ path: info.outputPath('conversation-confirmation.png') });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(side).toBeVisible();
  if (info.project.name === 'narrow') {
    await expect(page.getByRole('dialog', { name: '切换侧栏', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(side).toHaveCount(0);
    await expect(page.locator('[data-whikol-sidebar-trigger]')).toBeFocused();
  }
});

test('密钥已应用但清单读取失败准确反馈，重读不要求密钥且不重发写入IPC', async ({ page, context }, info) => {
  await context.addInitScript(() => {
    const state = window as unknown as { __credentialWrites: number; isTauri: boolean; __TAURI_INTERNALS__: unknown };
    state.__credentialWrites = 0;
    state.isTauri = true;
    state.__TAURI_INTERNALS__ = { invoke: async (command: string) => {
      if (command === 'apply_provider_credentials') { state.__credentialWrites++; return ['claude']; }
      if (command === 'get_close_to_tray') return true;
      if (command === 'get_autostart') return { available: true, enabled: false };
      if (command === 'get_engine_status') return { running: true, healthy: true, startup_ui_ms: null, startup_engine_ms: null };
      return null;
    } };
  });
  let reads = 0;
  let failRefresh = false;
  let failedReads = 0;
  await context.route('http://127.0.0.1:19831/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/providers') {
      reads++;
      if (failRefresh && failedReads++ < 2) return route.fulfill({ status: 503, json: { error: 'fixture model list unavailable' } });
      return route.fulfill({ json: { providers: [{ id: failRefresh ? 'claude' : 'local', name: 'fixture', models: ['fixture-model'] }] } });
    }
    return route.fulfill({ json: path === '/health' ? { status: 'ok', storage: true }
      : path === '/diagnostics/crash' ? { mode: 'off', receiver: null }
      : path === '/preferences' ? { preferences: {} } : { [path.slice(1)]: [] } });
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await expect(page.getByText('引擎已连接')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+,');
  const settings = page.getByRole('dialog', { name: '设置', exact: true });
  await settings.getByRole('tab', { name: 'Provider', exact: true }).click();
  const password = settings.getByLabel('保险库密码', { exact: true });
  const key = settings.getByLabel('Claude API 密钥', { exact: true });
  await password.fill('fixture-password');
  await key.fill('fixture-key');
  const initialReads = reads;
  failRefresh = true;
  await settings.getByRole('button', { name: '解锁并应用', exact: true }).click();
  await expect(settings.getByRole('alert')).toContainText('密钥已应用，但模型清单刷新失败');
  await expect(password).toHaveValue('');
  await expect(key).toHaveValue('');
  const retry = settings.getByRole('button', { name: '重新读取模型清单', exact: true });
  await retry.click();
  await expect.poll(() => reads).toBe(initialReads + 2);
  await expect(settings.getByRole('alert')).toContainText('密钥已应用，但模型清单刷新失败');
  await page.screenshot({ path: info.outputPath('credential-refresh-failed.png') });
  await retry.click();
  await expect(settings.getByText('已应用密钥设置。', { exact: true })).toBeVisible();
  await expect(retry).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __credentialWrites: number }).__credentialWrites)).toBe(1);
  expect(reads).toBe(initialReads + 3);
  await expect(password).toHaveValue('');
});
