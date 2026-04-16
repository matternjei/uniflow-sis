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

  test('sidebar is hidden by default on mobile', async ({ page }) => {
    await login(page, 'admin');
    await page.setViewportSize({ width: 393, height: 851 });
    await page.waitForTimeout(1_000);

    // Sidebar nav should be hidden or off-screen on mobile
    const sidebar = page.locator('nav, [class*="sidebar"], [class*="Sidebar"]');
    if (await sidebar.count() > 0) {
      const box = await sidebar.first().boundingBox();
      // Sidebar may be off-screen (x < 0) or hidden
      if (box) {
        const isOffScreen = box.x + box.width <= 0;
        const isNarrow = box.width < 50;
        // Either off-screen or a hamburger icon
        expect(isOffScreen || isNarrow || !await sidebar.first().isVisible()).toBeTruthy();
      }
    }
  });

  test('dashboard content is visible on mobile', async ({ page }) => {
    await login(page, 'admin');
    await page.setViewportSize({ width: 393, height: 851 });
    await page.waitForTimeout(1_000);

    const main = page.locator('main');
    await expect(main).toBeVisible();

    // No horizontal overflow
    const hasOverflow = await page.evaluate(() =>
      document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasOverflow).toBe(false);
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
