import { expect, test } from '@playwright/test';

test('引擎连接失败时仍可单独下载桌面日志', async ({ context, page }) => {
  await context.addInitScript(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: { invoke: async (command: string) => {
        if (command === 'export_host_logs') return '{"event":"engine-exited","code":23}\n';
        if (command === 'get_close_to_tray') return true;
        if (command === 'get_engine_status') return { running: false, healthy: false, port: 19831 };
        return null;
      } },
    });
  });
  await context.route('http://127.0.0.1:19831/**', route => route.fulfill({ status: 503, json: { error: 'offline' } }));
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const settings = page.getByRole('button', { name: '设置', exact: true });
  if (!await settings.isVisible()) await page.getByRole('button', { name: '切换侧栏' }).click();
  await settings.click();
  const dialog = page.getByRole('dialog', { name: '设置', exact: true });
  await dialog.getByRole('button', { name: '导出引擎日志' }).click();
  await expect(dialog.getByRole('alert').filter({ hasText: '无法导出日志' })).toBeVisible();
  // 原生导出不应被引擎 HTTP 失败阻断，下载内容来自独立 IPC 回执。
  const downloaded = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '导出桌面日志' }).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toMatch(/^whikol-host-.*\.jsonl$/);
  const stream = await download.createReadStream();
  let contents = '';
  for await (const part of stream) contents += String(part);
  expect(JSON.parse(contents)).toEqual({ event: 'engine-exited', code: 23 });
  await expect(dialog.getByRole('alert').filter({ hasText: '无法导出日志' })).toHaveCount(0);
});
