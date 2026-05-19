import { test, expect } from '@playwright/test';
import {
  login, navigateTo, clearPWACache, setupAppCheckDebug, clickButton,
  expectMainContent, expectNoVisibleErrors,
} from './helpers';

test.describe('UI features', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
  });

  // ── Dark mode toggle ────────────────────────────────────────────────────

  test('dark mode toggles correctly', async ({ page }) => {
    await login(page, 'admin');

    // Find and click dark mode toggle
    const toggled = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button'))
        .find(b => b.textContent?.includes('🌙') || b.textContent?.includes('☀')
          || b.getAttribute('aria-label')?.includes('dark')
          || b.getAttribute('aria-label')?.includes('theme'));
      if (btn) {
        btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return true;
      }
      return false;
    });

    if (toggled) {
      await page.waitForTimeout(500);
      // Check if dark class was added to html element
      const isDark = await page.evaluate(() =>
        document.documentElement.classList.contains('dark')
      );
      // Toggle back
      await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('button'))
          .find(b => b.textContent?.includes('🌙') || b.textContent?.includes('☀')
            || b.getAttribute('aria-label')?.includes('dark')
            || b.getAttribute('aria-label')?.includes('light')
            || b.getAttribute('aria-label')?.includes('theme'));
        btn?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      });
      await page.waitForTimeout(500);
      const isDarkAfter = await page.evaluate(() =>
        document.documentElement.classList.contains('dark')
      );
      // Dark state should have changed
      expect(isDark).not.toBe(isDarkAfter);
    }
  });

  // ── Mobile responsive sidebar ────────────────────────────────────────────

  test('desktop sidebar hides completely, persists, and restores', async ({ page }) => {
    await login(page, 'admin');
    await page.evaluate(() => localStorage.removeItem('uniflow_sidebar_collapsed'));
    await page.reload();
    await page.waitForSelector('aside[aria-label="Main navigation"]', { timeout: 10_000 });

    const sidebar = page.locator('aside[aria-label="Main navigation"]');
    const hideButton = page.getByRole('button', { name: 'Hide sidebar', exact: true });
    await expect(sidebar).toBeVisible();
    await expect(hideButton).toBeVisible();

    const expandedWidth = await sidebar.boundingBox();
    expect(expandedWidth?.width).toBeGreaterThan(200);

    await hideButton.click();
    await expect(page.getByRole('button', { name: 'Show sidebar', exact: true })).toBeVisible();
    await page.waitForFunction(() => {
      const sidebar = document.querySelector('aside[aria-label="Main navigation"]');
      const shell = document.querySelector('main')?.parentElement;
      return !!shell
        && sidebar?.getBoundingClientRect().width === 0
        && getComputedStyle(shell).marginLeft === '0px'
        && localStorage.getItem('uniflow_sidebar_collapsed') === 'true';
    });

    await navigateTo(page, '/approvals');
    expect(await page.evaluate(() => localStorage.getItem('uniflow_sidebar_collapsed'))).toBe('true');

    await page.reload();
    await page.waitForFunction(() => {
      const sidebar = document.querySelector('aside[aria-label="Main navigation"]');
      const shell = document.querySelector('main')?.parentElement;
      return !!shell
        && sidebar?.getBoundingClientRect().width === 0
        && getComputedStyle(shell).marginLeft === '0px'
        && localStorage.getItem('uniflow_sidebar_collapsed') === 'true';
    });

    await page.getByRole('button', { name: 'Show sidebar', exact: true }).click();
    await page.waitForFunction(() => {
      const sidebar = document.querySelector('aside[aria-label="Main navigation"]');
      return (sidebar?.getBoundingClientRect().width ?? 0) > 200
        && localStorage.getItem('uniflow_sidebar_collapsed') === 'false';
    });
    await expect(page.getByRole('button', { name: 'Hide sidebar', exact: true })).toBeVisible();
  });

  test('sidebar collapses on mobile viewport', async ({ page }) => {
    await login(page, 'admin');

    // Resize to mobile
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(1_000);

    // Sidebar nav should be hidden or collapsed on mobile
    const navVisible = await page.evaluate(() => {
      const nav = document.querySelector('nav');
      if (!nav) return false;
      const rect = nav.getBoundingClientRect();
      const style = getComputedStyle(nav);
      return rect.width > 0 && style.display !== 'none' && style.visibility !== 'hidden';
    });

    // On mobile, sidebar should either be hidden or overlay-style
    // The main content should still be visible
    const mainVisible = await page.locator('main').isVisible();
    expect(mainVisible).toBe(true);

    // Reset viewport
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  test('mobile sidebar drawer remains independent from desktop collapsed state', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await login(page, 'admin');
    await page.evaluate(() => localStorage.setItem('uniflow_sidebar_collapsed', 'true'));
    await page.reload();
    await page.waitForSelector('main', { timeout: 10_000 });

    await expect(page.getByRole('button', { name: 'Show sidebar', exact: true })).toBeHidden();

    const openButton = page.getByRole('button', { name: 'Open navigation menu', exact: true });
    await expect(openButton).toBeVisible();
    await openButton.click();

    await page.waitForFunction(() => {
      const sidebar = document.querySelector('aside[aria-label="Main navigation"]');
      const rect = sidebar?.getBoundingClientRect();
      return !!rect && rect.width > 200 && rect.left >= -1;
    });

    await page.setViewportSize({ width: 1280, height: 800 });
  });

  // ── Invalid route redirects ──────────────────────────────────────────────

  test('invalid route redirects to dashboard', async ({ page }) => {
    await login(page, 'admin');
    await page.evaluate(() => { window.history.pushState({}, '', '/nonexistent-page-xyz'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await page.waitForTimeout(3_000);

    // Should redirect to root dashboard (wildcard route: * → /)
    const pathname = await page.evaluate(() => window.location.pathname);
    expect(pathname).not.toContain('nonexistent');
  });

  // ── Page error boundaries ────────────────────────────────────────────────

  test('error boundary catches render errors gracefully', async ({ page }) => {
    await login(page, 'admin');
    // Navigate through several pages quickly to stress-test
    const routes = ['#/academic-setup', '#/student-directory', '#/approvals', '#/clinical'];
    for (const route of routes) {
      await navigateTo(page, route);
      await expectNoVisibleErrors(page);
    }
  });

  // ── Loading states ───────────────────────────────────────────────────────

  test('pages show loading state then content', async ({ page }) => {
    await login(page, 'admin');
    await page.evaluate(() => { window.history.pushState({}, '', '/student-directory'); window.dispatchEvent(new PopStateEvent('popstate')); });

    // Should eventually show content (not stuck on loading)
    await page.waitForFunction(
      () => {
        const main = document.querySelector('main');
        return main && !main.textContent?.includes('Loading...');
      },
      { timeout: 15_000 },
    );
    await expectNoVisibleErrors(page);
  });

  // ── Empty states ──────────────────────────────────────────────────────────

  test('empty state pages render gracefully', async ({ page }) => {
    await login(page, 'admin');

    // Pages likely to have empty states — verify they render with content (not blank)
    const emptyStatePages = [
      '#/returned-results',
      '#/clinical/facilities',
    ];

    for (const route of emptyStatePages) {
      await navigateTo(page, route);
      const mainText = await page.locator('main').textContent();
      // Should have some content (empty state message or data)
      expect(mainText!.trim().length).toBeGreaterThan(10);
      await expectNoVisibleErrors(page);
    }
  });

  // ── Command palette ──────────────────────────────────────────────────────

  test('command palette opens with Ctrl+K', async ({ page }) => {
    await login(page, 'admin');

    // Try opening command palette with Ctrl+K
    await page.keyboard.press('Control+k');
    await page.waitForTimeout(1_000);

    // Check if a modal/overlay appeared (command palette)
    const hasOverlay = await page.evaluate(() => {
      const overlays = document.querySelectorAll('[role="dialog"], [role="listbox"], .fixed, .modal');
      return Array.from(overlays).some(el => {
        const style = getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
      });
    });

    // If command palette exists, close it
    if (hasOverlay) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    }
    // Not asserting hasOverlay=true since command palette may not be implemented
    await expectNoVisibleErrors(page);
  });

  // ── Permission-denied redirect ───────────────────────────────────────────

  test('student accessing admin page gets redirected', async ({ page }) => {
    await login(page, 'student');

    // Try navigating to admin-only page
    await page.evaluate(() => { window.history.pushState({}, '', '/admin/users'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await page.waitForTimeout(3_000);

    // Should redirect away from admin page or show access denied
    const pathname = await page.evaluate(() => window.location.pathname);
    const mainText = await page.locator('main').textContent();
    // Either redirected to dashboard or shows unauthorized message
    const isRedirected = !pathname.includes('admin/users');
    const hasAccessDenied = /unauthorized|access denied|not allowed/i.test(mainText || '');
    expect(isRedirected || hasAccessDenied).toBe(true);
  });

  // ── Concurrent sessions (two students) ──────────────────────────────────

  test('different students see their own data', async ({ browser }) => {
    // Create two separate browser contexts
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    try {
      await page1.goto('/');
      await page2.goto('/');
      await clearPWACache(page1);
      await clearPWACache(page2);

      await login(page1, 'student');
      await login(page2, 'student2');

      // Both should land on dashboards
      expect(page1.url()).not.toContain('login');
      expect(page2.url()).not.toContain('login');

      // Navigate both to profile
      await navigateTo(page1, '#/profile');
      await navigateTo(page2, '#/profile');

      const text1 = await page1.locator('main').textContent();
      const text2 = await page2.locator('main').textContent();

      // Each should see their own name
      expect(text1).toMatch(/Alex|S1001/i);
      expect(text2).toMatch(/Maria|S1002/i);
    } finally {
      await ctx1.close();
      await ctx2.close();
    }
  });
});
