import { test, expect } from '@playwright/test';
import {
  login, navigateTo, setupAppCheckDebug, expectNoVisibleErrors,
} from './helpers';

const ROUTE = '#/admin/transcript/generate';

async function waitForStudentTranscriptControls(page: import('@playwright/test').Page) {
  await page.waitForFunction(() => {
    const main = document.querySelector('main');
    const text = main?.textContent || '';
    const proceed = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => /proceed/i.test(button.textContent || ''));
    return !!main
      && !!proceed
      && !/Loading|Synchronizing/i.test(text)
      && (!proceed.disabled || /No published results|No results|evaluation|locked|unavailable|failed/i.test(text));
  }, { timeout: 30_000 });
}

test.describe('Transcript PDF — admin download', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await login(page, 'admin');
  });

  test('page loads with search form', async ({ page }) => {
    await navigateTo(page, ROUTE);
    await expect(page.locator('main')).toBeVisible({ timeout: 10_000 });

    const searchInput = page.locator('input[placeholder*="Index Number"]').or(
      page.locator('input[placeholder*="Name"]'),
    );
    await expect(searchInput.first()).toBeVisible({ timeout: 5_000 });
    await expectNoVisibleErrors(page);
  });

  test('searching invalid ID shows no results or info toast', async ({ page }) => {
    await navigateTo(page, ROUTE);
    await page.waitForTimeout(2_000);

    const searchInput = page.locator('input[placeholder*="Index"]').or(
      page.locator('input[placeholder*="Name"]'),
    ).first();
    await searchInput.fill('INVALID_STUDENT_XYZ_99999');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(2_000);

    // Should not show a transcript view — no student selected
    const mainText = await page.locator('main').textContent({ timeout: 3_000 }).catch(() => '');
    expect(mainText).not.toContain('Final CGPA');
    await expectNoVisibleErrors(page);
  });

  test('Download PDF button is disabled before a student is selected', async ({ page }) => {
    await navigateTo(page, ROUTE);
    await page.waitForTimeout(2_000);

    // Button should either not exist or be disabled while no student is selected
    const downloadBtn = page.getByRole('button', { name: /download pdf/i });
    const isVisible = await downloadBtn.isVisible().catch(() => false);
    if (isVisible) {
      const isDisabled = await downloadBtn.isDisabled();
      expect(isDisabled).toBe(true);
    }
    await expectNoVisibleErrors(page);
  });

  test('student cannot access transcript generate page', async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await login(page, 'student');

    await navigateTo(page, ROUTE);
    await page.waitForTimeout(2_000);

    // Student should be redirected — the admin transcript page should not render
    const mainText = await page.locator('main').textContent({ timeout: 5_000 }).catch(() => '');
    const isOnGeneratePage = mainText!.toLowerCase().includes('transcript management')
      && mainText!.toLowerCase().includes('search by index');
    expect(isOnGeneratePage).toBe(false);
  });

  test('admin can download official transcript PDF after selecting a student', async ({ page }) => {
    await navigateTo(page, ROUTE);

    // Search for the test student
    const searchInput = page.locator('input[placeholder*="Index Number"]').or(
      page.locator('input[placeholder*="Name"]'),
    ).first();
    await searchInput.fill('S1001');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(2_000);

    // Select the first result if any appeared
    const firstResult = page.locator('button').filter({ hasText: 'S1001' }).first();
    const hasResult = await firstResult.isVisible().catch(() => false);
    if (!hasResult) {
      test.skip();
      return;
    }
    await firstResult.click();
    await page.waitForTimeout(3_000);

    // Wait for Download PDF button to be enabled
    const downloadBtn = page.getByRole('button', { name: /download pdf/i });
    await expect(downloadBtn).toBeEnabled({ timeout: 10_000 });

    // Trigger download and capture the event
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      downloadBtn.click(),
    ]);

    expect(download.suggestedFilename()).toMatch(/^TRANSCRIPT_.*\.pdf$/);
  });
});

test.describe('Transcript PDF — student result slip download', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await login(page, 'student');
  });

  test('student can download result slip PDF from view-result page', async ({ page }) => {
    await navigateTo(page, '#/view-result');
    await waitForStudentTranscriptControls(page);

    // Click Proceed to load results
    const proceedBtn = page.getByRole('button', { name: /proceed/i });
    const canProceed = await proceedBtn.isEnabled().catch(() => false);
    if (!canProceed) {
      test.skip(true, 'No published transcript data available for result slip download.');
      return;
    }
    await proceedBtn.click();
    await page.waitForTimeout(3_000);

    // Check if Save Copy button appeared (only shows when there are results)
    const saveCopyBtn = page.getByRole('button', { name: /save copy/i });
    const hasSaveCopy = await saveCopyBtn.isVisible().catch(() => false);
    if (!hasSaveCopy) {
      test.skip();
      return;
    }

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      saveCopyBtn.click(),
    ]);

    expect(download.suggestedFilename()).toMatch(/^RESULT_SLIP_.*\.pdf$/);
  });
});
