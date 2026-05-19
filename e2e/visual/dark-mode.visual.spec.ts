import { test, expect } from '@playwright/test';
import { login, navigateTo, clearPWACache, setupAppCheckDebug } from '../helpers';

test.describe('Visual: Dark mode', () => {
  test.setTimeout(120_000);

  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'admin');
    await page.waitForTimeout(3_000);

    // Enable dark mode
    await page.evaluate(() => {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    });
    await page.waitForTimeout(1_000);
  });

  const darkPages: { name: string; route: string; wait?: number }[] = [
    { name: 'dashboard', route: '#/', wait: 8_000 },
    { name: 'student-directory', route: '#/student-directory' },
    { name: 'approvals', route: '#/approvals' },
    { name: 'results-entry', route: '#/results-entry' },
    { name: 'profile', route: '#/profile' },
    { name: 'admin-users', route: '#/admin/users', wait: 8_000 },
  ];

  for (const { name, route, wait } of darkPages) {
    test(`dark-${name}`, async ({ page }) => {
      if (route !== '#/') {
        await navigateTo(page, route);
      }
      await page.waitForTimeout(wait ?? 3_000);
      await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }' });
      await page.waitForTimeout(1_000);
      await expect(page).toHaveScreenshot(`dark-${name}.png`, {
        fullPage: name !== 'dashboard',
        maxDiffPixelRatio: 0.01,
        timeout: 30_000,
      });
    });
  }

  test.afterEach(async ({ page }) => {
    // Reset to light mode
    await page.evaluate(() => {
      document.documentElement.classList.remove('dark');
      localStorage.removeItem('theme');
    });
  });
});
