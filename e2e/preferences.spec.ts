import { expect, test } from '@playwright/test';

test('桌面编辑优先于在途响应，离线语言选择可在重开后保存', async ({ context, page }) => {
  let values = { theme: 'light', language: 'en' };
  let offline = false;
  let releaseWrite: (() => void) | undefined;
  let held = false;
  await context.route('http://127.0.0.1:19831/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path !== '/preferences') return route.fulfill({ json: { [path.slice(1)]: [] } });
    if (offline) return route.abort();
    if (route.request().method() === 'PATCH') {
      const patch = route.request().postDataJSON();
      if (!held) {
        held = true;
        await new Promise<void>((resolve) => { releaseWrite = resolve; });
      }
      values = { ...values, ...patch };
    }
    return route.fulfill({ json: { preferences: values } });
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', 'en');
  await expect(html).toHaveAttribute('data-theme', 'light');
  const toggle = page.getByRole('button', { name: 'Toggle theme' });
  await toggle.click();
  await expect.poll(() => Boolean(releaseWrite)).toBe(true);
  await toggle.click();
  releaseWrite!();
  await expect.poll(() => values.theme).toBe('light');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('whikol.pendingPreferences'))).toBe('{}');
  offline = true;
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  if (!await settings.isVisible()) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await settings.click();
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await page.getByRole('combobox', { name: 'Display language' }).selectOption('zh');
  await expect(html).toHaveAttribute('lang', 'zh');
  await page.reload();
  await expect(html).toHaveAttribute('lang', 'zh');
  offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => values.language).toBe('zh');
  values = { theme: 'dark', language: 'en' };
  await page.reload();
  await expect(html).toHaveAttribute('lang', 'en');
  await expect(html).toHaveAttribute('data-theme', 'dark');
});
