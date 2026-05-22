import { test, expect } from '@playwright/test';
import {
  login,
  navigateTo,
  setupAppCheckDebug,
  expectNoVisibleErrors,
  setReactInput,
} from './helpers';

test.describe('Mobile responsiveness', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    // Set Pixel 5 viewport
    await page.setViewportSize({ width: 393, height: 851 });
  });

  test('login and navigate works on mobile viewport', async ({ page }) => {
    await login(page, 'admin');
    await page.setViewportSize({ width: 393, height: 851 });
    await page.waitForTimeout(1_000);

    // Verify we're on the dashboard
    const main = page.locator('main');
    await expect(main).toBeVisible();
    const mainText = await main.textContent();
    expect(mainText?.length).toBeGreaterThan(10);
  });

  test('mobile navigation control is available by default', async ({ page }) => {
    await login(page, 'admin');
    await page.setViewportSize({ width: 393, height: 851 });
    await page.waitForTimeout(1_000);

    const sidebar = page.locator('aside[aria-label="Main navigation"]');
    await expect(sidebar).toBeAttached();
    await expect(page.getByRole('button', { name: 'Open navigation menu', exact: true })).toBeVisible();
    await expect(page.locator('main')).toBeVisible();
  });

  test('dashboard content is visible on mobile', async ({ page }) => {
    await login(page, 'admin');
    await page.setViewportSize({ width: 393, height: 851 });
    await page.waitForTimeout(1_000);

    const main = page.locator('main');
    await expect(main).toBeVisible();

    const mainFitsViewport = await page.evaluate(() => {
      const rect = document.querySelector('main')?.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      return !!rect && rect.left >= -1 && rect.right <= viewportWidth + 1;
    });
    expect(mainFitsViewport).toBe(true);
  });

  test('user management table is visible on mobile', async ({ page }) => {
    await login(page, 'admin');
    await navigateTo(page, '/admin/users');
    await page.setViewportSize({ width: 393, height: 851 });
    await page.waitForTimeout(1_000);

    const table = page.locator('table');
    if (await table.count() > 0) {
      await expect(table).toBeVisible();
    }
    await expectNoVisibleErrors(page);
  });

  test('profile page is usable on mobile', async ({ page }) => {
    await login(page, 'admin');
    await navigateTo(page, '/profile');
    await page.setViewportSize({ width: 393, height: 851 });
    await page.waitForTimeout(1_000);

    await expectNoVisibleErrors(page);
    const mainText = await page.locator('main').textContent();
    expect(mainText).toMatch(/Profile|Settings/i);
  });

  test('clinical page loads on mobile', async ({ page }) => {
    await login(page, 'admin');
    await navigateTo(page, '/clinical');
    await page.setViewportSize({ width: 393, height: 851 });
    await page.waitForTimeout(1_000);

    await expectNoVisibleErrors(page);
    const mainText = await page.locator('main').textContent();
    expect(mainText).toMatch(/Clinical|Posting/i);
  });
});
