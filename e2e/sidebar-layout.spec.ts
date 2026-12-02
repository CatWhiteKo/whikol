import { expect, test } from '@playwright/test';

test('侧栏按宽中窄断点切换，区间内保留手动展开', async ({ context, page }, info) => {
  await context.route('http://127.0.0.1:19831/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: { [path.slice(1)]: [] } });
  });
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const sidebar = page.getByRole('complementary');
  const toggle = page.getByRole('button', { name: '切换侧栏' });
  await expect(sidebar).toHaveCount(0);
  await toggle.click();
  await expect(sidebar).toBeVisible();
  await page.setViewportSize({ width: 1100, height: 800 });
  await expect(sidebar).toBeVisible();
  await page.screenshot({ path: info.outputPath('sidebar-medium.png') });
  await page.setViewportSize({ width: 700, height: 800 });
  await expect(sidebar).toHaveCount(0);
  await toggle.click();
  await expect(sidebar).toHaveCSS('position', 'fixed');
  await page.screenshot({ path: info.outputPath('sidebar-drawer.png') });
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(sidebar).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(sidebar).toBeVisible();
  await expect(sidebar).toHaveCSS('position', 'static');
  await page.screenshot({ path: info.outputPath('sidebar-desktop.png') });
  expect(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth)).toBe(true);
});
