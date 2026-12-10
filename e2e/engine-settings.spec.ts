import { expect, test } from '@playwright/test';

test('桌面设置重启引擎，恢复后刷新聊天数据', async ({ context, page }) => {
  await context.addInitScript(() => {
    let state = 'stopped';
    let probes = 0;
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: { invoke: async (command: string) => {
        if (command === 'restart_engine') {
          state = 'starting';
          return;
        }
        if (command === 'get_engine_status') {
          if (state === 'starting' && ++probes >= 3) state = 'ready';
          return { running: state !== 'stopped', healthy: state === 'ready', startup_engine_ms: null, startup_ui_ms: 2510 };
        }
        return null;
      } },
    });
  });
  let providerRequests = 0;
  await context.route('http://127.0.0.1:19831/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/providers') providerRequests++;
    return route.fulfill({ json: { [path.slice(1)]: [] } });
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await expect.poll(() => providerRequests).toBeGreaterThan(0);
  const settings = page.getByRole('button', { name: '设置', exact: true });
  if (!await settings.isVisible()) await page.getByRole('button', { name: '切换侧栏' }).click();
  await settings.click();
  const panel = page.getByRole('region', { name: '本地引擎' });
  const restart = panel.getByRole('button', { name: '重启引擎' });
  await expect(panel.getByRole('status')).toHaveText('已停止');
  await expect(panel.getByText('未测得', { exact: true })).toBeVisible();
  await expect(panel.getByText('2510 毫秒', { exact: true })).toBeVisible();
  const before = providerRequests;
  await restart.click();
  await expect(restart).toBeDisabled();
  await expect(panel.getByRole('status')).toHaveText('已就绪');
  await expect(restart).toBeEnabled();
  await expect(panel.getByText('2510 毫秒', { exact: true })).toBeVisible();
  expect(providerRequests).toBeGreaterThan(before);
});
