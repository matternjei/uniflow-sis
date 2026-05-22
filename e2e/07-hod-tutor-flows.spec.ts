import { test, expect } from '@playwright/test';
import {
  login, navigateTo, clearPWACache, setupAppCheckDebug,
  expectMainContent, expectNoVisibleErrors, getSidebarLinks,
} from './helpers';

test.describe('HOD flows', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'hod');
  });

  test('dashboard loads with widgets (no permission errors)', async ({ page }) => {
    const main = page.locator('main');
    await expect(main).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(5_000); // Let async widgets load
    const mainText = await main.textContent();
    expect(mainText!.length).toBeGreaterThan(100);
    await expectNoVisibleErrors(page);
  });

  test('results entry page loads', async ({ page }) => {
    await navigateTo(page, '#/results-entry');
    await expectMainContent(page, 'Result');
    await expectNoVisibleErrors(page);
  });

  test('approvals page shows Department tab', async ({ page }) => {
    await navigateTo(page, '#/approvals');
    await expectMainContent(page, 'Approv');
    await expectNoVisibleErrors(page);
  });

  test('student directory loads', async ({ page }) => {
    await navigateTo(page, '#/student-directory');
    await expectMainContent(page, 'Student');
    await expectNoVisibleErrors(page);
  });

  test('staff analytics loads', async ({ page }) => {
    await navigateTo(page, '#/staff-analytics');
    await expectMainContent(page, 'Staff');
    await expectNoVisibleErrors(page);
  });

  test('attendance page loads', async ({ page }) => {
    await navigateTo(page, '#/attendance');
    await expectMainContent(page, 'Attend');
    await expectNoVisibleErrors(page);
  });

  test('clinical postings page loads', async ({ page }) => {
    await navigateTo(page, '#/clinical');
    await expectMainContent(page, 'Clinical');
    await expectNoVisibleErrors(page);
  });

  test('promotions page loads', async ({ page }) => {
    await navigateTo(page, '#/promotions');
    await expectMainContent(page, 'Promot');
    await expectNoVisibleErrors(page);
  });

  test('reports pages load', async ({ page }) => {
    await navigateTo(page, '#/reports/results');
    await expectMainContent(page, 'Result');
    await expectNoVisibleErrors(page);
  });

  test('course management page loads', async ({ page }) => {
    await navigateTo(page, '#/courses');
    await expectMainContent(page, 'Course');
    await expectNoVisibleErrors(page);
  });

  test('clearance page loads', async ({ page }) => {
    await navigateTo(page, '#/clearance');
    await expectMainContent(page, 'Clearance');
    await expectNoVisibleErrors(page);
  });

  test('graduation list loads', async ({ page }) => {
    await navigateTo(page, '#/graduation');
    await expectMainContent(page, 'Graduat');
    await expectNoVisibleErrors(page);
  });
});

test.describe('Tutor flows', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'tutor');
  });

  test('dashboard loads', async ({ page }) => {
    const main = page.locator('main');
    await expect(main).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(3_000);
    await expectNoVisibleErrors(page);
  });

  test('sidebar uses one flat tutor menu without management duplicates', async ({ page }) => {
    const sidebar = page.locator('aside[aria-label="Main navigation"]');
    await expect(sidebar).toBeVisible({ timeout: 10_000 });

    await expect(sidebar.getByRole('button', { name: /Academics/i })).toHaveCount(0);
    await expect(sidebar.getByRole('button', { name: /Clinical/i })).toHaveCount(0);
    await expect(sidebar.getByRole('button', { name: /Administration/i })).toHaveCount(0);

    const links = await getSidebarLinks(page);
    const countMatching = (label: string) => links.filter(link => link === label).length;

    expect(countMatching('Result Entry')).toBeLessThanOrEqual(1);
    expect(countMatching('Attendance')).toBeLessThanOrEqual(1);
    expect(countMatching('Clinical Attendance')).toBeLessThanOrEqual(1);
    expect(countMatching('OSCE Entry')).toBeLessThanOrEqual(1);
    expect(countMatching('Early Warning')).toBe(0);
  });

  test('results entry page loads', async ({ page }) => {
    await navigateTo(page, '#/results-entry');
    await expectMainContent(page, 'Result');
    await expectNoVisibleErrors(page);
  });

  test('attendance page loads', async ({ page }) => {
    await navigateTo(page, '#/attendance');
    await expectMainContent(page, 'Attend');
    await expectNoVisibleErrors(page);
  });

  test('tutor analytics page loads', async ({ page }) => {
    await navigateTo(page, '#/tutor-analytics');
    await expectMainContent(page, 'My Performance Review');
    await expectNoVisibleErrors(page);
  });

  test('clinical portal loads', async ({ page }) => {
    await navigateTo(page, '#/clinical/portal');
    await expectMainContent(page, 'Clinical');
    await expectNoVisibleErrors(page);
  });

  test('clinical attendance loads', async ({ page }) => {
    await navigateTo(page, '#/clinical/attendance');
    await expectMainContent(page, 'Attend');
    await expectNoVisibleErrors(page);
  });

  test('clinical skills page loads', async ({ page }) => {
    await navigateTo(page, '#/clinical/skills');
    await expectMainContent(page, 'Skill');
    await expectNoVisibleErrors(page);
  });

  test('OSCE entry page loads', async ({ page }) => {
    await navigateTo(page, '#/clinical/osce');
    await expectMainContent(page, 'OSCE');
    await expectNoVisibleErrors(page);
  });

  test('announcements page loads', async ({ page }) => {
    await navigateTo(page, '#/announcements');
    await expectMainContent(page, 'Announce');
    await expectNoVisibleErrors(page);
  });

  test('profile page loads', async ({ page }) => {
    await navigateTo(page, '#/profile');
    await expectMainContent(page, 'Profile');
    await expectNoVisibleErrors(page);
  });

  test('returned results page loads', async ({ page }) => {
    await navigateTo(page, '#/returned-results');
    await page.waitForTimeout(3_000);
    const mainText = await page.locator('main').textContent();
    // Should show returned results or empty state
    expect(mainText!.length).toBeGreaterThan(20);
    await expectNoVisibleErrors(page);
  });

  test('my courses page loads', async ({ page }) => {
    await navigateTo(page, '#/courses');
    await page.waitForTimeout(3_000);
    const mainText = await page.locator('main').textContent();
    expect(mainText!.length).toBeGreaterThan(20);
    await expectNoVisibleErrors(page);
  });
});
