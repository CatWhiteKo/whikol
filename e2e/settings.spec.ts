import { expect, test } from '@playwright/test';
import type { Agent, PluginInfo } from '../apps/desktop/src/lib/engine-client.js';

test('设置分类保留表单草稿，复用插件和角色管理并约束弹层焦点', async ({ page, context }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    Object.assign(window, { isTauri: true, __TAURI_INTERNALS__: {
      invoke: async (command: string) => {
        if (command === 'get_close_to_tray') return true;
        if (command === 'get_autostart') return { available: true, enabled: false };
        if (command === 'get_engine_status') return { running: true, healthy: true, port: 19831, startup_ui_ms: 390, startup_engine_ms: 1398 };
        return null;
      },
    } });
  });
  const agents: Agent[] = [];
  let plugin: PluginInfo = {
    id: 'local', name: 'Local Provider', installed: true, enabled: true,
    configSchema: { type: 'object', properties: {} }, config: {},
  };
  await context.route('http://127.0.0.1:19831/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/health') return route.fulfill({ json: { status: 'ok', providers: 0, storage: true } });
    if (path === '/agents') {
      if (request.method() === 'POST') {
        const created: Agent = { id: 'test-role', ...request.postDataJSON() };
        agents.push(created);
        return route.fulfill({ json: { agent: created } });
      }
      return route.fulfill({ json: { agents } });
    }
    if (path === '/agents/templates') return route.fulfill({ json: { templates: [] } });
    if (path === '/plugins') return route.fulfill({ json: { plugins: [plugin] } });
    if (path === '/plugins/local/disable') {
      plugin = { ...plugin, enabled: false };
      return route.fulfill({ json: { plugin } });
    }
    if (path === '/permissions/tools' || path === '/tools') return route.fulfill({ json: { tools: [] } });
    if (path === '/diagnostics/crash') return route.fulfill({ json: { mode: 'off', receiver: null } });
    if (path === '/preferences') return route.fulfill({ json: { preferences: {} } });
    return route.fulfill({ json: { [path.slice(1)]: [] } });
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await expect(page.getByText('引擎已连接')).toBeVisible();
  const entry = page.locator('[data-whikol-chat-input]');
  await entry.focus();
  await page.keyboard.press('ControlOrMeta+,');
  const settings = page.getByRole('dialog', { name: '设置', exact: true });
  await expect(settings).toBeVisible();
  const motion = await settings.evaluate(element => ({ animation: getComputedStyle(element).animationName, transition: parseFloat(getComputedStyle(element).transitionDuration) }));
  expect(motion.animation).toBe('none');
  expect(motion.transition).toBeLessThanOrEqual(0.00001);
  const names = ['通用', 'Provider', '插件', 'Agent', '外观', '快捷键', '关于'];
  for (const name of names) await expect(settings.getByRole('tab', { name, exact: true })).toHaveCount(1);
  await expect(settings.getByRole('tab', { name: '通用', exact: true })).toHaveAttribute('aria-selected', 'true');
  const tablist = settings.getByRole('tablist', { name: '设置分类' });
  await expect(tablist).toHaveAttribute('aria-orientation', info.project.name === 'wide' ? 'vertical' : 'horizontal');
  await settings.getByRole('tab', { name: '通用', exact: true }).focus();
  await page.keyboard.press(info.project.name === 'wide' ? 'ArrowDown' : 'ArrowRight');
  await expect(settings.getByRole('tab', { name: 'Provider', exact: true })).toBeFocused();
  await expect(settings.getByRole('tab', { name: 'Provider', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(settings.getByRole('tab', { name: '通用', exact: true })).toHaveAttribute('aria-selected', 'true');
  await settings.getByRole('button', { name: '关闭设置' }).focus();
  await page.keyboard.press('Shift+Tab');
  expect(await settings.evaluate(element => element.contains(document.activeElement))).toBe(true);
  await settings.screenshot({ path: info.outputPath('settings-general.png') });

  await settings.getByRole('tab', { name: 'Provider', exact: true }).click();
  const password = settings.getByLabel('保险库密码', { exact: true });
  const key = settings.getByLabel('Claude API 密钥', { exact: true });
  await password.fill('draft-password-only');
  await key.fill('draft-key-only');
  await settings.screenshot({ path: info.outputPath('settings-provider.png') });
  await settings.getByRole('tab', { name: '外观', exact: true }).click();
  await settings.getByRole('group', { name: '外观主题' }).getByRole('button', { name: '浅色', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await settings.screenshot({ path: info.outputPath('settings-appearance-light.png') });
  await settings.getByRole('group', { name: '外观主题' }).getByRole('button', { name: '深色', exact: true }).click();
  await settings.getByRole('tab', { name: 'Provider', exact: true }).click();
  await expect(password).toHaveValue('draft-password-only');
  await expect(key).toHaveValue('draft-key-only');

  await settings.getByRole('tab', { name: '插件', exact: true }).click();
  const pluginCard = settings.getByRole('article').filter({ hasText: 'Local Provider' });
  await expect(pluginCard).toBeVisible();
  await pluginCard.getByRole('button', { name: '禁用', exact: true }).click();
  await expect(pluginCard.getByRole('button', { name: '启用', exact: true })).toBeVisible();
  expect(plugin.enabled).toBe(false);
  await settings.screenshot({ path: info.outputPath('settings-plugins.png') });

  await settings.getByRole('tab', { name: 'Agent', exact: true }).click();
  await settings.getByRole('tabpanel', { name: 'Agent', exact: true }).getByRole('button', { name: '管理角色', exact: true }).click();
  const manager = page.getByRole('dialog', { name: '管理角色', exact: true });
  await manager.getByLabel('名称', { exact: true }).fill('审校助手');
  await manager.getByLabel('系统提示词', { exact: true }).fill('核对事实与证据。');
  await manager.getByRole('button', { name: '保存', exact: true }).click();
  await expect.poll(() => agents.length).toBe(1);
  await page.keyboard.press('Escape');
  await expect(manager).toHaveCount(0);
  await expect(settings).toBeVisible();
  await expect(settings.getByRole('tabpanel', { name: 'Agent', exact: true })).toContainText('审校助手');
  await settings.screenshot({ path: info.outputPath('settings-agent.png') });

  await settings.getByRole('tab', { name: '快捷键', exact: true }).click();
  await expect(settings.getByRole('row').filter({ hasText: '搜索对话' })).toContainText(/(?:Ctrl|Cmd) \+ K/);
  await settings.screenshot({ path: info.outputPath('settings-shortcuts.png') });
  await settings.getByRole('tab', { name: '关于', exact: true }).click();
  const about = settings.getByRole('tabpanel', { name: '关于', exact: true });
  await expect(about).toContainText('0.1.0');
  await expect(about).toContainText('Apache-2.0');
  await expect(about.getByRole('link', { name: '项目仓库' })).toHaveAttribute('href', 'https://github.com/CatWhiteKo/whikol-agent');
  await settings.screenshot({ path: info.outputPath('settings-about.png') });
  await settings.getByRole('tab', { name: '关于', exact: true }).press('Home');
  await expect(settings.getByRole('tab', { name: '通用', exact: true })).toBeFocused();
  await expect(settings.getByRole('tab', { name: '通用', exact: true })).toHaveAttribute('aria-selected', 'true');
  const box = await settings.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(await settings.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(entry).toBeFocused();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+,');
  await expect(settings.getByRole('tab', { name: '通用', exact: true })).toHaveAttribute('aria-selected', 'true');
  await settings.getByRole('tab', { name: 'Provider', exact: true }).click();
  await expect(settings.getByLabel('保险库密码', { exact: true })).toHaveValue('');
});
