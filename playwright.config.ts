import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/start-ui.ts',
  timeout: 60_000,
  workers: 1,
  use: {
    locale: 'zh-CN', serviceWorkers: 'block',
    channel: process.env.WHIKOL_PLAYWRIGHT_CHANNEL,
    trace: 'off',
  },
  projects: [
    { name: 'wide', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'narrow', use: { viewport: { width: 390, height: 844 } } },
  ],
});
