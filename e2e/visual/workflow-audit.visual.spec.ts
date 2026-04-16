/**
 * Visual regression — Workflow audit screens.
 *
 * Captures baselines for workflow-specific states not covered
 * by existing visual specs (admin, student, HOD, tutor pages).
 */

import { test, expect } from '@playwright/test';
import {
  login, navigateTo, clearPWACache, setupAppCheckDebug,
  selectCourse,
} from '../helpers';

test.describe('Workflow audit visual regression', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
  });

  test('visual: student my courses page', async ({ page }) => {
    await login(page, 'student');
    await navigateTo(page, '#/courses');
    await page.waitForTimeout(3_000);
    await expect(page).toHaveScreenshot('wf-student-my-courses.png', {
      fullPage: true, threshold: 0.02,
    });
  });

  test('visual: results entry page (tutor)', async ({ page }) => {
    test.setTimeout(120_000);
    await login(page, 'tutor');
    await navigateTo(page, '#/results-entry');
    await page.waitForTimeout(3_000);

    // Skip selectCourse if error boundary hit
    const hasError = await page.evaluate(() =>
      !!document.querySelector('main')?.textContent?.includes('Something went wrong')
    );
    if (!hasError) {
      await page.waitForSelector('input[placeholder*="Search course"]', { timeout: 15_000 });
      await page.waitForLoadState('networkidle', { timeout: 30_000 });
      await selectCourse(page, 'HAP 111');
      await page.waitForLoadState('networkidle', { timeout: 30_000 });
    }
    await expect(page).toHaveScreenshot('wf-tutor-results-entry.png', {
      fullPage: true, threshold: 0.02,
    });
  });

  test('visual: approvals page — Department tab (HOD)', async ({ page }) => {
    await login(page, 'hod');
    await navigateTo(page, '#/approvals');
    await page.waitForTimeout(3_000);
    await expect(page).toHaveScreenshot('wf-hod-approvals-dept.png', {
      fullPage: true, threshold: 0.02,
    });
  });

  test('visual: approvals page — Principal tab (admin)', async ({ page }) => {
    await login(page, 'admin');
    await navigateTo(page, '#/approvals');
    await page.waitForTimeout(2_000);
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button'))
        .find(b => b.textContent?.includes('Principal'));
      if (btn) btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(2_000);
    await expect(page).toHaveScreenshot('wf-admin-approvals-principal.png', {
      fullPage: true, threshold: 0.02,
    });
  });

  test('visual: student published results', async ({ page }) => {
    await login(page, 'student');
    await navigateTo(page, '#/results');
    await page.waitForTimeout(3_000);
    await expect(page).toHaveScreenshot('wf-student-published-results.png', {
      fullPage: true, threshold: 0.02,
    });
  });

  test('visual: mobile — approvals page (HOD)', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await login(page, 'hod');
    await navigateTo(page, '#/approvals');
    await page.waitForTimeout(3_000);
    await expect(page).toHaveScreenshot('wf-mobile-hod-approvals.png', {
      fullPage: true, threshold: 0.03,
    });
  });

  test('visual: mobile — student results', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await login(page, 'student');
    await navigateTo(page, '#/results');
    await page.waitForTimeout(3_000);
    await expect(page).toHaveScreenshot('wf-mobile-student-results.png', {
      fullPage: true, threshold: 0.03,
    });
  });
});
