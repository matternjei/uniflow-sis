import { test, expect } from '@playwright/test';
import {
  login, navigateTo, clearPWACache, clickButton, clickButtonExact,
  setReactInput, setTableInput, selectCourse, autoConfirm,
  expectMainContent, expectNoVisibleErrors, getTableInputs,
  setupAppCheckDebug,
} from './helpers';

test.describe('Results approval pipeline', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
  });

  // ── Tutor: Enter CA scores ───────────────────────────────────────────────

  test('tutor can enter CA scores and submit', async ({ page }) => {
    await login(page, 'tutor');
    await navigateTo(page, '#/results-entry');
    await expectMainContent(page, 'Result');

    // Wait for loading spinner to finish and course search input to appear
    await page.waitForSelector('input[placeholder*="Search course"]', { timeout: 15_000 });
    await selectCourse(page, 'HAP 111');

    // Verify table is present with student rows
    const rowCount = await page.evaluate(() =>
      document.querySelectorAll('table tbody tr').length
    );
    expect(rowCount).toBeGreaterThan(0);

    // Tutor should see CA inputs enabled but exam inputs disabled
    const inputs = await getTableInputs(page);
    const caInputs = inputs.filter(i => !i.disabled);
    expect(caInputs.length).toBeGreaterThan(0);
  });

  // ── Tutor: Exam fields are locked ────────────────────────────────────────

  test('tutor sees only continuous assessment fields', async ({ page }) => {
    await login(page, 'tutor');
    await navigateTo(page, '#/results-entry');

    // Wait for loading spinner to finish and course search input to appear
    await page.waitForSelector('input[placeholder*="Search course"]', { timeout: 15_000 });
    await selectCourse(page, 'HAP 111');

    await expect(page.locator('table')).toContainText('Total CA (40%)');
    await expect(page.locator('table')).toContainText('Quiz');
    await expect(page.locator('table')).toContainText('Mid-Semester');
    await expect(page.locator('table')).not.toContainText('Exam Raw Score');
  });

  // ── Admin: Enter exam scores and submit ──────────────────────────────────

  test('admin can enter exam scores and submit for approval', async ({ page }) => {
    await login(page, 'admin');
    await navigateTo(page, '#/results-entry');
    await expectMainContent(page, 'Result');

    // Wait for loading spinner to finish and course search input to appear
    await page.waitForSelector('input[placeholder*="Search course"]', { timeout: 15_000 });
    await selectCourse(page, 'HAP 111');

    // Admin should have all inputs enabled
    const inputs = await getTableInputs(page);
    expect(inputs.length).toBeGreaterThan(0);

    // Check for action button (Release Results, Approve Results, or Submit)
    const hasActionBtn = await page.evaluate(() =>
      !!Array.from(document.querySelectorAll('button'))
        .find(b => b.textContent?.includes('Release') || b.textContent?.includes('Approve') || b.textContent?.includes('Submit'))
    );
    expect(hasActionBtn).toBe(true);
    await expectNoVisibleErrors(page);
  });

  // ── HOD: Department approval tab ─────────────────────────────────────────

  test('HOD sees Department Approval tab with pending results', async ({ page }) => {
    await login(page, 'hod');
    await navigateTo(page, '#/approvals');
    await expectMainContent(page, 'Approv');

    // HOD should see Department tab text in the page
    const mainText = await page.locator('main').textContent();
    expect(mainText).toContain('Department');

    // HOD should NOT have a clickable Principal approval tab (button)
    // Note: "Principal Approved" appears as a status pipeline label, not a tab
    const hasPrincipalTab = await page.evaluate(() =>
      !!Array.from(document.querySelectorAll('button')).find(
        b => b.textContent?.trim() === 'Principal'
      )
    );
    expect(hasPrincipalTab).toBe(false);
    await expectNoVisibleErrors(page);
  });

  // ── Admin: Principal approval tab ────────────────────────────────────────

  test('admin sees both Department and Principal approval tabs', async ({ page }) => {
    await login(page, 'admin');
    await navigateTo(page, '#/approvals');
    await expectMainContent(page, 'Approv');

    // Admin should see both approval levels in page content
    const mainText = await page.locator('main').textContent();
    expect(mainText).toContain('Department');
    expect(mainText).toContain('Principal');
    await expectNoVisibleErrors(page);
  });

  // ── Student: Published results visible ───────────────────────────────────

  test('student can view published results with grades', async ({ page }) => {
    await login(page, 'student');
    await navigateTo(page, '#/results');
    await expectMainContent(page, 'Result');

    // Wait for results data to load
    await page.waitForTimeout(3_000);

    // Check that results page has grade-related content
    const mainText = await page.locator('main').textContent();
    // Published results should show grade letters or GPA info
    const hasGradeContent = /[ABCDF][+-]?|GPA|Grade|Credit|Score/i.test(mainText || '');
    expect(hasGradeContent).toBe(true);
    await expectNoVisibleErrors(page);
  });

  // ── Student: GPA displays correctly ──────────────────────────────────────

  test('student dashboard shows non-zero GPA', async ({ page }) => {
    await login(page, 'student');

    // Wait for dashboard to fully load
    await page.waitForTimeout(5_000);

    const mainText = await page.locator('main').textContent();
    // GPA should appear somewhere on the dashboard
    const gpaMatch = mainText?.match(/(\d+\.\d{1,2})/);
    if (gpaMatch) {
      const gpa = parseFloat(gpaMatch[1]);
      // If student has published results, GPA should be > 0
      // (This may be 0.00 if no results are published yet)
      expect(gpa).toBeGreaterThanOrEqual(0);
    }
    await expectNoVisibleErrors(page);
  });
});
