import { test, expect } from '@playwright/test';
import { login, navigateTo, clearPWACache, setupAppCheckDebug } from '../helpers';

test.describe('Visual: Tutor pages', () => {
  test.setTimeout(120_000);

  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'tutor');
    await page.waitForTimeout(5_000);
  });

  const pages: { name: string; route: string; wait?: number }[] = [
    { name: 'dashboard', route: '#/', wait: 8_000 },
    { name: 'results-entry', route: '#/results-entry' },
    { name: 'attendance', route: '#/attendance' },
    { name: 'tutor-analytics', route: '#/tutor-analytics' },
    { name: 'clinical-portal', route: '#/clinical/portal' },
    { name: 'clinical-attendance', route: '#/clinical/attendance' },
    { name: 'clinical-skills', route: '#/clinical/skills' },
    { name: 'osce-entry', route: '#/clinical/osce' },
    { name: 'returned-results', route: '#/returned-results' },
    { name: 'courses', route: '#/courses' },
    { name: 'announcements', route: '#/announcements' },
    { name: 'profile', route: '#/profile' },
  ];

  for (const { name, route, wait } of pages) {
    test(`tutor-${name}`, async ({ page }) => {
      if (route !== '#/') {
        await navigateTo(page, route);
      }
      await page.waitForTimeout(wait ?? 3_000);
      await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }' });
      await page.waitForTimeout(1_000);
      await expect(page).toHaveScreenshot(`tutor-${name}.png`, {
        fullPage: true,
        maxDiffPixelRatio: 0.01,
        timeout: 30_000,
      });
    });
  }
});
