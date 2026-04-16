import { test, expect } from '@playwright/test';
import {
  login,
  navigateTo,
  setupAppCheckDebug,
  expectNoVisibleErrors,
} from './helpers';

test.describe('Finance workflows', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
  });

  test.describe('Admin — Fee Management', () => {
    test('fee management page loads', async ({ page }) => {
      await login(page, 'admin');
      await navigateTo(page, '/admin/fees');
      await expectNoVisibleErrors(page);

      const mainText = await page.locator('main').textContent();
      expect(mainText).toMatch(/Fee|Management/i);
    });
  });

  test.describe('Admin — Holds Management', () => {
    test('holds page loads', async ({ page }) => {
      await login(page, 'admin');
      await navigateTo(page, '/admin/holds');
      await expectNoVisibleErrors(page);

      const mainText = await page.locator('main').textContent();
      expect(mainText).toMatch(/Hold|Management/i);
    });
  });

  test.describe('Admin — Payment Management', () => {
    test('payment management page loads', async ({ page }) => {
      await login(page, 'admin');
      await navigateTo(page, '/admin/payments');
      await expectNoVisibleErrors(page);

      const mainText = await page.locator('main').textContent();
      expect(mainText).toMatch(/Payment|Management/i);
    });
  });

  test.describe('Admin — Finance Report', () => {
    test('finance report page loads with charts or summary', async ({ page }) => {
      await login(page, 'admin');
      await navigateTo(page, '/finance/report');
      await expectNoVisibleErrors(page);

      const mainText = await page.locator('main').textContent();
      expect(mainText).toMatch(/Finance|Report|Revenue|Collection/i);
    });
  });

  test.describe('Student — Payments', () => {
    test('payments page shows bill or payment info', async ({ page }) => {
      await login(page, 'student');
      await navigateTo(page, '/payments');
      await expectNoVisibleErrors(page);

      const mainText = await page.locator('main').textContent();
      expect(mainText).toMatch(/Payment|Bill|Balance|Fee/i);
    });
  });
});
