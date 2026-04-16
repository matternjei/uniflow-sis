import { test, expect } from '@playwright/test';
import { login, navigateTo, clearPWACache, setupAppCheckDebug } from '../helpers';

// Mobile viewport visual regression tests
test.use({ viewport: { width: 375, height: 812 } });

test.describe('Visual: Mobile viewport', () => {
  test.setTimeout(120_000);

  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'student');
    await page.waitForTimeout(5_000);
  });

  const mobilePages: { name: string; route: string; wait?: number }[] = [
    { name: 'dashboard', route: '#/', wait: 8_000 },
    { name: 'results', route: '#/results' },
    { name: 'payments', route: '#/payments' },
    { name: 'courses', route: '#/courses' },
    { name: 'profile', route: '#/profile' },
    { name: 'calendar', route: '#/calendar' },
  ];

  for (const { name, route, wait } of mobilePages) {
    test(`mobile-${name}`, async ({ page }) => {
      if (route !== '#/') {
        await navigateTo(page, route);
      }
      await page.waitForTimeout(wait ?? 3_000);
      await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }' });
      await page.waitForTimeout(1_000);
      await expect(page).toHaveScreenshot(`mobile-${name}.png`, {
        fullPage: true,
        maxDiffPixelRatio: 0.01,
        timeout: 30_000,
      });
    });
  }
});
