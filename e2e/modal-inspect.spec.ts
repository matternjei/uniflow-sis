import { test, expect } from '@playwright/test';
import { login, navigateTo, setupAppCheckDebug, clearPWACache } from './helpers';

test.describe('Modal positioning verification', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'admin');
  });

  test('User Management edit modal', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await navigateTo(page, '#/admin/users');

    const editBtn = page.locator('button[title="Edit"], button:has(i.fa-pen)').first();
    if (await editBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await editBtn.click();
      await expect(page.locator('[role="dialog"]').first()).toBeVisible({ timeout: 5000 });
    }
    await page.screenshot({ path: testInfo.outputPath('users-modal.png') });
  });

  test('User Management edit modal - mobile', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await navigateTo(page, '#/admin/users');

    const editBtn = page.locator('button[title="Edit"], button:has(i.fa-pen)').first();
    if (await editBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await editBtn.click();
      await expect(page.locator('[role="dialog"]').first()).toBeVisible({ timeout: 5000 });
    }
    await page.screenshot({ path: testInfo.outputPath('users-modal-mobile.png') });
  });

  test('Profile password modal', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await navigateTo(page, '#/profile');

    const pwBtn = page.locator('button:has-text("Change Password"), button[title="Change Password"], [title="Change Password"]').first();
    if (await pwBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await pwBtn.click();
      await expect(page.locator('[role="dialog"]').first()).toBeVisible({ timeout: 5000 });
    }
    await page.screenshot({ path: testInfo.outputPath('profile-password-modal.png') });
  });

  test('Student Directory navigates to profile page', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await navigateTo(page, '#/student-directory');

    const card = page.locator('main .cursor-pointer').first();
    if (await card.isVisible({ timeout: 5000 }).catch(() => false)) {
      await card.click();
      await page.waitForTimeout(3000);
    }
    await page.screenshot({ path: testInfo.outputPath('student-profile.png') });
  });
});
