import { test, expect } from '@playwright/test';
import {
  login, navigateTo, clearPWACache, setupAppCheckDebug, expectNoVisibleErrors,
} from './helpers';

test.describe('Academic period and resit management', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'admin');
  });

  test('admin sees Academic Period setup in Course Manager', async ({ page }) => {
    await navigateTo(page, '#/course-manager');
    await expect(page.getByRole('tab', { name: /academic period/i })).toBeVisible();
    await expectNoVisibleErrors(page);
  });

  test('Academic Period tab shows semester creation controls', async ({ page }) => {
    await navigateTo(page, '#/course-manager');
    await page.getByRole('tab', { name: /academic period/i }).click();
    await expect(page.locator('main')).toContainText(/Semester|Academic Period/i);
    await expectNoVisibleErrors(page);
  });

  test('Resit Management page loads for admin', async ({ page }) => {
    await navigateTo(page, '#/resit-management');
    await expect(page.locator('main')).toContainText(/Resit/i);
    await expectNoVisibleErrors(page);
  });
});

test.describe('Resit student redirect', () => {
  test('student cannot access Course Manager period setup', async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'student');

    await navigateTo(page, '#/course-manager');
    await page.waitForTimeout(2_000);

    const mainText = await page.locator('main').textContent();
    expect(mainText).not.toMatch(/Course Manager|Academic Period/i);
  });
});
