import { expect, test } from '@playwright/test';

test('强调色对比度与控件焦点在深浅主题可见，抽屉保护键盘焦点和顶层关闭', async ({ page, context }, info) => {
  await context.route('http://127.0.0.1:19831/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path === '/health' ? { status: 'ok', storage: true }
      : path === '/providers' ? { providers: [{ id: 'local', name: 'local', models: ['model'] }] }
      : path === '/conversations' ? { conversations: [{ id: 'history', title: '键盘验收', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' }] }
      : path.endsWith('/messages') ? { messages: [
        { id: 'user', role: 'user', content: [{ type: 'text', text: '持久化问题' }], metadata: { tokens: { inputTokens: 1, outputTokens: 0 } } },
        { id: 'answer', role: 'assistant', content: [{ type: 'text', text: '已有回答' }] },
      ] }
      : { agents: [] } });
  });
  await context.routeWebSocket('ws://127.0.0.1:19831/ws', socket => socket.onMessage(() => {}));
  await page.goto(process.env.WHIKOL_E2E_URL!);
  await expect(page.getByRole('log')).toContainText('已有回答');
  const input = page.locator('[data-whikol-chat-input]');
  const trigger = page.locator('[data-whikol-sidebar-trigger]');
  const narrow = info.project.name === 'narrow';
  const main = page.locator('[data-whikol-main]');
  await page.keyboard.press('ControlOrMeta+k');
  const side = page.getByRole('complementary');
  const search = page.locator('[data-whikol-search]');
  await expect(search).toBeFocused();
  expect(await search.evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid');
  expect(await search.evaluate(node => parseFloat(getComputedStyle(node).outlineWidth))).toBeGreaterThanOrEqual(2);
  const newButton = side.getByRole('button', { name: '新对话', exact: true });
  for (const theme of ['dark', 'light']) {
    if (theme === 'light') await page.keyboard.press('ControlOrMeta+Shift+t');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const hover of [false, true]) {
      if (hover) await newButton.hover(); else await search.hover();
      // 读取实际渲染颜色，避免仅核对 token 字符串而漏掉按钮仍使用旧填色。
      const ratio = await newButton.evaluate(node => {
        const luminance = (color: string) => {
          const parts = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(value => value / 255)
            .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
          return parts[0] * 0.2126 + parts[1] * 0.7152 + parts[2] * 0.0722;
        };
        const style = getComputedStyle(node);
        const foreground = luminance(style.color), background = luminance(style.backgroundColor);
        return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
      });
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }
  }
  if (narrow) {
    await expect(page.getByRole('dialog', { name: '切换侧栏', exact: true })).toBeVisible();
    await expect(main).toHaveAttribute('inert', '');
    await newButton.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(side.getByRole('button', { name: '设置', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(newButton).toBeFocused();
    await side.getByRole('button', { name: '更多操作', exact: false }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(side).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(side).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(main).not.toHaveAttribute('inert', '');
    await page.keyboard.press('ControlOrMeta+k');
  } else {
    await expect(main).not.toHaveAttribute('inert', '');
    await expect(page.getByRole('dialog', { name: '切换侧栏', exact: true })).toHaveCount(0);
  }
  // 设置是更高一层模态，关闭它不会误停止正在生成的聊天。
  await page.keyboard.press('ControlOrMeta+,');
  const settings = page.getByRole('dialog', { name: '设置', exact: true });
  await expect(settings).toBeVisible();
  await expect.poll(() => settings.evaluate(node => node.contains(document.activeElement))).toBe(true);
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    expect(await settings.evaluate(node => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(input).toBeFocused();
  expect(await input.evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid');
  const bubble = page.locator('[data-whikol-user-bubble]').first();
  const assertWhiteFocus = async (control: ReturnType<typeof page.locator>) => {
    // 鼠标打开编辑后需要重新进入键盘模式，才能验证真实的 :focus-visible 而不是普通程序聚焦。
    await page.keyboard.press('Tab');
    await control.focus();
    await expect(control).toBeFocused();
    const focus = await control.evaluate(node => {
      const style = getComputedStyle(node);
      const color = getComputedStyle(node.closest('[data-whikol-user-bubble]')!).backgroundColor;
      const channels = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(value => value / 255)
        .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
      return { color: style.outlineColor, style: style.outlineStyle, offset: parseFloat(style.outlineOffset), ratio: 1.05 / (luminance + 0.05) };
    });
    expect(focus.color).toBe('rgb(255, 255, 255)');
    expect(focus.style).toBe('solid');
    expect(focus.offset).toBeGreaterThanOrEqual(2);
    expect(focus.ratio).toBeGreaterThanOrEqual(3);
  };
  // 真实用户气泡的交互控件均在蓝底外绘制焦点；编辑器即使有自身底色也不能用同色蓝环。
  await assertWhiteFocus(bubble.locator('span[tabindex="0"]'));
  await assertWhiteFocus(bubble.getByRole('button', { name: '复制消息', exact: true }));
  await assertWhiteFocus(bubble.getByRole('button', { name: '编辑消息', exact: true }));
  await bubble.getByRole('button', { name: '编辑消息', exact: true }).click();
  const editor = bubble.getByRole('textbox', { name: '修改消息正文' });
  await assertWhiteFocus(editor);
  await editor.fill('更新的持久化问题');
  await assertWhiteFocus(bubble.getByRole('button', { name: '保存并创建分支', exact: true }));
  await page.screenshot({ path: info.outputPath('user-bubble-focus.png') });
  await bubble.getByRole('button', { name: '取消', exact: true }).click();
  await assertWhiteFocus(bubble.getByRole('button', { name: '删除消息', exact: true }));
  await bubble.getByRole('button', { name: '删除消息', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: '确认删除这条消息？' });
  const cancel = confirmation.getByRole('button', { name: '取消', exact: true });
  await page.keyboard.press('Tab');
  await cancel.focus();
  expect(await cancel.evaluate(node => getComputedStyle(node).outlineColor)).toBe('rgb(79, 70, 229)');
  await cancel.click();
  await input.fill('保持生成');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const stop = page.getByRole('button', { name: '停止生成', exact: true });
  await expect(stop).toBeVisible();
  if (narrow) {
    await trigger.click();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(stop).toBeVisible();
  }
  await page.screenshot({ path: info.outputPath('sidebar-accessibility.png') });
  await page.keyboard.press('Escape');
  await expect(stop).toHaveCount(0);
});
