import { test, expect } from '@playwright/test';
import {
  login, navigateTo, clearPWACache, setupAppCheckDebug,
  expectHeading, expectMainContent, expectNoVisibleErrors,
} from './helpers';

test.describe('Admin — All pages load', () => {
  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage();
    await page.goto('/');
    await clearPWACache(page);
    await page.close();
  });

  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await login(page, 'admin');
  });

  // ── Dashboard ────────────────────────────────────────────────────────────

  test('dashboard loads with widgets', async ({ page }) => {
    await expect(page.locator('main')).toBeVisible({ timeout: 10_000 });
    const mainText = await page.locator('main').textContent();
    // Admin dashboard should have stats/widgets
    expect(mainText!.length).toBeGreaterThan(50);
    await expectNoVisibleErrors(page);
  });

  // ── Academic pages ───────────────────────────────────────────────────────

  const academicPages = [
    { route: '#/academic-setup',   heading: 'Academic' },
    { route: '#/results-entry',    heading: 'Results' },
    { route: '#/approvals',        heading: 'Approv' },
    { route: '#/returned-results', heading: 'Return' },
    { route: '#/promotions',       heading: 'Promot' },
    { route: '#/attendance',       heading: 'Attend' },
    { route: '#/timetable',        heading: 'Timetable' },
    { route: '#/exam-timetable',   heading: 'Exam' },
    { route: '#/curriculum-map',   heading: 'Curriculum' },
  ];

  for (const { route, heading } of academicPages) {
    test(`page: ${route}`, async ({ page }) => {
      await navigateTo(page, route);
      await expectMainContent(page, heading);
      await expectNoVisibleErrors(page);
    });
  }

  // ── Student management pages ─────────────────────────────────────────────

  const studentPages = [
    { route: '#/student-directory', heading: 'Student' },
    { route: '#/courses',           heading: 'Course' },
  ];

  for (const { route, heading } of studentPages) {
    test(`page: ${route}`, async ({ page }) => {
      await navigateTo(page, route);
      await expectMainContent(page, heading);
      await expectNoVisibleErrors(page);
    });
  }

  // ── Admin section pages ──────────────────────────────────────────────────

  const adminPages = [
    { route: '#/admin/users',         heading: 'User' },
    { route: '#/admin/departments',   heading: 'Department' },
    { route: '#/admin/course-catalog', heading: 'Course' },
    { route: '#/admin/fees',          heading: 'Fee' },
    { route: '#/admin/holds',         heading: 'Hold' },
    { route: '#/admin/payments',      heading: 'Payment' },
    { route: '#/admin/requests',      heading: 'Request' },
    { route: '#/admin/notifications', heading: 'Notif' },
    { route: '#/admin/audit',         heading: 'Audit' },
    { route: '#/admin/features',      heading: 'Feature' },
    { route: '#/admin/privileges',    heading: 'Privilege' },
    { route: '#/admin/settings',      heading: 'Setting' },
  ];

  for (const { route, heading } of adminPages) {
    test(`page: ${route}`, async ({ page }) => {
      await navigateTo(page, route);
      await expectMainContent(page, heading);
      await expectNoVisibleErrors(page);
    });
  }

  // ── Reports & analytics ──────────────────────────────────────────────────

  const reportPages = [
    { route: '#/reports/results',        heading: 'Result' },
    { route: '#/reports/academic-board',  heading: 'Academic Board' },
    { route: '#/cohort-analytics',       heading: 'Cohort' },
    { route: '#/finance/report',         heading: 'Finance' },
    { route: '#/staff-analytics',        heading: 'Staff' },
    { route: '#/early-warning',          heading: 'Early Warning' },
    { route: '#/exports',               heading: 'Export' },
  ];

  for (const { route, heading } of reportPages) {
    test(`page: ${route}`, async ({ page }) => {
      await navigateTo(page, route);
      await expectMainContent(page, heading);
      await expectNoVisibleErrors(page);
    });
  }

  // ── Clinical pages ───────────────────────────────────────────────────────

  const clinicalPages = [
    { route: '#/clinical',            heading: 'Clinical' },
    { route: '#/clinical/facilities', heading: 'Facilit' },
    { route: '#/clinical/dashboard',  heading: 'Clinical' },
  ];

  for (const { route, heading } of clinicalPages) {
    test(`page: ${route}`, async ({ page }) => {
      await navigateTo(page, route);
      await expectMainContent(page, heading);
      await expectNoVisibleErrors(page);
    });
  }

  // ── Other pages ──────────────────────────────────────────────────────────

  const otherPages = [
    { route: '#/announcements',    heading: 'Announce' },
    { route: '#/clearance',        heading: 'Clearance' },
    { route: '#/graduation',       heading: 'Graduat' },
    { route: '#/nmc-management',   heading: 'NMC' },
    { route: '#/calendar',         heading: 'Calendar' },
    { route: '#/profile',          heading: 'Profile' },
    { route: '#/payments',         heading: 'Payment' },
    { route: '#/requests',         heading: 'Request' },
  ];

  for (const { route, heading } of otherPages) {
    test(`page: ${route}`, async ({ page }) => {
      await navigateTo(page, route);
      await expectMainContent(page, heading);
      await expectNoVisibleErrors(page);
    });
  }
});
