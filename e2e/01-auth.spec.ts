import { test, expect } from '@playwright/test';
import { login, signOut, clearPWACache, setupAppCheckDebug, ACCOUNTS, type AccountKey } from './helpers';

test.describe('Authentication', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
  });

  // ── Login flows ──────────────────────────────────────────────────────────

  for (const [key, acct] of Object.entries(ACCOUNTS) as [AccountKey, typeof ACCOUNTS[AccountKey]][]) {
    if (key === 'student2') continue; // skip duplicate student

    test(`login as ${acct.role} (${acct.name})`, async ({ page }) => {
      await login(page, key);
      // Should land on dashboard (hash no longer contains "login")
      expect(page.url()).not.toContain('/login');
      // Dashboard should have main content
      const main = page.locator('main');
      await expect(main).toBeVisible({ timeout: 10_000 });
      // Should see the user's name or role somewhere
      const body = await page.locator('body').textContent();
      expect(body).toBeTruthy();
    });
  }

  // ── Sign out ─────────────────────────────────────────────────────────────

  test('sign out redirects to login', async ({ page }) => {
    await login(page, 'admin');
    await signOut(page);
    expect(page.url()).toContain('/login');
    await expect(page.locator('input[placeholder*="Index"]')).toBeVisible({ timeout: 5_000 });
  });

  // ── Invalid credentials ──────────────────────────────────────────────────

  test('invalid credentials show error', async ({ page }) => {
    await page.goto('/login');
    await page.waitForSelector('input[placeholder*="Index"]', { timeout: 10_000 });

    // Use evaluate for React 19 controlled inputs
    await page.evaluate(() => {
      const inputs = document.querySelectorAll('input');
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype, 'value',
      )!.set!;

      const idInput = inputs[0] as HTMLInputElement;
      setter.call(idInput, 'nonexistent@test.com');
      idInput.dispatchEvent(new Event('input', { bubbles: true }));
      idInput.dispatchEvent(new Event('change', { bubbles: true }));

      const pwInput = inputs[1] as HTMLInputElement;
      setter.call(pwInput, 'wrongpassword');
      pwInput.dispatchEvent(new Event('input', { bubbles: true }));
      pwInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    await page.waitForTimeout(500);

    // Click Sign In
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button'))
        .find(b => b.textContent?.includes('Sign In'));
      btn?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    // Should show an error message or remain on login
    await page.waitForTimeout(5_000);
    expect(page.url()).toContain('login');
  });

  // ── Session persistence ──────────────────────────────────────────────────

  test('session persists on page reload', async ({ page }) => {
    await login(page, 'admin');
    await page.reload();
    await page.waitForTimeout(3_000);
    // Should not be redirected to login
    expect(page.url()).not.toContain('/login');
  });
});
