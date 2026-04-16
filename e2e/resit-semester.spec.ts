import { test, expect } from '@playwright/test';
import {
  login, navigateTo, clearPWACache, setupAppCheckDebug, expectNoVisibleErrors,
  clickButton,
} from './helpers';

test.describe('Resit Semester Management (Phase 6)', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'admin');
  });

  test('admin sees Semesters tab on Academic Setup page', async ({ page }) => {
    await navigateTo(page, '#/academic-setup');
    await page.waitForTimeout(2_000);

    const semTab = page.getByRole('button', { name: /semesters/i });
    await expect(semTab).toBeVisible();
    await expectNoVisibleErrors(page);
  });

  test('Semesters tab shows create form with REGULAR/RESIT radio buttons', async ({ page }) => {
    await navigateTo(page, '#/academic-setup');
    await page.waitForTimeout(2_000);

    await clickButton(page, 'Semesters');
    await page.waitForTimeout(1_500);

    await expect(page.getByText('New Semester')).toBeVisible();
    // REGULAR radio should be checked by default
    const regularRadio = page.locator('input[type="radio"][value="REGULAR"]');
    await expect(regularRadio).toBeChecked();
    // RESIT radio should exist
    const resitRadio = page.locator('input[type="radio"][value="RESIT"]');
    await expect(resitRadio).toBeVisible();
    await expectNoVisibleErrors(page);
  });

  test('selecting RESIT type shows amber info notice', async ({ page }) => {
    await navigateTo(page, '#/academic-setup');
    await page.waitForTimeout(2_000);

    await clickButton(page, 'Semesters');
    await page.waitForTimeout(1_500);

    await page.evaluate(() => {
      const radio = document.querySelector('input[type="radio"][value="RESIT"]') as HTMLInputElement | null;
      if (radio) radio.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(500);

    // Amber warning notice should appear
    await expect(page.getByText(/RESIT semesters only allow students/i)).toBeVisible();
    await expectNoVisibleErrors(page);
  });

  test('Semesters tab shows Existing Semesters section', async ({ page }) => {
    await navigateTo(page, '#/academic-setup');
    await page.waitForTimeout(2_000);

    await clickButton(page, 'Semesters');
    await page.waitForTimeout(2_000);

    await expect(page.getByText('Existing Semesters')).toBeVisible();
    await expectNoVisibleErrors(page);
  });

  test('Create Semester button is present and requires session + label', async ({ page }) => {
    await navigateTo(page, '#/academic-setup');
    await page.waitForTimeout(2_000);

    await clickButton(page, 'Semesters');
    await page.waitForTimeout(1_500);

    // Create Semester button should exist
    await expect(page.getByText('Create Semester')).toBeVisible();

    // Clicking without filling required fields shows validation error
    await clickButton(page, 'Create Semester');
    await page.waitForTimeout(500);
    await expect(page.getByText(/session id and label are required/i)).toBeVisible();
    await expectNoVisibleErrors(page);
  });
});

test.describe('Resit — student redirect', () => {
  test('student cannot access Academic Setup (redirected)', async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'student');

    await navigateTo(page, '#/academic-setup');
    await page.waitForTimeout(2_000);

    // Should not see the Academic Setup content — redirected to dashboard
    const mainText = await page.locator('main').textContent();
    expect(mainText).not.toMatch(/Academic Setup/i);
  });
});
