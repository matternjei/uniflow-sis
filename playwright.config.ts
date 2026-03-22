import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,       // Sequential — tests share Firestore state
  retries: 0,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },

  use: {
    baseURL: 'https://gen-lang-client-0681402585.web.app',
    headless: true,
    viewport: { width: 1280, height: 800 },
    actionTimeout: 15_000,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  reporter: [
    ['list'],
    ['html', { open: 'never' }],
  ],

  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
  ],
});
