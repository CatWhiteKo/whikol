import { expect, test } from '@playwright/test';

test('桌面工具权限保存成功可重开，失败时恢复原值', async ({ page, context }, info) => {
  let allowed = false;
  const native = info.project.name === 'wide';
  if (native) await context.addInitScript(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: { invoke: async (command: string) => command === 'tool_permission_token' ? 'test-only' : null },
    });
  });
  await context.route('http://127.0.0.1:19831/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/permissions/tools/read_file') {
      expect(request.headers().authorization).toBe('Bearer test-only');
      if (!request.postDataJSON().allowed) return route.fulfill({ status: 500, json: {} });
      allowed = true;
      return route.fulfill({ json: { name: 'read_file', allowed } });
    }
    if (path === '/permissions/tools') return route.fulfill({ json: { tools: [{ name: 'read_file', allowed }] } });
    const collection = path.substring(1);
    return route.fulfill({ json: { [collection]: [] } });
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const nav = page.getByRole('button', { name: '插件管理' });
  if (!await nav.isVisible()) await page.getByRole('button', { name: '切换侧栏' }).click();
  await nav.click();
  const permission = page.getByRole('checkbox', { name: /read_file/ });
  if (!native) {
    await expect(permission).toBeDisabled();
    await expect(page.getByText('请在桌面应用中修改权限。')).toBeVisible();
    return;
  }
  await permission.check();
  await expect(page.getByText('已允许', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '返回聊天' }).click();
  await nav.click();
  await expect(permission).toBeChecked();
  await permission.uncheck();
  await expect(page.getByRole('alert')).toHaveText('权限未保存，已恢复原设置。');
  await expect(permission).toBeChecked();
});
