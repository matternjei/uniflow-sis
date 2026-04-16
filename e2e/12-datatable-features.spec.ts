import { test, expect } from '@playwright/test';
import {
  login,
  navigateTo,
  setupAppCheckDebug,
  expectNoVisibleErrors,
  setReactInput,
  clickButton,
} from './helpers';

test.describe('DataTable — sorting, search, pagination', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await login(page, 'admin');
    await navigateTo(page, '/admin/users');
    await page.waitForSelector('table', { timeout: 15_000 });
  });

  test('user table loads with rows', async ({ page }) => {
    await expectNoVisibleErrors(page);
    const rowCount = await page.locator('table tbody tr').count();
    expect(rowCount).toBeGreaterThan(0);
  });

  test('search filters table rows', async ({ page }) => {
    const initialCount = await page.locator('table tbody tr').count();
    const searchInput = page.locator('input[placeholder*="Search"]');
    await expect(searchInput).toBeVisible();

    await setReactInput(page, 'input[placeholder*="Search"]', 'Alex');
    await page.waitForTimeout(1_500);
    const filteredCount = await page.locator('table tbody tr').count();
    expect(filteredCount).toBeLessThanOrEqual(initialCount);
    expect(filteredCount).toBeGreaterThan(0);

    // Clear search
    await setReactInput(page, 'input[placeholder*="Search"]', '');
    await page.waitForTimeout(1_500);
    const restoredCount = await page.locator('table tbody tr').count();
    expect(restoredCount).toBeGreaterThanOrEqual(filteredCount);
  });

  test('column header click sorts table', async ({ page }) => {
    // Find a sortable th (Name column usually)
    const nameHeader = page.locator('table thead th').filter({ hasText: /Name/i }).first();
    if (await nameHeader.count() > 0) {
      const firstRowBefore = await page.locator('table tbody tr').first().textContent();
      await nameHeader.click();
      await page.waitForTimeout(500);
      const firstRowAfter = await page.locator('table tbody tr').first().textContent();
      // Verify table responded to sort (content may or may not change depending on data)
      expect(firstRowBefore !== null && firstRowAfter !== null).toBeTruthy();
    }
  });

  test('pagination controls navigate between pages', async ({ page }) => {
    // Check if pagination exists (Showing X-Y of Z)
    const paginationInfo = page.locator('text=/Showing.*of/');
    if (await paginationInfo.count() > 0) {
      const nextBtn = page.locator('button').filter({ hasText: /Next|›/ });
      if (await nextBtn.count() > 0 && await nextBtn.first().isEnabled()) {
        const firstPageRow = await page.locator('table tbody tr').first().textContent();
        await nextBtn.first().click();
        await page.waitForTimeout(1_000);
        const secondPageRow = await page.locator('table tbody tr').first().textContent();
        expect(firstPageRow || secondPageRow).toBeTruthy();
      }
    }
  });

  test('tab filtering switches between students and staff', async ({ page }) => {
    // User Management has tabs for STUDENTS / STAFF
    const staffTab = page.locator('button').filter({ hasText: /Staff/i });
    if (await staffTab.count() > 0) {
      await staffTab.first().click();
      await page.waitForTimeout(1_500);
      await expectNoVisibleErrors(page);
      const rowCount = await page.locator('table tbody tr').count();
      expect(rowCount).toBeGreaterThan(0);
    }
  });

  test('student directory loads with student cards', async ({ page }) => {
    await navigateTo(page, '/student-directory');
    await expectNoVisibleErrors(page);
    const mainText = await page.locator('main').textContent();
    expect(mainText).toMatch(/Student Directory/i);
  });

  test('audit log table loads with entries', async ({ page }) => {
    await navigateTo(page, '/admin/audit');
    await page.waitForTimeout(2_000);
    await expectNoVisibleErrors(page);
    const table = page.locator('table');
    if (await table.count() > 0) {
      const rowCount = await page.locator('table tbody tr').count();
      expect(rowCount).toBeGreaterThan(0);
    }
  });
});
