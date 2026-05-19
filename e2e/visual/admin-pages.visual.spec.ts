import { test, expect } from '@playwright/test';
import { login, navigateTo, clearPWACache, setupAppCheckDebug } from '../helpers';

// Visual regression baselines for all Admin pages.
// First run creates baselines in e2e/visual/admin-pages.visual.spec.ts-snapshots/
// Subsequent runs compare against baselines — any pixel shift fails the test.

test.describe('Visual: Admin pages', () => {
  test.setTimeout(180_000);

  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'admin');
    // Wait for dashboard to fully settle (async widgets, charts)
    await page.waitForTimeout(5_000);
  });

  const pages: { name: string; route: string; wait?: number }[] = [
    { name: 'dashboard', route: '#/', wait: 8_000 },
    { name: 'academic-setup', route: '#/academic-setup' },
    { name: 'results-entry', route: '#/results-entry' },
    { name: 'approvals', route: '#/approvals' },
    { name: 'returned-results', route: '#/returned-results' },
    { name: 'promotions', route: '#/promotions', wait: 15_000 },
    { name: 'attendance', route: '#/attendance' },
    { name: 'timetable', route: '#/timetable' },
    { name: 'exam-timetable', route: '#/exam-timetable' },
    { name: 'curriculum-map', route: '#/curriculum-map' },
    { name: 'student-directory', route: '#/student-directory' },
    { name: 'courses', route: '#/courses' },
    { name: 'admin-users', route: '#/admin/users', wait: 8_000 },
    { name: 'admin-departments', route: '#/admin/departments' },
    { name: 'admin-course-catalog', route: '#/admin/course-catalog' },
    { name: 'admin-fees', route: '#/admin/fees' },
    { name: 'admin-holds', route: '#/admin/holds' },
    { name: 'admin-payments', route: '#/admin/payments' },
    { name: 'admin-requests', route: '#/admin/requests' },
    { name: 'admin-notifications', route: '#/admin/notifications' },
    { name: 'admin-audit', route: '#/admin/audit' },
    { name: 'admin-features', route: '#/admin/features' },
    { name: 'admin-privileges', route: '#/admin/privileges', wait: 8_000 },
    { name: 'admin-settings', route: '#/admin/settings' },
    { name: 'reports-results', route: '#/reports/results' },
    { name: 'reports-academic-board', route: '#/reports/academic-board' },
    { name: 'cohort-analytics', route: '#/cohort-analytics' },
    { name: 'finance-report', route: '#/finance/report' },
    { name: 'staff-analytics', route: '#/staff-analytics' },
    { name: 'early-warning', route: '#/early-warning' },
    { name: 'exports', route: '#/exports' },
    { name: 'clinical', route: '#/clinical' },
    { name: 'clinical-facilities', route: '#/clinical/facilities' },
    { name: 'clinical-dashboard', route: '#/clinical/dashboard' },
    { name: 'announcements', route: '#/announcements' },
    { name: 'clearance', route: '#/clearance' },
    { name: 'graduation', route: '#/graduation' },
    { name: 'nmc-management', route: '#/nmc-management' },
    { name: 'calendar', route: '#/calendar' },
    { name: 'profile', route: '#/profile' },
    { name: 'payments', route: '#/payments' },
    { name: 'requests', route: '#/requests' },
  ];

  for (const { name, route, wait } of pages) {
    test(`admin-${name}`, async ({ page }) => {
      if (route !== '#/') {
        await navigateTo(page, route);
      }
      // Extra wait for data-heavy pages (charts, tables)
      await page.waitForTimeout(wait ?? 3_000);
      // Freeze all animations/transitions before screenshot
      await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }' });
      await page.waitForTimeout(1_000);
      const isVolatileFullPage = name === 'dashboard' || name === 'admin-audit';
      await expect(page).toHaveScreenshot(`admin-${name}.png`, {
        fullPage: !isVolatileFullPage,
        mask: name === 'admin-audit' ? [page.locator('main table')] : [],
        maxDiffPixelRatio: 0.01,
        timeout: 30_000,
      });
    });
  }
});
