import { test, expect } from '@playwright/test';
import {
  login, navigateTo, clearPWACache, setupAppCheckDebug,
  expectMainContent, expectNoVisibleErrors,
} from './helpers';

test.describe('Student flows', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'student');
  });

  // ── Course registration ──────────────────────────────────────────────────

  test('course registration page loads', async ({ page }) => {
    await navigateTo(page, '#/courses');
    await expectMainContent(page, 'Course');
    await expectNoVisibleErrors(page);
  });

  test('course registration shows available courses', async ({ page }) => {
    await navigateTo(page, '#/courses');
    await page.waitForTimeout(3_000);
    const mainText = await page.locator('main').textContent();
    // Should show some course-related content
    expect(mainText!.length).toBeGreaterThan(50);
    await expectNoVisibleErrors(page);
  });

  // ── Results page ─────────────────────────────────────────────────────────

  test('results page shows semester results', async ({ page }) => {
    await navigateTo(page, '#/results');
    await page.waitForTimeout(3_000);
    await expectMainContent(page, 'Result');
    await expectNoVisibleErrors(page);
  });

  // ── Profile ──────────────────────────────────────────────────────────────

  test('profile page loads with student info', async ({ page }) => {
    await navigateTo(page, '#/profile');
    await expectMainContent(page, 'Profile');
    const mainText = await page.locator('main').textContent();
    // Should show student name or ID
    expect(mainText).toMatch(/Alex|S1001|Student/i);
    await expectNoVisibleErrors(page);
  });

  // ── Announcements ────────────────────────────────────────────────────────

  test('announcements page loads', async ({ page }) => {
    await navigateTo(page, '#/announcements');
    await expectMainContent(page, 'Notice Board');
    await expectNoVisibleErrors(page);
  });

  // ── Transcript requests ──────────────────────────────────────────────────

  test('service requests page loads', async ({ page }) => {
    await navigateTo(page, '#/requests');
    await expectMainContent(page, 'Request');
    await expectNoVisibleErrors(page);
  });

  // ── Payments ─────────────────────────────────────────────────────────────

  test('payments page loads', async ({ page }) => {
    await navigateTo(page, '#/payments');
    await expectMainContent(page, 'Payment');
    await expectNoVisibleErrors(page);
  });

  // ── Clinical dashboard ───────────────────────────────────────────────────

  test('clinical dashboard loads without errors', async ({ page }) => {
    await navigateTo(page, '#/clinical/dashboard');
    await expectMainContent(page, 'Clinical');
    await expectNoVisibleErrors(page);
  });

  // ── Skills logbook ───────────────────────────────────────────────────────

  test('skills logbook loads', async ({ page }) => {
    await navigateTo(page, '#/clinical/skills');
    await expectMainContent(page, 'Skill');
    await expectNoVisibleErrors(page);
  });

  // ── Tutor evaluation ────────────────────────────────────────────────────

  test('tutor evaluation page loads', async ({ page }) => {
    await navigateTo(page, '#/evaluation');
    await page.waitForTimeout(3_000);
    const mainText = await page.locator('main').textContent();
    // Should load evaluation content (or "no evaluations" message)
    expect(mainText!.length).toBeGreaterThan(20);
    await expectNoVisibleErrors(page);
  });

  // ── GPA Predictor ────────────────────────────────────────────────────────

  test('GPA predictor page loads', async ({ page }) => {
    await navigateTo(page, '#/gpa-predictor');
    await expectMainContent(page, 'GPA');
    await expectNoVisibleErrors(page);
  });

  // ── Degree audit ─────────────────────────────────────────────────────────

  test('degree audit page loads', async ({ page }) => {
    await navigateTo(page, '#/degree-audit');
    await expectMainContent(page, 'Degree');
    await expectNoVisibleErrors(page);
  });

  // ── Timetable ────────────────────────────────────────────────────────────

  test('timetable page loads', async ({ page }) => {
    await navigateTo(page, '#/timetable');
    await expectMainContent(page, 'Timetable');
    await expectNoVisibleErrors(page);
  });

  // ── Clinical portal ───────────────────────────────────────────────────────

  test('clinical portal page loads', async ({ page }) => {
    await navigateTo(page, '#/clinical/portal');
    await page.waitForTimeout(3_000);
    const mainText = await page.locator('main').textContent();
    expect(mainText!.length).toBeGreaterThan(20);
    await expectNoVisibleErrors(page);
  });

  // ── Exam schedule ────────────────────────────────────────────────────────

  test('exam schedule page loads', async ({ page }) => {
    await navigateTo(page, '#/exam-timetable');
    await page.waitForTimeout(3_000);
    const mainText = await page.locator('main').textContent();
    expect(mainText!.length).toBeGreaterThan(20);
    await expectNoVisibleErrors(page);
  });

  // ── Calendar ─────────────────────────────────────────────────────────────

  test('calendar page loads with month grid', async ({ page }) => {
    await navigateTo(page, '#/calendar');
    await expectMainContent(page, 'Calendar');
    // Verify month navigation exists
    const hasNavButtons = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('main button'));
      return buttons.length >= 2; // prev/next month buttons
    });
    expect(hasNavButtons).toBe(true);
    await expectNoVisibleErrors(page);
  });

  // ── Second student (Maria) ───────────────────────────────────────────────

  test('second student (Maria) can login and view results', async ({ page }) => {
    // Sign out Alex first, then login as Maria
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button'))
        .find(b => b.textContent?.includes('Sign Out'));
      btn?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(2_000);

    await login(page, 'student2');
    await navigateTo(page, '#/results');
    await expectMainContent(page, 'Result');
    await expectNoVisibleErrors(page);
  });
});
