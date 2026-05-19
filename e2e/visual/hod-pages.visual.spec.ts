import { test, expect } from '@playwright/test';
import { login, navigateTo, clearPWACache, setupAppCheckDebug } from '../helpers';

test.describe('Visual: HOD pages', () => {
  test.setTimeout(120_000);

  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'hod');
    await page.waitForTimeout(5_000);
  });

  const pages: { name: string; route: string; wait?: number }[] = [
    { name: 'dashboard', route: '#/', wait: 8_000 },
    { name: 'results-entry', route: '#/results-entry' },
    { name: 'approvals', route: '#/approvals' },
    { name: 'student-directory', route: '#/student-directory' },
    { name: 'attendance', route: '#/attendance' },
    { name: 'staff-analytics', route: '#/staff-analytics' },
    { name: 'clinical', route: '#/clinical' },
    { name: 'promotions', route: '#/promotions' },
    { name: 'reports-results', route: '#/reports/results' },
    { name: 'courses', route: '#/courses' },
    { name: 'clearance', route: '#/clearance' },
    { name: 'profile', route: '#/profile' },
  ];

  for (const { name, route, wait } of pages) {
    test(`hod-${name}`, async ({ page }) => {
      if (route !== '#/') {
        await navigateTo(page, route);
      }
      await page.waitForTimeout(wait ?? 3_000);
      await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }' });
      await page.waitForTimeout(1_000);
      await expect(page).toHaveScreenshot(`hod-${name}.png`, {
        fullPage: name !== 'dashboard',
        maxDiffPixelRatio: 0.01,
        timeout: 30_000,
      });
    });
  }
});
