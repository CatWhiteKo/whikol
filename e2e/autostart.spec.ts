import { expect, test, type BrowserContext, type Page } from '@playwright/test';

interface Fixture {
  commands: { command: string; enabled?: boolean }[];
  failReads: boolean;
  releaseReads: () => void;
  releaseWrite?: () => void;
}

declare global {
  interface Window { __autostartFixture: Fixture }
}

async function setup(context: BrowserContext, mode: 'normal' | 'failure' | 'demo' | 'late') {
  await context.addInitScript(({ mode }) => {
    let enabled = false;
    let readsReleased = mode !== 'normal';
    const reads: (() => void)[] = [];
    let writes = 0;
    const fixture: Fixture = {
      commands: [], failReads: mode === 'failure',
      releaseReads: () => { readsReleased = true; for (const release of reads) release(); },
    };
    window.__autostartFixture = fixture;
    // 只模拟 IPC 回执，不调用真实注册表或登录启动服务。
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: { invoke: async (command: string, args?: { enabled: boolean }) => {
        if (command === 'get_autostart') {
          fixture.commands.push({ command });
          if (!readsReleased) await new Promise<void>(resolve => reads.push(resolve));
          if (fixture.failReads) throw new Error('fixture read failed');
          return mode === 'demo' ? { available: false, enabled: null } : { available: true, enabled };
        }
        if (command === 'set_autostart') {
          fixture.commands.push({ command, enabled: args!.enabled });
          writes++;
          if (mode === 'failure') {
            enabled = args!.enabled;
            throw new Error('fixture write response failed');
          }
          if (mode === 'normal' || (mode === 'late' && writes === 1)) {
            if (mode === 'late') enabled = args!.enabled;
            await new Promise<void>(resolve => { fixture.releaseWrite = resolve; });
          }
          // 保留本次操作对应的快照，让迟到的旧回执与较新的系统状态有所区别。
          if (mode !== 'late' || writes === 1) enabled = args!.enabled;
          return { available: true, enabled: args!.enabled };
        }
        if (command === 'get_close_to_tray') return true;
        if (command === 'get_engine_status') return { running: true, healthy: true, port: 19831 };
        return null;
      } },
    });
  }, { mode });
  await context.route('http://127.0.0.1:19831/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path === '/health' ? { status: 'ok', storage: true } : { [path.slice(1)]: [] } });
  });
}

async function openSettings(page: Page) {
  const button = page.getByRole('button', { name: '设置', exact: true });
  if (!await button.isVisible()) await page.getByRole('button', { name: '切换侧栏' }).click();
  await button.click();
  return page.getByRole('dialog', { name: '设置', exact: true });
}

test('开机启动先读取实际值，仅用户点击时更改，保存期间禁止重复操作', async ({ context, page }) => {
  await setup(context, 'normal');
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const dialog = await openSettings(page);
  const toggle = dialog.getByRole('checkbox', { name: '开机启动', exact: true });
  await expect(toggle).toBeDisabled();
  await expect(dialog.getByRole('status').filter({ hasText: '正在读取开机启动设置' })).toBeVisible();
  expect(await page.evaluate(() => window.__autostartFixture.commands.filter(item => item.command === 'set_autostart'))).toEqual([]);
  await page.evaluate(() => window.__autostartFixture.releaseReads());
  await expect(toggle).toBeEnabled();
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeDisabled();
  await expect(dialog.getByRole('status').filter({ hasText: '正在保存开机启动设置' })).toBeVisible();
  expect(await page.evaluate(() => window.__autostartFixture.commands.filter(item => item.command === 'set_autostart'))).toEqual([{ command: 'set_autostart', enabled: true }]);
  await page.evaluate(() => window.__autostartFixture.releaseWrite!());
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeEnabled();
  await toggle.click();
  await expect(toggle).toBeDisabled();
  await page.evaluate(() => window.__autostartFixture.releaseWrite!());
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toBeEnabled();
});

test('读取失败不伪造关闭状态，写入失败后回读实际状态', async ({ context, page }) => {
  await setup(context, 'failure');
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const dialog = await openSettings(page);
  const toggle = dialog.getByRole('checkbox', { name: '开机启动', exact: true });
  await expect(dialog.getByRole('alert').filter({ hasText: '无法读取开机启动设置' })).toBeVisible();
  await expect(toggle).toBeDisabled();
  await page.evaluate(() => { window.__autostartFixture.failReads = false; });
  await dialog.getByRole('button', { name: '重新读取开机启动设置' }).click();
  await expect(toggle).toBeEnabled();
  await toggle.click();
  await expect(dialog.getByRole('alert').filter({ hasText: '开机启动设置未确认' })).toBeVisible();
  // 模拟写操作已经改变系统但响应失败，回读值必须覆盖旧值，而不是乐观撤回。
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeEnabled();
});

test('演示模式不显示开机启动开关，也不发送更改命令', async ({ context, page }) => {
  await setup(context, 'demo');
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const dialog = await openSettings(page);
  await expect(dialog.getByText('演示模式不提供开机启动设置。')).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: '开机启动', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => window.__autostartFixture.commands.filter(item => item.command === 'set_autostart'))).toEqual([]);
});

test('关闭后旧保存回执不会覆盖重新打开设置中的较新状态', async ({ context, page }) => {
  await setup(context, 'late');
  await page.goto(process.env.WHIKOL_E2E_URL!);
  let dialog = await openSettings(page);
  await dialog.getByRole('checkbox', { name: '开机启动', exact: true }).click();
  await expect(dialog.getByRole('checkbox', { name: '开机启动', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: '关闭设置' }).click();
  dialog = await openSettings(page);
  const toggle = dialog.getByRole('checkbox', { name: '开机启动', exact: true });
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toBeEnabled();
  await page.evaluate(() => window.__autostartFixture.releaseWrite!());
  await expect(toggle).not.toBeChecked();
});
