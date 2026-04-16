import { test, expect } from '@playwright/test';
import {
  login,
  navigateTo,
  setupAppCheckDebug,
  expectNoVisibleErrors,
} from './helpers';

test.describe('Clinical workflows', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
  });

  test.describe('Admin — Clinical Postings', () => {
    test('clinical postings page loads with table or empty state', async ({ page }) => {
      await login(page, 'admin');
      await navigateTo(page, '/clinical');
      await expectNoVisibleErrors(page);

      const mainText = await page.locator('main').textContent();
      expect(mainText).toMatch(/Clinical|Posting|No.*posting/i);
    });

    test('clinical facilities page lists facilities', async ({ page }) => {
      await login(page, 'admin');
      await navigateTo(page, '/clinical/facilities');
      await expectNoVisibleErrors(page);

      const mainText = await page.locator('main').textContent();
      expect(mainText).toMatch(/Facilit|Clinical/i);
    });
  });

  test.describe('Tutor — Clinical Attendance & OSCE', () => {
    test('clinical attendance page loads', async ({ page }) => {
      await login(page, 'tutor');
      await navigateTo(page, '/clinical/attendance');
      await expectNoVisibleErrors(page);

      const mainText = await page.locator('main').textContent();
      expect(mainText).toMatch(/Attendance|Clinical/i);
    });

    test('OSCE entry page loads', async ({ page }) => {
      await login(page, 'tutor');
      await navigateTo(page, '/clinical/osce');
      await expectNoVisibleErrors(page);

      const mainText = await page.locator('main').textContent();
      expect(mainText).toMatch(/OSCE|Clinical|Objective/i);
    });
  });

  test.describe('Student — Clinical Portal', () => {
    test('clinical portal loads', async ({ page }) => {
      await login(page, 'student');
      await navigateTo(page, '/clinical/portal');
      await expectNoVisibleErrors(page);

      const mainText = await page.locator('main').textContent();
      expect(mainText).toMatch(/Clinical|Portal|Posting/i);
    });

    test('skills logbook loads', async ({ page }) => {
      await login(page, 'student');
      await navigateTo(page, '/clinical/skills');
      await expectNoVisibleErrors(page);

      const mainText = await page.locator('main').textContent();
      expect(mainText).toMatch(/Skill|Logbook|Clinical/i);
    });

    test('clinical dashboard loads', async ({ page }) => {
      await login(page, 'student');
      await navigateTo(page, '/clinical/dashboard');
      await expectNoVisibleErrors(page);

      const mainText = await page.locator('main').textContent();
      expect(mainText).toMatch(/Clinical|Dashboard|Progress|Skill/i);
    });
  });
});
