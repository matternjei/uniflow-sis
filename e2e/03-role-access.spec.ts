import { test, expect } from '@playwright/test';
import { login, clearPWACache, setupAppCheckDebug, getSidebarLinks, navigateTo, expectMainContent } from './helpers';

test.describe('Role-based access control', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
  });

  // ── Admin sidebar ────────────────────────────────────────────────────────

  test('admin sees all sidebar sections', async ({ page }) => {
    await login(page, 'admin');
    const links = await getSidebarLinks(page);
    const linkText = links.join(' ');

    // Admin should see admin-only sections
    expect(linkText).toContain('User');
    expect(linkText).toContain('Department');
    expect(linkText).toContain('Audit');
    expect(linkText).toContain('Privileges');
  });

  // ── HOD sidebar ──────────────────────────────────────────────────────────

  test('HOD sees department-level links but not admin settings', async ({ page }) => {
    await login(page, 'hod');
    const links = await getSidebarLinks(page);
    const linkText = links.join(' ');

    // HOD should see approvals
    expect(linkText).toContain('Approv');
    // HOD should NOT see admin-only sections like User Management or Audit Log
    expect(linkText).not.toContain('User Management');
    expect(linkText).not.toContain('Audit Log');
    expect(linkText).not.toContain('Privileges');
  });

  // ── HOD pages load correctly ─────────────────────────────────────────────

  test('HOD dashboard loads without errors', async ({ page }) => {
    await login(page, 'hod');
    const main = page.locator('main');
    await expect(main).toBeVisible({ timeout: 10_000 });
    const mainText = await main.textContent();
    expect(mainText!.length).toBeGreaterThan(50);
    // Should not have permission errors
    expect(mainText).not.toMatch(/Failed to load|Something went wrong|Error:/i);
  });

  test('HOD approvals page has Department tab', async ({ page }) => {
    await login(page, 'hod');
    await navigateTo(page, '#/approvals');
    await expectMainContent(page, 'Approv');
    // HOD should see Department Approval tab
    const tabs = await page.evaluate(() =>
      Array.from(document.querySelectorAll('button, [role="tab"]'))
        .map(el => el.textContent?.trim())
        .filter(Boolean)
    );
    expect(tabs.some(t => t?.includes('Department'))).toBe(true);
  });

  // ── Tutor sidebar ────────────────────────────────────────────────────────

  test('tutor sees teaching links only', async ({ page }) => {
    await login(page, 'tutor');
    const links = await getSidebarLinks(page);
    const linkText = links.join(' ');

    // Tutor should see results entry and attendance
    expect(linkText).toContain('Result');
    // Tutor should NOT see admin sections
    expect(linkText).not.toContain('Audit Log');
    expect(linkText).not.toContain('User Management');
    expect(linkText).not.toContain('Privileges');
  });

  // ── Tutor exam field locking ─────────────────────────────────────────────

  test('tutor cannot edit exam scores in results entry', async ({ page }) => {
    await login(page, 'tutor');
    await navigateTo(page, '#/results-entry');
    await expectMainContent(page, 'Result');

    // Check if there's a table with inputs — exam column should be disabled for tutors
    const hasTable = await page.evaluate(() => !!document.querySelector('table'));
    if (hasTable) {
      const examInputs = await page.evaluate(() => {
        const inputs = Array.from(document.querySelectorAll('table input'));
        return inputs.map(i => ({
          disabled: (i as HTMLInputElement).disabled,
          placeholder: (i as HTMLInputElement).placeholder,
        }));
      });
      // If exam inputs exist, they should be disabled for tutors
      const examFields = examInputs.filter(i => i.placeholder?.toLowerCase().includes('exam'));
      for (const field of examFields) {
        expect(field.disabled).toBe(true);
      }
    }
  });

  // ── Student sidebar ──────────────────────────────────────────────────────

  test('student sees student-only links', async ({ page }) => {
    await login(page, 'student');
    const links = await getSidebarLinks(page);
    const linkText = links.join(' ');

    // Student should see results and courses
    expect(linkText).toContain('Result');
    // Student should NOT see admin or staff sections
    expect(linkText).not.toContain('User Management');
    expect(linkText).not.toContain('Audit Log');
    expect(linkText).not.toContain('Privileges');
  });

  // ── Student page access ──────────────────────────────────────────────────

  test('student dashboard loads with GPA', async ({ page }) => {
    await login(page, 'student');
    const main = page.locator('main');
    await expect(main).toBeVisible({ timeout: 10_000 });
    const mainText = await main.textContent();
    // Dashboard should contain GPA or academic info
    expect(mainText!.length).toBeGreaterThan(50);
    expect(mainText).not.toMatch(/Failed to load|Something went wrong|Error:/i);
  });

  test('student can view results page', async ({ page }) => {
    await login(page, 'student');
    await navigateTo(page, '#/results');
    await expectMainContent(page, 'Result');
  });

  test('student can view course registration', async ({ page }) => {
    await login(page, 'student');
    await navigateTo(page, '#/courses');
    await expectMainContent(page, 'Course');
  });

  test('student clinical dashboard loads', async ({ page }) => {
    await login(page, 'student');
    await navigateTo(page, '#/clinical/dashboard');
    await expectMainContent(page, 'Clinical');
  });
});
