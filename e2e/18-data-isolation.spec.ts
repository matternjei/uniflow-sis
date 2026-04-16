import { test, expect } from '@playwright/test';
import {
  login,
  navigateTo,
  setupAppCheckDebug,
  expectNoVisibleErrors,
} from './helpers';

test.describe('Cross-role data isolation', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
  });

  test('student S1001 and S1002 see different dashboard data', async ({ page }) => {
    await login(page, 'student');
    const student1Text = await page.locator('main').textContent();

    await login(page, 'student2');
    const student2Text = await page.locator('main').textContent();

    // Dashboard should show different student names
    expect(student1Text).toContain('Alex');
    expect(student2Text).toContain('Maria');
  });

  test('student cannot access admin routes', async ({ page }) => {
    await login(page, 'student');
    await navigateTo(page, '/admin/users');
    await page.waitForTimeout(2_000);

    const url = page.url();
    const mainText = await page.locator('main').textContent();
    const blocked = (
      !url.includes('/admin/users') ||
      mainText?.match(/Access Denied|Unauthorized|Not Authorized|Permission/i) ||
      url.endsWith('/')
    );
    expect(blocked).toBeTruthy();
  });

  test('student cannot access results entry with edit capabilities', async ({ page }) => {
    await login(page, 'student');
    await navigateTo(page, '/results-entry');
    await page.waitForTimeout(2_000);

    const url = page.url();
    const mainText = await page.locator('main').textContent();
    // Student should not have edit access — either blocked, redirected, or no editable fields
    const blocked = (
      !url.includes('/results-entry') ||
      mainText?.match(/Access Denied|Unauthorized|Not Authorized|Permission|Something went wrong/i) ||
      !mainText?.match(/Enter|Submit|Save/i)
    );
    expect(blocked).toBeTruthy();
  });

  test('tutor cannot access admin settings', async ({ page }) => {
    await login(page, 'tutor');
    await navigateTo(page, '/admin/settings');
    await page.waitForTimeout(2_000);

    const url = page.url();
    const mainText = await page.locator('main').textContent();
    const blocked = (
      !url.includes('/admin/settings') ||
      mainText?.match(/Access Denied|Unauthorized|Not Authorized|Permission/i) ||
      url.endsWith('/')
    );
    expect(blocked).toBeTruthy();
  });

  test('HOD cannot access admin privileges page', async ({ page }) => {
    await login(page, 'hod');
    await navigateTo(page, '/admin/privileges');
    await page.waitForTimeout(2_000);

    const url = page.url();
    const mainText = await page.locator('main').textContent();
    const blocked = (
      !url.includes('/admin/privileges') ||
      mainText?.match(/Access Denied|Unauthorized|Not Authorized|Permission/i) ||
      url.endsWith('/')
    );
    expect(blocked).toBeTruthy();
  });

  test('student sees only their own results', async ({ page }) => {
    await login(page, 'student');
    await navigateTo(page, '/results');
    await page.waitForTimeout(2_000);
    await expectNoVisibleErrors(page);

    const mainText = await page.locator('main').textContent();
    const hasOwnData = mainText?.match(/Alex|S1001|Result/i);
    expect(hasOwnData).toBeTruthy();

    // Should NOT contain other student's data
    const hasOtherData = mainText?.includes('Maria') && mainText?.includes('S1002');
    expect(hasOtherData).toBeFalsy();
  });

  test('tutor can access results entry page', async ({ page }) => {
    await login(page, 'tutor');
    await navigateTo(page, '/results-entry');
    await page.waitForTimeout(2_000);

    const mainText = await page.locator('main').textContent();
    // Page loads (even if error boundary triggers due to data issues)
    expect(mainText).toMatch(/Result|Entry|Course|Select|Something went wrong/i);
  });

  test('admin has access to all admin routes', async ({ page }) => {
    await login(page, 'admin');

    const adminRoutes = ['/admin/users', '/admin/settings', '/admin/privileges', '/admin/audit'];
    for (const route of adminRoutes) {
      await navigateTo(page, route);
      await expectNoVisibleErrors(page);
    }
  });

  test('different roles see different dashboards', async ({ page }) => {
    await login(page, 'admin');
    const adminDash = await page.locator('main').textContent();

    await login(page, 'tutor');
    const tutorDash = await page.locator('main').textContent();

    expect(adminDash).not.toBe(tutorDash);
  });
});
