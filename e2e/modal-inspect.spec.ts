import { test } from '@playwright/test';
import { ACCOUNTS, setReactInput } from './helpers';

const BASE = 'https://gen-lang-client-0681402585.web.app';

async function loginAsAdmin(page: any) {
  await page.goto(`${BASE}/login`);
  await page.waitForTimeout(2000);
  await setReactInput(page, 'input[type="text"]', ACCOUNTS.admin.id);
  await page.waitForTimeout(300);
  await setReactInput(page, 'input[type="password"]', ACCOUNTS.admin.password);
  await page.waitForTimeout(300);
  await page.click('button[type="submit"]');
  await page.waitForTimeout(5000);
}

test.describe('Modal positioning verification', () => {
  test('User Management edit modal', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await loginAsAdmin(page);

    // Navigate via hash change (preserves auth)
    await page.evaluate(() => { window.history.pushState({}, '', '/admin/users'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await page.waitForTimeout(4000);
    await page.screenshot({ path: '/tmp/modal-screenshots/v2-01-users-page.png' });

    // Click edit button
    const editBtn = page.locator('button[title="Edit"]').first();
    if (await editBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await editBtn.click();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: '/tmp/modal-screenshots/v2-02-edit-modal.png' });
    } else {
      // Try any clickable icon button
      const iconBtn = page.locator('button i.fa-pen').first();
      if (await iconBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await iconBtn.click();
        await page.waitForTimeout(1500);
        await page.screenshot({ path: '/tmp/modal-screenshots/v2-02-edit-modal.png' });
      } else {
        await page.screenshot({ path: '/tmp/modal-screenshots/v2-02-no-edit-found.png' });
      }
    }
  });

  test('User Management edit modal - mobile', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await loginAsAdmin(page);
    await page.evaluate(() => { window.history.pushState({}, '', '/admin/users'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await page.waitForTimeout(4000);

    const editBtn = page.locator('button[title="Edit"], button:has(i.fa-pen)').first();
    if (await editBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await editBtn.click();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: '/tmp/modal-screenshots/v2-03-edit-modal-mobile.png' });
    } else {
      await page.screenshot({ path: '/tmp/modal-screenshots/v2-03-users-mobile.png' });
    }
  });

  test('Profile password modal', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await loginAsAdmin(page);
    await page.evaluate(() => { window.history.pushState({}, '', '/profile'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await page.waitForTimeout(4000);
    await page.screenshot({ path: '/tmp/modal-screenshots/v2-04-profile.png' });

    // Look for Change Password button/link
    const pwBtn = page.locator('button:has-text("Change Password"), button[title="Change Password"], [title="Change Password"]').first();
    if (await pwBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await pwBtn.click();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: '/tmp/modal-screenshots/v2-05-pw-modal.png' });
    } else {
      await page.screenshot({ path: '/tmp/modal-screenshots/v2-05-no-pw-btn.png' });
    }
  });

  test('Student Directory navigates to profile page', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await loginAsAdmin(page);
    await page.evaluate(() => { window.history.pushState({}, '', '/student-directory'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await page.waitForTimeout(4000);
    await page.screenshot({ path: '/tmp/modal-screenshots/v2-06-directory.png' });

    // Click on a student card to navigate to profile page
    const card = page.locator('.cursor-pointer').first();
    if (await card.isVisible({ timeout: 5000 }).catch(() => false)) {
      await card.click();
      await page.waitForTimeout(3000);
      await page.screenshot({ path: '/tmp/modal-screenshots/v2-07-student-profile.png' });
    } else {
      await page.screenshot({ path: '/tmp/modal-screenshots/v2-07-no-cards.png' });
    }
  });
});
