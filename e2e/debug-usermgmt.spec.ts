import { test } from '@playwright/test';
import { login, navigateTo, clearPWACache, setupAppCheckDebug } from './helpers';

test('debug: admin user management page', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', err => errors.push(`PAGE ERROR: ${err.message}`));

  await setupAppCheckDebug(page);
  await page.goto('/');
  await clearPWACache(page);
  await login(page, 'admin');
  await navigateTo(page, '#/admin/users');
  await page.waitForTimeout(8000);

  const mainText = await page.locator('main').textContent();
  console.log('=== PAGE TEXT (first 1200) ===');
  console.log(mainText?.substring(0, 1200));

  // Check for buttons
  const buttons = await page.evaluate(() =>
    Array.from(document.querySelectorAll('main button')).map(b => b.textContent?.trim()).filter(t => t && t.length < 60)
  );
  console.log('=== BUTTONS ===', JSON.stringify(buttons));

  // Check for table rows (users listed)
  const tableRows = await page.evaluate(() => document.querySelectorAll('main table tbody tr, main [role="row"]').length);
  console.log('=== TABLE ROWS ===', tableRows);

  // Check for error boundary
  const hasError = mainText?.includes('Something went wrong');
  console.log('=== ERROR BOUNDARY ===', hasError);

  console.log('=== ERRORS ===');
  for (const e of errors.filter(e => !e.includes('favicon') && !e.includes('appcheck') && !e.includes('RevenueWidget'))) {
    console.log(e);
  }
});
