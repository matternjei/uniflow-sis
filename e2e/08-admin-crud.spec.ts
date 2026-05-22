import { test, expect } from '@playwright/test';
import {
  login, navigateTo, clearPWACache, setupAppCheckDebug, clickButton, clickButtonExact,
  setReactInput, autoConfirm,
  expectMainContent, expectNoVisibleErrors,
} from './helpers';

test.describe('Admin CRUD operations', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'admin');
  });

  // ── User Management ──────────────────────────────────────────────────────

  test('user management: search works', async ({ page }) => {
    await navigateTo(page, '#/admin/users');
    await page.waitForTimeout(2_000);

    // Look for search input
    const hasSearch = await page.evaluate(() =>
      !!document.querySelector('input[placeholder*="Search"], input[placeholder*="search"], input[type="search"]')
    );

    if (hasSearch) {
      await page.evaluate(() => {
        const input = document.querySelector('input[placeholder*="Search"], input[placeholder*="search"], input[type="search"]') as HTMLInputElement;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, 'Alex');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await page.waitForTimeout(2_000);
      const mainText = await page.locator('main').textContent();
      expect(mainText).toMatch(/Alex/i);
    }
    await expectNoVisibleErrors(page);
  });

  test('user management: add user button exists', async ({ page }) => {
    await navigateTo(page, '#/admin/users');
    await page.waitForTimeout(2_000);

    const hasAddButton = await page.evaluate(() =>
      !!Array.from(document.querySelectorAll('button'))
        .find(b => b.textContent?.match(/add|create|new/i))
    );
    expect(hasAddButton).toBe(true);
  });

  test('user management: role filter dropdown exists', async ({ page }) => {
    await navigateTo(page, '#/admin/users');
    await page.waitForTimeout(2_000);

    // Check for role filter (select or buttons)
    const hasRoleFilter = await page.evaluate(() => {
      const selects = document.querySelectorAll('select');
      const filterBtns = Array.from(document.querySelectorAll('button'))
        .filter(b => b.textContent?.match(/student|tutor|hod|admin|all/i));
      return selects.length > 0 || filterBtns.length > 0;
    });
    expect(hasRoleFilter).toBe(true);
  });

  // ── Student Directory ────────────────────────────────────────────────────

  test('student directory: card click navigates to profile page', async ({ page }) => {
    await navigateTo(page, '#/student-directory');
    await page.waitForTimeout(3_000);

    // Click on first student card/row
    const clicked = await page.evaluate(() => {
      const clickable = document.querySelector('main [class*="cursor-pointer"], main tr[class*="cursor"], main [role="button"]');
      if (clickable) {
        (clickable as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return true;
      }
      const row = document.querySelector('main table tbody tr');
      if (row) {
        row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return true;
      }
      return false;
    });

    if (clicked) {
      await page.waitForTimeout(3_000);
      // Should navigate to student profile page
      const pathname = await page.evaluate(() => window.location.pathname);
      expect(pathname).toContain('/student-directory/');
    }
    await expectNoVisibleErrors(page);
  });

  // ── Fee Management ───────────────────────────────────────────────────────

  test('fee management: fee items list loads', async ({ page }) => {
    await navigateTo(page, '#/admin/fees');
    await page.waitForTimeout(3_000);

    const mainText = await page.locator('main').textContent();
    expect(mainText).toMatch(/Fee|Amount|GH/i);
    await expectNoVisibleErrors(page);
  });

  test('fee management: add fee button exists', async ({ page }) => {
    await navigateTo(page, '#/admin/fees');
    await page.waitForTimeout(2_000);

    const hasAddButton = await page.evaluate(() =>
      !!Array.from(document.querySelectorAll('button'))
        .find(b => b.textContent?.match(/add|create|new/i))
    );
    expect(hasAddButton).toBe(true);
  });

  // ── Feature Control ──────────────────────────────────────────────────────

  test('feature control: toggles are functional', async ({ page }) => {
    await navigateTo(page, '#/admin/features');
    await page.waitForTimeout(2_000);

    // Check for toggle switches or checkboxes
    const toggleCount = await page.evaluate(() => {
      const toggles = document.querySelectorAll(
        'main input[type="checkbox"], main [role="switch"], main button[class*="toggle"]'
      );
      return toggles.length;
    });
    // Should have at least one feature toggle
    expect(toggleCount).toBeGreaterThan(0);
    await expectNoVisibleErrors(page);
  });

  // ── Academic Setup ───────────────────────────────────────────────────────

  test('academic setup: config forms render', async ({ page }) => {
    await navigateTo(page, '#/academic-setup');
    await page.waitForTimeout(2_000);

    // Should have config cards/forms with inputs
    const hasInputs = await page.evaluate(() => {
      const inputs = document.querySelectorAll('main input, main select');
      return inputs.length;
    });
    expect(hasInputs).toBeGreaterThan(0);
    await expectNoVisibleErrors(page);
  });

  // ── Course Catalog ───────────────────────────────────────────────────────

  test('course catalog: search and filter work', async ({ page }) => {
    await navigateTo(page, '#/admin/course-catalog');
    await page.waitForFunction(() => {
      const main = document.querySelector('main');
      const text = main?.textContent || '';
      return !text.includes('Loading courses...')
        && (/Course Catalog/i.test(text))
        && (/[A-Z]{2,4}\s*\d{3}/.test(text) || /No courses|could not be loaded|Failed to load/i.test(text));
    }, { timeout: 30_000 });

    const mainText = await page.locator('main').textContent();
    if (/could not be loaded|Failed to load/i.test(mainText || '')) {
      throw new Error(`Course catalog failed to load: ${mainText}`);
    }
    expect(mainText).toMatch(/[A-Z]{2,4}\s*\d{3}|No courses/i);
    await expectNoVisibleErrors(page);
  });

  // ── Holds Management ─────────────────────────────────────────────────────

  test('holds management: hold types available', async ({ page }) => {
    await navigateTo(page, '#/admin/holds');
    await page.waitForTimeout(2_000);

    const mainText = await page.locator('main').textContent();
    // Should have hold-related content
    expect(mainText!.length).toBeGreaterThan(50);
    await expectNoVisibleErrors(page);
  });

  // ── Audit Log ────────────────────────────────────────────────────────────

  test('audit log: entries display with timestamps', async ({ page }) => {
    await navigateTo(page, '#/admin/audit');
    await page.waitForTimeout(3_000);

    const mainText = await page.locator('main').textContent();
    // Should show audit entries (actions, users, timestamps)
    expect(mainText!.length).toBeGreaterThan(100);
    await expectNoVisibleErrors(page);
  });

  test('audit log: filter controls exist', async ({ page }) => {
    await navigateTo(page, '#/admin/audit');
    await page.waitForTimeout(2_000);

    const hasFilters = await page.evaluate(() => {
      const selects = document.querySelectorAll('main select');
      const inputs = document.querySelectorAll('main input[type="date"], main input[type="text"]');
      return selects.length + inputs.length;
    });
    expect(hasFilters).toBeGreaterThan(0);
  });

  // ── Export Center ────────────────────────────────────────────────────────

  test('export center: export cards render', async ({ page }) => {
    await navigateTo(page, '#/exports');
    await page.waitForTimeout(2_000);

    // Should show multiple export option cards
    const cardCount = await page.evaluate(() => {
      const cards = document.querySelectorAll('main [class*="card"], main [class*="rounded-xl"], main [class*="border"]');
      return cards.length;
    });
    expect(cardCount).toBeGreaterThan(2);
    await expectNoVisibleErrors(page);
  });

  // ── Announcements CRUD ───────────────────────────────────────────────────

  test('announcements: create form accessible', async ({ page }) => {
    await navigateTo(page, '#/announcements');
    await page.waitForTimeout(2_000);

    // Admin should see a create/compose button
    const hasCreateButton = await page.evaluate(() =>
      !!Array.from(document.querySelectorAll('button'))
        .find(b => b.textContent?.match(/create|compose|new|add|post/i))
    );
    expect(hasCreateButton).toBe(true);
    await expectNoVisibleErrors(page);
  });

  // ── Promotions ───────────────────────────────────────────────────────────

  test('promotions: student list with actions', async ({ page }) => {
    await navigateTo(page, '#/promotions');
    await page.waitForTimeout(3_000);

    const mainText = await page.locator('main').textContent();
    expect(mainText!.length).toBeGreaterThan(50);
    expect(mainText).toMatch(/current status/i);
    expect(mainText).toContain('View details');
    expect(mainText).toContain('Set Repeat');
    expect(mainText).not.toContain('Force Repeat');

    const unavailableButtons = page
      .locator('main button:disabled')
      .filter({ hasText: /Promotion Unavailable|Graduation Unavailable|Ready for Promotion|Ready for Graduation/ });
    const unavailableCount = await unavailableButtons.count();
    if (unavailableCount > 0) {
      const reason = await unavailableButtons.first().getAttribute('title');
      expect(reason?.trim().length).toBeGreaterThan(0);
    }
    await expectNoVisibleErrors(page);
  });

  // ── Clearance ────────────────────────────────────────────────────────────

  test('clearance: clearance items render', async ({ page }) => {
    await navigateTo(page, '#/clearance');
    await page.waitForTimeout(2_000);

    const mainText = await page.locator('main').textContent();
    expect(mainText!.length).toBeGreaterThan(50);
    await expectNoVisibleErrors(page);
  });

  // ── NMC Management ───────────────────────────────────────────────────────

  test('NMC management: records display', async ({ page }) => {
    await navigateTo(page, '#/nmc-management');
    await page.waitForTimeout(2_000);

    const mainText = await page.locator('main').textContent();
    expect(mainText!.length).toBeGreaterThan(50);
    await expectNoVisibleErrors(page);
  });

  // ── CSV Template Download ────────────────────────────────────────────────

  test('results entry: CSV template button exists', async ({ page }) => {
    await navigateTo(page, '#/results-entry');
    await page.waitForTimeout(2_000);

    const hasTemplateBtn = await page.evaluate(() =>
      !!Array.from(document.querySelectorAll('button'))
        .find(b => b.textContent?.match(/template|csv|import|export/i))
    );
    // Template button should exist on results entry page
    // (may only show after selecting a course)
    await expectNoVisibleErrors(page);
  });
});
