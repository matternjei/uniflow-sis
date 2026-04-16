import { test, expect } from '@playwright/test';
import { login, navigateTo, clearPWACache, setupAppCheckDebug, setReactInput } from '../helpers';

test.describe('Visual: Privileges page', () => {
  test.setTimeout(180_000);

  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'admin');
    await page.waitForTimeout(5_000);
  });

  /** Navigate to privileges and wait for full data load. */
  async function gotoPrivileges(page: import('@playwright/test').Page) {
    await navigateTo(page, '#/admin/privileges');
    await page.waitForFunction(
      () => {
        const main = document.querySelector('main');
        if (!main) return false;
        const text = main.textContent || '';
        return text.includes('Privileges') && !text.includes('Loading...');
      },
      { timeout: 30_000 },
    );
    await page.waitForTimeout(3_000);
  }

  /** Freeze all animations/transitions before screenshot. */
  async function freezeAnimations(page: import('@playwright/test').Page) {
    await page.addStyleTag({
      content: '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }',
    });
    await page.waitForTimeout(1_000);
  }

  /** Click the first non-admin staff user in the list. */
  async function selectFirstStaffUser(page: import('@playwright/test').Page) {
    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      for (const btn of btns) {
        const text = btn.textContent || '';
        if ((text.includes('HOD') || text.includes('TUTOR')) && !text.includes('ADMIN')) {
          btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
          return;
        }
      }
      throw new Error('No staff user found');
    });
    await page.waitForFunction(
      () => {
        const main = document.querySelector('main');
        return main?.textContent?.includes('permissions active');
      },
      { timeout: 15_000 },
    );
    await page.waitForTimeout(2_000);
  }

  // ── Baseline 1: Empty state (no user selected) ────────────────────────────

  test('privileges-empty-state', async ({ page }) => {
    await gotoPrivileges(page);
    await freezeAnimations(page);
    await expect(page).toHaveScreenshot('privileges-empty-state.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.01,
      timeout: 30_000,
    });
  });

  // ── Baseline 2: User selected, permission tree visible ────────────────────

  test('privileges-user-selected', async ({ page }) => {
    await gotoPrivileges(page);
    await selectFirstStaffUser(page);
    await freezeAnimations(page);
    await expect(page).toHaveScreenshot('privileges-user-selected.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.01,
      timeout: 30_000,
    });
  });

  // ── Baseline 3: Module expanded showing individual permissions ────────────

  test('privileges-module-expanded', async ({ page }) => {
    await gotoPrivileges(page);
    await selectFirstStaffUser(page);
    // Expand first module
    await page.evaluate(() => {
      const headers = document.querySelectorAll('.lg\\:col-span-2 .cursor-pointer');
      if (headers[0]) (headers[0] as HTMLElement).click();
    });
    await page.waitForTimeout(1_000);
    await freezeAnimations(page);
    await expect(page).toHaveScreenshot('privileges-module-expanded.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.01,
      timeout: 30_000,
    });
  });

  // ── Baseline 4: Unsaved changes state ─────────────────────────────────────

  test('privileges-unsaved-changes', async ({ page }) => {
    await gotoPrivileges(page);
    await selectFirstStaffUser(page);
    // Expand first module and toggle a checkbox
    await page.evaluate(() => {
      const headers = document.querySelectorAll('.lg\\:col-span-2 .cursor-pointer');
      if (headers[0]) (headers[0] as HTMLElement).click();
    });
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      const cb = document.querySelector('.lg\\:col-span-2 label input[type="checkbox"]') as HTMLInputElement;
      if (cb) cb.click();
    });
    await page.waitForTimeout(1_000);
    await freezeAnimations(page);
    await expect(page).toHaveScreenshot('privileges-unsaved-changes.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.01,
      timeout: 30_000,
    });
  });

  // ── Baseline 5: Search filtered user list ─────────────────────────────────

  test('privileges-search-filtered', async ({ page }) => {
    await gotoPrivileges(page);
    await setReactInput(page, 'input[placeholder*="Search users"]', 'tutor');
    await page.waitForTimeout(2_000);
    await freezeAnimations(page);
    await expect(page).toHaveScreenshot('privileges-search-filtered.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.01,
      timeout: 30_000,
    });
  });

  // ── Baseline 6: Dark mode variant ─────────────────────────────────────────

  test('privileges-dark-mode', async ({ page }) => {
    await page.evaluate(() => {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    });
    await gotoPrivileges(page);
    await selectFirstStaffUser(page);
    await freezeAnimations(page);
    await expect(page).toHaveScreenshot('privileges-dark-mode.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.01,
      timeout: 30_000,
    });
  });

  // ── Baseline 7: Mobile viewport ───────────────────────────────────────────

  test('privileges-mobile', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoPrivileges(page);
    await page.waitForTimeout(2_000);
    await freezeAnimations(page);
    await expect(page).toHaveScreenshot('privileges-mobile.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.01,
      timeout: 30_000,
    });
  });

  // ── Baseline 8: Loading skeleton ──────────────────────────────────────────

  test('privileges-loading-skeleton', async ({ page }) => {
    // Navigate and capture quickly before data loads
    await page.evaluate(() => { window.history.pushState({}, '', '/admin/privileges'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await page.waitForTimeout(800);
    await freezeAnimations(page);
    await expect(page).toHaveScreenshot('privileges-loading-skeleton.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.02, // Higher tolerance for timing-sensitive skeleton
      timeout: 30_000,
    });
  });
});
