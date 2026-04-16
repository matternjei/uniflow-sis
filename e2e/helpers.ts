import { Page, expect } from '@playwright/test';

// ─────────────────────────────────────────────────────────────────────────────
// Test accounts
// ─────────────────────────────────────────────────────────────────────────────
export const ACCOUNTS = {
  admin:   { id: 'admin@ntcbolga.edu', password: '123456', name: 'System',  role: 'ADMIN' },
  hod:     { id: 'j.oconnell@ntcbolga.edu', password: '123456', name: 'James', role: 'HOD' },
  tutor:   { id: 's.smith@ntcbolga.edu', password: '123456', name: 'Sarah',  role: 'TUTOR' },
  student: { id: 'S1001', password: '123456', name: 'Alex', role: 'STUDENT' },
  student2:{ id: 'S1002', password: '123456', name: 'Maria', role: 'STUDENT' },
} as const;

export type AccountKey = keyof typeof ACCOUNTS;

// ─────────────────────────────────────────────────────────────────────────────
// React 19 workarounds
// ─────────────────────────────────────────────────────────────────────────────

/** Set a value on a React 19 controlled input (bypasses synthetic event system). */
export async function setReactInput(page: Page, selector: string, value: string) {
  await page.evaluate(
    ({ sel, val }) => {
      const input = document.querySelector(sel) as HTMLInputElement;
      if (!input) throw new Error(`Input not found: ${sel}`);
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype, 'value',
      )!.set!;
      setter.call(input, val);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { sel: selector, val: value },
  );
}

/** Click a React 19 button by matching its text content. */
export async function clickButton(page: Page, text: string) {
  await page.evaluate(
    (txt) => {
      const btn = Array.from(document.querySelectorAll('button'))
        .find(b => b.textContent?.includes(txt));
      if (!btn) throw new Error(`Button not found: "${txt}"`);
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    },
    text,
  );
}

/** Click a React 19 button that exactly matches text. */
export async function clickButtonExact(page: Page, text: string) {
  await page.evaluate(
    (txt) => {
      const btn = Array.from(document.querySelectorAll('button'))
        .find(b => b.textContent?.trim() === txt);
      if (!btn) throw new Error(`Button not found (exact): "${txt}"`);
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    },
    text,
  );
}

/** Set value on a React number input inside a table, by row + column index. */
export async function setTableInput(page: Page, rowIndex: number, colIndex: number, value: string) {
  await page.evaluate(
    ({ row, col, val }) => {
      const rows = document.querySelectorAll('table tbody tr');
      const td = rows[row]?.querySelectorAll('td')[col];
      const input = td?.querySelector('input') as HTMLInputElement;
      if (!input) throw new Error(`Table input not found at row=${row} col=${col}`);
      if (input.disabled) throw new Error(`Table input is disabled at row=${row} col=${col}`);
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype, 'value',
      )!.set!;
      setter.call(input, val);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { row: rowIndex, col: colIndex, val: value },
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Navigation & Auth
// ─────────────────────────────────────────────────────────────────────────────

/** Navigate to a route and wait for main content to render.
 *  Accepts paths with or without leading '#' for backwards compatibility. */
export async function navigateTo(page: Page, route: string) {
  // Strip leading '#' if present (legacy hash-route format)
  const pathname = route.startsWith('#') ? route.slice(1) : route;

  // Capture current main content to detect when it changes
  const prevContent = await page.evaluate(() =>
    document.querySelector('main')?.textContent?.slice(0, 100) || ''
  );

  await page.evaluate((p) => {
    window.history.pushState({}, '', p);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, pathname);

  // Wait for content to change from previous page AND not be loading
  await page.waitForFunction(
    (prev) => {
      const main = document.querySelector('main');
      if (!main) return false;
      const text = main.textContent || '';
      const changed = text.slice(0, 100) !== prev;
      const hasContent = text.trim().length > 30;
      const notLoading = !text.includes('Loading...') && !text.includes('Synchronizing');
      return (changed || !prev) && hasContent && notLoading;
    },
    prevContent,
    { timeout: 25_000 },
  );
}

/** Inject App Check debug token so Firestore/Cloud Functions work in headless Chromium.
 *  Must be called BEFORE page.goto() — the token overrides the reCAPTCHA Enterprise provider. */
export async function setupAppCheckDebug(page: Page) {
  await page.addInitScript(() => {
    // @ts-ignore — Firebase SDK checks this global before initializing App Check
    self.FIREBASE_APPCHECK_DEBUG_TOKEN = '74727b7a-cd79-42a1-aa0e-9a60a59121ba';
  });
}

/** Clear PWA caches and service workers. */
export async function clearPWACache(page: Page) {
  await page.evaluate(async () => {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.unregister()));
    }
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
  });
}

/** Full login flow: navigate to login, enter credentials, sign in, wait for dashboard. */
export async function login(page: Page, account: AccountKey) {
  const { id, password } = ACCOUNTS[account];

  // Clear stale PWA cache that may still serve hash-based routing
  await clearPWACache(page);

  // If already on a page with Sign Out, sign out first
  const hasSignOut = await page.evaluate(() =>
    !!Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('Sign Out'))
  );
  if (hasSignOut) {
    await clickButton(page, 'Sign Out');
    await page.waitForURL('**/login', { timeout: 5_000 });
    await page.waitForTimeout(1_000);
  }

  // Navigate to login if not there
  if (!page.url().includes('/login')) {
    await page.goto('/login');
    await page.waitForTimeout(2_000);
  }

  await page.waitForSelector('input[placeholder*="Index"]', { timeout: 30_000 });
  await setReactInput(page, 'input[placeholder*="Index"]', id);
  await setReactInput(page, 'input[type="password"]', password);
  await page.waitForTimeout(1_000);
  await clickButton(page, 'Sign In');
  // Wait for dashboard to load (Sidebar appears)
  await page.waitForFunction(
    () => {
      const isLogin = window.location.pathname.includes('login') || window.location.hash.includes('login');
      const hasSidebar = !!document.querySelector('nav');
      return !isLogin && hasSidebar;
    },
    { timeout: 30_000 },
  );
  await page.waitForTimeout(2_000);
}

/** Sign out the current user. */
export async function signOut(page: Page) {
  // If not already on a page with Sign Out, sidebar might be closed on mobile
  const signoutExists = await page.evaluate(() =>
    !!Array.from(document.querySelectorAll('button, a')).find(el => el.textContent?.includes('Sign Out'))
  );

  if (!signoutExists) {
    // Try opening the sidebar by clicking the menu button
    await page.click('button[aria-label*="menu"]', { timeout: 2000 }).catch(() => {});
  }

  await clickButton(page, 'Sign Out');
  // Wait for the redirect to login page (either via pathname or existence of ID input)
  await page.waitForFunction(() => 
    window.location.pathname.includes('/login') || 
    window.location.hash.includes('/login') ||
    !!document.querySelector('input[placeholder*="Index"]'), 
    { timeout: 15_000 }
  );
  await page.waitForTimeout(1_000);
}

// ─────────────────────────────────────────────────────────────────────────────
// Assertions
// ─────────────────────────────────────────────────────────────────────────────

/** Assert page heading (h1 or h2) contains the given text. */
export async function expectHeading(page: Page, text: string) {
  await expect(page.locator('main h1, main h2').first()).toContainText(text, { timeout: 10_000 });
}

/** Assert main content contains the given text. */
export async function expectMainContent(page: Page, text: string) {
  await expect(page.locator('main')).toContainText(text, { timeout: 10_000 });
}

/** Assert no "error" text visible in main content. */
export async function expectNoVisibleErrors(page: Page) {
  const mainText = await page.locator('main').textContent();
  expect(mainText).not.toMatch(/Failed to load|Something went wrong|Error:/i);
}

/** Get all sidebar link texts. */
export async function getSidebarLinks(page: Page): Promise<string[]> {
  // Wait for at least some links to appear beyond the basic ones, ensuring the sidebar is populated
  // This helps avoid race conditions where we check before the user role has resolved.
  await page.waitForFunction(() => document.querySelectorAll('nav a').length > 4, { timeout: 10_000 });
  
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('nav a')).map(a => a.textContent?.trim() || '')
  );
}

/** Get table input states (for results entry verification). */
export async function getTableInputs(page: Page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('table input')).map(i => ({
      disabled: (i as HTMLInputElement).disabled,
      value: (i as HTMLInputElement).value,
      placeholder: (i as HTMLInputElement).placeholder,
      col: (i as HTMLInputElement).closest('td')?.cellIndex ?? -1,
    }))
  );
}

/** Override window.confirm to auto-accept. */
export async function autoConfirm(page: Page) {
  await page.evaluate(() => { window.confirm = () => true; });
}

/** Select a course in Results Entry by typing and clicking.
 *  Polls until course data loads (handles slow Firestore queries). */
export async function selectCourse(page: Page, courseCode: string) {
  // Poll until the dropdown shows the target course (data may still be loading)
  for (let attempt = 0; attempt < 15; attempt++) {
    await page.click('input[placeholder*="Search course"]');
    await page.waitForTimeout(500);
    await setReactInput(page, 'input[placeholder*="Search course"]', courseCode);
    await page.waitForTimeout(1_500);

    const found = await page.evaluate((code) =>
      !!Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes(code)),
      courseCode,
    );
    if (found) {
      await clickButton(page, courseCode);
      await page.waitForTimeout(3_000);
      return;
    }
    // Data not ready yet — clear search, wait, and retry
    await setReactInput(page, 'input[placeholder*="Search course"]', '');
    await page.waitForTimeout(2_000);
  }
  // Final attempt — will throw if still not found
  await clickButton(page, courseCode);
}
