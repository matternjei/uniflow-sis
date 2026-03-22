import { test, expect } from '@playwright/test';
import { clearPWACache } from '../helpers';

test.describe('Visual: Login page', () => {
  test('login-page', async ({ page }) => {
    await page.goto('/#/login');
    await clearPWACache(page);
    await page.waitForSelector('input[placeholder*="Index"]', { timeout: 30_000 });
    await page.waitForTimeout(2_000);
    await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }' });
    await page.waitForTimeout(1_000);
    await expect(page).toHaveScreenshot('login-page.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.01,
      timeout: 30_000,
    });
  });
});
