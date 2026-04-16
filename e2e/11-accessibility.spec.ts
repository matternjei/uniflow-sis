import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { login, setupAppCheckDebug, clearPWACache } from './helpers';

/**
 * Axe-core accessibility scans on key pages.
 * Runs after login as admin to access all pages.
 */

test.describe('Accessibility (axe-core)', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
  });

  test('login page has no critical violations', async ({ page }) => {
    await page.goto('/#/login');
    await page.waitForSelector('input', { timeout: 10_000 });

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .disableRules(['color-contrast']) // design-system colors reviewed separately
      .analyze();

    expect(results.violations.filter(v => v.impact === 'critical')).toEqual([]);
  });

  test('dashboard has no critical violations', async ({ page }) => {
    await login(page, 'admin');
    await page.waitForSelector('main', { timeout: 10_000 });

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .disableRules(['color-contrast'])
      .analyze();

    expect(results.violations.filter(v => v.impact === 'critical')).toEqual([]);
  });

  test('student directory has no critical violations', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/#/students');
    await page.waitForSelector('main', { timeout: 10_000 });

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .disableRules(['color-contrast'])
      .analyze();

    expect(results.violations.filter(v => v.impact === 'critical')).toEqual([]);
  });

  test('results entry has no critical violations', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/#/results');
    await page.waitForSelector('main', { timeout: 10_000 });

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .disableRules(['color-contrast'])
      .analyze();

    expect(results.violations.filter(v => v.impact === 'critical')).toEqual([]);
  });

  test('course registration has no critical violations', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/#/course-registration');
    await page.waitForSelector('main', { timeout: 10_000 });

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .disableRules(['color-contrast'])
      .analyze();

    expect(results.violations.filter(v => v.impact === 'critical')).toEqual([]);
  });
});
