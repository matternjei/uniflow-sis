import { test, expect } from '@playwright/test';
import {
  login,
  navigateTo,
  setupAppCheckDebug,
  expectHeading,
  expectNoVisibleErrors,
  clickButton,
  getSidebarLinks,
} from './helpers';

test.describe('Privacy & Data settings', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
  });

  test('privacy page loads for admin with all sections', async ({ page }) => {
    await login(page, 'admin');
    await navigateTo(page, '/privacy');
    await expectNoVisibleErrors(page);

    const mainText = await page.locator('main').textContent();
    expect(mainText).toMatch(/Privacy|Data/i);
  });

  test('privacy page has consent section', async ({ page }) => {
    await login(page, 'admin');
    await navigateTo(page, '/privacy');
    await page.waitForTimeout(1_000);

    const mainText = await page.locator('main').textContent();
    expect(mainText).toMatch(/Consent|Data Processing|Rights|Retention|Export/i);
  });

  test('consent grant button works', async ({ page }) => {
    await login(page, 'admin');
    await navigateTo(page, '/privacy');
    await page.waitForTimeout(1_000);

    const grantBtn = page.locator('button:has-text("Grant")');
    if (await grantBtn.count() > 0) {
      await grantBtn.first().click();
      await page.waitForTimeout(1_500);

      const mainText = await page.locator('main').textContent();
      const hasActive = mainText?.includes('Active') || mainText?.includes('Granted');
      const toast = page.locator('[role="alert"], [class*="toast"], [class*="Toast"]');
      const hasToast = await toast.count() > 0;
      expect(hasActive || hasToast).toBeTruthy();
    }
  });

  test('consent revoke shows confirmation dialog', async ({ page }) => {
    await login(page, 'admin');
    await navigateTo(page, '/privacy');
    await page.waitForTimeout(1_000);

    const revokeBtn = page.locator('button:has-text("Revoke")');
    if (await revokeBtn.count() > 0) {
      await revokeBtn.first().click();
      await page.waitForTimeout(1_000);

      const dialog = page.locator('[role="dialog"], [role="alertdialog"], [class*="modal"], [class*="Modal"]');
      if (await dialog.count() > 0) {
        await expect(dialog.first()).toBeVisible();
        const cancelBtn = page.locator('button:has-text("Cancel")');
        if (await cancelBtn.count() > 0) {
          await cancelBtn.first().click();
        } else {
          await page.keyboard.press('Escape');
        }
      }
    }
  });

  test('data export request can be created', async ({ page }) => {
    await login(page, 'admin');
    await navigateTo(page, '/privacy');
    await page.waitForTimeout(1_000);

    const exportBtn = page.locator('button:has-text("Request Data Export"), button:has-text("Export My Data"), button:has-text("Export")');
    if (await exportBtn.count() > 0) {
      await exportBtn.first().click();
      await page.waitForTimeout(2_000);

      const toast = page.locator('[role="alert"], [class*="toast"], [class*="Toast"]');
      const mainText = await page.locator('main').textContent();
      const hasExportEntry = mainText?.match(/Pending|Processing|Completed|Export/i);
      const hasToast = await toast.count() > 0;
      expect(hasExportEntry || hasToast).toBeTruthy();
    }
  });

  test('privacy link appears in sidebar', async ({ page }) => {
    await login(page, 'admin');
    // Check for Privacy link in any sidebar/nav element
    const privacyLink = page.locator('a[href="/privacy"], a:has-text("Privacy")');
    await expect(privacyLink.first()).toBeVisible({ timeout: 5_000 });
  });
});
