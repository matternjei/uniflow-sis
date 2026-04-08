import { test, expect } from '@playwright/test';
import {
  login, navigateTo, setupAppCheckDebug, expectNoVisibleErrors,
} from './helpers';

const ROUTE = '#/view-result';

test.describe('Student View Result — filter and display', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await login(page, 'student');
  });

  test('page loads with year dropdown and Proceed button', async ({ page }) => {
    await navigateTo(page, ROUTE);
    await expect(page.locator('main')).toBeVisible({ timeout: 10_000 });

    // Year dropdown should exist
    const yearSelect = page.locator('select[aria-label="Programme Year"]');
    await expect(yearSelect).toBeVisible({ timeout: 5_000 });

    // Proceed button should exist
    const proceedBtn = page.getByRole('button', { name: /proceed/i });
    await expect(proceedBtn).toBeVisible();

    await expectNoVisibleErrors(page);
  });

  test('year dropdown is populated from academic history', async ({ page }) => {
    await navigateTo(page, ROUTE);
    await page.waitForTimeout(3_000);

    const yearSelect = page.locator('select[aria-label="Programme Year"]');
    const options = await yearSelect.locator('option').allTextContents();

    // First option is always ALL
    expect(options[0]).toBe('ALL');
    await expectNoVisibleErrors(page);
  });

  test('selecting ALL and clicking Proceed renders transcript or empty state', async ({ page }) => {
    await navigateTo(page, ROUTE);
    await page.waitForTimeout(3_000);

    const yearSelect = page.locator('select[aria-label="Programme Year"]');
    await yearSelect.selectOption('ALL');

    await page.getByRole('button', { name: /proceed/i }).click();
    await page.waitForTimeout(2_000);

    await expect(page.locator('main')).toBeVisible();
    await expectNoVisibleErrors(page);
  });

  test('selecting a specific year shows semester dropdown', async ({ page }) => {
    await navigateTo(page, ROUTE);
    await page.waitForTimeout(3_000);

    const yearSelect = page.locator('select[aria-label="Programme Year"]');
    const options = await yearSelect.locator('option').allTextContents();

    if (options.length > 1) {
      await yearSelect.selectOption({ index: 1 });
      await page.waitForTimeout(500);

      const semSelect = page.locator('select[aria-label="Semester"]');
      await expect(semSelect).toBeVisible({ timeout: 3_000 });
    }
    await expectNoVisibleErrors(page);
  });

  test('selecting specific year + semester renders filtered view', async ({ page }) => {
    await navigateTo(page, ROUTE);
    await page.waitForTimeout(3_000);

    const yearSelect = page.locator('select[aria-label="Programme Year"]');
    const options = await yearSelect.locator('option').allTextContents();

    if (options.length > 1) {
      await yearSelect.selectOption({ index: 1 });
      await page.waitForTimeout(500);

      const semSelect = page.locator('select[aria-label="Semester"]');
      if (await semSelect.isVisible()) {
        const semOptions = await semSelect.locator('option').allTextContents();
        if (semOptions.length > 1) {
          await semSelect.selectOption({ index: 1 });
        }
      }
    }

    await page.getByRole('button', { name: /proceed/i }).click();
    await page.waitForTimeout(2_000);

    await expect(page.locator('main')).toBeVisible();
    await expectNoVisibleErrors(page);
  });

  test('Save Copy button appears after results load', async ({ page }) => {
    await navigateTo(page, ROUTE);
    await page.waitForTimeout(3_000);

    await page.getByRole('button', { name: /proceed/i }).click();
    await page.waitForTimeout(2_000);

    const mainText = await page.locator('main').textContent();
    if (mainText && (mainText.includes('Programme Year') || mainText.includes('Semester'))) {
      const saveBtn = page.getByRole('button', { name: /save copy/i });
      await expect(saveBtn).toBeVisible({ timeout: 3_000 });
    }
    await expectNoVisibleErrors(page);
  });
});

test.describe('Student View Result — access control', () => {
  test('admin is redirected away from /view-result', async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await login(page, 'admin');

    await navigateTo(page, ROUTE);
    await page.waitForTimeout(2_000);

    const mainText = await page.locator('main').textContent({ timeout: 5_000 }).catch(() => '');
    const isOnViewResultPage = mainText!.toLowerCase().includes('my results')
      && mainText!.toLowerCase().includes('programme year');

    expect(isOnViewResultPage).toBe(false);
  });
});
