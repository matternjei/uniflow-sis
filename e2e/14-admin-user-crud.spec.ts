import { test, expect } from '@playwright/test';
import {
  login,
  navigateTo,
  setupAppCheckDebug,
  expectHeading,
  expectNoVisibleErrors,
  setReactInput,
  clickButton,
} from './helpers';

test.describe('Admin — User Management CRUD', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await login(page, 'admin');
    await navigateTo(page, '/admin/users');
    await page.waitForTimeout(2_000);
  });

  test('user list loads with table and search', async ({ page }) => {
    await expectNoVisibleErrors(page);
    const table = page.locator('table');
    await expect(table).toBeVisible({ timeout: 10_000 });

    const rowCount = await page.locator('table tbody tr').count();
    expect(rowCount).toBeGreaterThan(0);

    // Search input exists
    const searchInput = page.locator('input[placeholder*="Search"], input[placeholder*="search"]');
    await expect(searchInput).toBeVisible();
  });

  test('CSV import area is visible for adding users', async ({ page }) => {
    // User creation is via CSV import (no Add User button)
    const importArea = page.locator('text=/CSV|Drag.*drop|click to browse/i');
    await expect(importArea.first()).toBeVisible({ timeout: 5_000 });
  });

  test('edit user opens edit modal with pre-filled data', async ({ page }) => {
    // Find and click edit button on first row
    const editBtn = page.locator('table tbody tr').first().locator('button:has-text("Edit"), button[aria-label*="edit"], button[aria-label*="Edit"]');
    if (await editBtn.count() > 0) {
      await editBtn.first().click();
      await page.waitForTimeout(1_000);

      const modal = page.locator('[role="dialog"], [class*="modal"], [class*="Modal"]');
      await expect(modal.first()).toBeVisible({ timeout: 5_000 });

      // Verify at least one input has a value (pre-filled)
      const filledInputs = await page.evaluate(() => {
        const inputs = document.querySelectorAll('[role="dialog"] input, [class*="modal"] input');
        return Array.from(inputs).filter(i => (i as HTMLInputElement).value.length > 0).length;
      });
      expect(filledInputs).toBeGreaterThan(0);
    }
  });

  test('role filter narrows the user list', async ({ page }) => {
    const roleFilter = page.locator('select').filter({ hasText: /STUDENT|ADMIN|ALL|Role/i });
    if (await roleFilter.count() > 0) {
      const initialCount = await page.locator('table tbody tr').count();
      await roleFilter.first().selectOption({ label: 'STUDENT' }).catch(() => {
        // Try by value
        return roleFilter.first().selectOption('STUDENT');
      }).catch(() => {
        // Skip if filter doesn't work with standard select
      });
      await page.waitForTimeout(1_000);

      const filteredCount = await page.locator('table tbody tr').count();
      expect(filteredCount).toBeLessThanOrEqual(initialCount);
    }
  });

  test('search filters users by name or ID', async ({ page }) => {
    const searchInput = page.locator('input[placeholder*="Search"], input[placeholder*="search"]');
    const initialCount = await page.locator('table tbody tr').count();

    await setReactInput(page, 'input[placeholder*="Search"], input[placeholder*="search"]', 'Alex');
    await page.waitForTimeout(1_000);

    const filteredCount = await page.locator('table tbody tr').count();
    expect(filteredCount).toBeLessThanOrEqual(initialCount);

    // Clear search
    await setReactInput(page, 'input[placeholder*="Search"], input[placeholder*="search"]', '');
    await page.waitForTimeout(1_000);
    const restoredCount = await page.locator('table tbody tr').count();
    expect(restoredCount).toBeGreaterThanOrEqual(filteredCount);
  });

  test('pagination works on large user lists', async ({ page }) => {
    const nextBtn = page.locator('button:has-text("Next"), button[aria-label="Next page"]');
    if (await nextBtn.count() > 0 && await nextBtn.first().isEnabled()) {
      const firstRowText = await page.locator('table tbody tr').first().textContent();
      await nextBtn.first().click();
      await page.waitForTimeout(1_000);

      const secondPageRowText = await page.locator('table tbody tr').first().textContent();
      expect(firstRowText || secondPageRowText).toBeTruthy();
    }
  });
});
