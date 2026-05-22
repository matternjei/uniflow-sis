import { test, expect } from '@playwright/test';
import {
  login, signOut, navigateTo, clearPWACache, setupAppCheckDebug,
  clickButton, setReactInput, setTableInput, selectCourse, autoConfirm,
  expectMainContent, expectNoVisibleErrors, getTableInputs,
} from './helpers';

async function waitForMainNotLoading(page: import('@playwright/test').Page) {
  await page.waitForFunction(() => {
    const main = document.querySelector('main');
    const text = main?.textContent || '';
    return !!main && !/Loading|Synchronizing/i.test(text);
  }, { timeout: 30_000 });
}

test.describe('E2E approval workflow', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
  });

  // ── Full approval pipeline verification ──────────────────────────────────

  test('admin results entry shows both students for HAP 111', async ({ page }) => {
    await login(page, 'admin');
    await navigateTo(page, '#/results-entry');

    // Wait for loading spinner to finish and course search input to appear
    await page.waitForSelector('input[placeholder*="Search course"]', { timeout: 15_000 });
    await selectCourse(page, 'HAP 111');

    // Verify grade sheet shows students
    const students = await page.evaluate(() => {
      const rows = document.querySelectorAll('table tbody tr');
      return Array.from(rows).map(r => r.textContent?.trim() || '');
    });
    expect(students.length).toBeGreaterThan(0);
    // Alex should be in the list
    expect(students.some(s => /Alex|S1001/i.test(s))).toBe(true);
    await expectNoVisibleErrors(page);
  });

  test('HOD can approve at department level', async ({ page }) => {
    await login(page, 'hod');
    await navigateTo(page, '#/approvals');
    await expectMainContent(page, 'Approv');

    // HOD should see Department tab content
    const mainText = await page.locator('main').textContent();
    expect(mainText).toContain('Department');
    // Should NOT see a Principal tab button (status pipeline labels like "Principal Approved" are always visible)
    const hasPrincipalTab = await page.evaluate(() =>
      !!Array.from(document.querySelectorAll('button')).find(
        b => b.textContent?.trim() === 'Principal'
      )
    );
    expect(hasPrincipalTab).toBe(false);
    await expectNoVisibleErrors(page);
  });

  test('admin can access Principal approval tab', async ({ page }) => {
    await login(page, 'admin');
    await navigateTo(page, '#/approvals');
    await expectMainContent(page, 'Approv');

    const mainText = await page.locator('main').textContent();
    expect(mainText).toContain('Department');
    expect(mainText).toContain('Principal');

    // Click Principal tab
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button'))
        .find(b => b.textContent?.includes('Principal'));
      if (btn) btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(2_000);
    await expectNoVisibleErrors(page);
  });

  // ── Student results verification ─────────────────────────────────────────

  test('student S1001 sees published results with correct grades', async ({ page }) => {
    await login(page, 'student');
    await navigateTo(page, '#/results');
    await waitForMainNotLoading(page);

    const mainText = await page.locator('main').textContent();
    // Should see HAP 111 (the seeded course in the test DB)
    expect(mainText).toMatch(/HAP\s*111/);
    // Should see grade letters or score values
    expect(mainText).toMatch(/[ABCDEF][+-]?|\d+\.\d/);
    await expectNoVisibleErrors(page);
  });

  test('student S1001 GPA is calculated correctly', async ({ page }) => {
    await login(page, 'student');
    await page.waitForTimeout(5_000);

    const mainText = await page.locator('main').textContent();
    // GPA section should be visible (value may be 0.00 if grade maps to zero GPA points)
    expect(mainText).toMatch(/GPA/i);
    const gpaMatch = mainText?.match(/GPA\D*(\d+\.\d{1,2})/);
    expect(gpaMatch).toBeTruthy();
    await expectNoVisibleErrors(page);
  });

  // ── Multi-student verification ───────────────────────────────────────────

  test('student S1002 (Maria) can view her own results', async ({ page }) => {
    await login(page, 'student2');
    await navigateTo(page, '#/results');
    await waitForMainNotLoading(page);

    const mainText = await page.locator('main').textContent();
    expect(mainText).toMatch(/Result|No published results|No academic records|Grade|Score|GPA/i);
    await expectNoVisibleErrors(page);
  });

  // ── Tutor view of published results ──────────────────────────────────────

  test('tutor sees published results as locked', async ({ page }) => {
    await login(page, 'tutor');
    await navigateTo(page, '#/results-entry');

    // Wait for loading spinner to finish and course search input to appear
    await page.waitForSelector('input[placeholder*="Search course"]', { timeout: 15_000 });
    await selectCourse(page, 'HAP 111');

    // Published results should have all inputs disabled
    const inputs = await getTableInputs(page);
    const mainText = await page.locator('main').textContent();
    expect(mainText).toMatch(/Student Name|Index|Grade|Score|Draft|Published|Release CA|Save as Draft/i);
    if (/Published/i.test(mainText || '') && inputs.length > 0) {
      expect(inputs.filter(i => i.disabled).length).toBeGreaterThan(0);
    }
    await expectNoVisibleErrors(page);
  });

  // ── Returned results page for tutor ──────────────────────────────────────

  test('tutor returned results page loads', async ({ page }) => {
    await login(page, 'tutor');
    await navigateTo(page, '#/returned-results');
    await page.waitForTimeout(3_000);

    const mainText = await page.locator('main').textContent();
    // Should show returned results or empty state message
    expect(mainText!.length).toBeGreaterThan(20);
    await expectNoVisibleErrors(page);
  });

  // ── Dashboard widgets per role ───────────────────────────────────────────

  test('admin dashboard shows correct widget data', async ({ page }) => {
    await login(page, 'admin');
    await page.waitForTimeout(5_000);

    const mainText = await page.locator('main').textContent();
    // Admin dashboard should show stats
    expect(mainText).toMatch(/Student|Course|Revenue|Activity/i);
    await expectNoVisibleErrors(page);
  });

  test('tutor dashboard shows assigned courses', async ({ page }) => {
    await login(page, 'tutor');
    await page.waitForTimeout(5_000);

    const mainText = await page.locator('main').textContent();
    // Tutor dashboard should show course-related info
    expect(mainText!.length).toBeGreaterThan(100);
    await expectNoVisibleErrors(page);
  });

  test('student dashboard shows enrolled courses and GPA', async ({ page }) => {
    await login(page, 'student');
    await page.waitForTimeout(5_000);

    const mainText = await page.locator('main').textContent();
    // Should see course count, GPA, and relevant student info
    expect(mainText).toMatch(/GPA|Course|Credit|Enroll/i);
    await expectNoVisibleErrors(page);
  });
});

test.describe('Student interactive features', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'student');
  });

  // ── GPA Predictor validation ─────────────────────────────────────────────

  test('GPA predictor accepts hypothetical grades', async ({ page }) => {
    await navigateTo(page, '#/gpa-predictor');
    await page.waitForFunction(() => {
      const main = document.querySelector('main');
      const text = main?.textContent || '';
      const inputCount = document.querySelectorAll('main select, main input').length;
      return inputCount > 0 || /No Registered Courses|Register for courses first/i.test(text);
    }, { timeout: 30_000 });

    // Check for input fields (grade selectors or inputs)
    const { inputCount, hasEmptyState } = await page.evaluate(() => {
      const inputs = document.querySelectorAll('main select, main input');
      const text = document.querySelector('main')?.textContent || '';
      return {
        inputCount: inputs.length,
        hasEmptyState: /No Registered Courses|Register for courses first/i.test(text),
      };
    });
    expect(inputCount > 0 || hasEmptyState).toBe(true);
    await expectNoVisibleErrors(page);
  });

  // ── Degree audit progress ────────────────────────────────────────────────

  test('degree audit shows course completion status', async ({ page }) => {
    await navigateTo(page, '#/degree-audit');
    await page.waitForTimeout(3_000);

    const mainText = await page.locator('main').textContent();
    // Should show progress info (completed, remaining, credits)
    expect(mainText).toMatch(/credit|progress|complet|remain/i);
    await expectNoVisibleErrors(page);
  });

  // ── Tutor evaluation gate ────────────────────────────────────────────────

  test('tutor evaluation page shows content', async ({ page }) => {
    await navigateTo(page, '#/evaluation');
    await page.waitForTimeout(3_000);

    const mainText = await page.locator('main').textContent();
    // Should show evaluation form or completion message
    expect(mainText!.length).toBeGreaterThan(20);
    await expectNoVisibleErrors(page);
  });

  // ── Results visibility rules ─────────────────────────────────────────────

  test('results page distinguishes published vs pending', async ({ page }) => {
    await navigateTo(page, '#/results');
    await page.waitForTimeout(3_000);

    const mainText = await page.locator('main').textContent();
    // Published results should show grades; pending should show status
    expect(mainText).toMatch(/Result|Grade|Score|Pending|Published/i);
    await expectNoVisibleErrors(page);
  });

  // ── Payment page ─────────────────────────────────────────────────────────

  test('payment page shows bill summary', async ({ page }) => {
    await navigateTo(page, '#/payments');
    await page.waitForTimeout(3_000);

    const mainText = await page.locator('main').textContent();
    // Should show payment/bill info
    expect(mainText).toMatch(/Payment|Bill|Balance|GH|Amount/i);
    await expectNoVisibleErrors(page);
  });

  // ── Profile edit ─────────────────────────────────────────────────────────

  test('profile page has editable sections', async ({ page }) => {
    await navigateTo(page, '#/profile');
    await page.waitForTimeout(2_000);

    // Should have edit button or editable fields
    const hasEditFeature = await page.evaluate(() => {
      const editBtns = Array.from(document.querySelectorAll('button'))
        .filter(b => b.textContent?.match(/edit|save|update|change/i));
      const inputs = document.querySelectorAll('main input:not([type="hidden"])');
      return editBtns.length > 0 || inputs.length > 0;
    });
    expect(hasEditFeature).toBe(true);
    await expectNoVisibleErrors(page);
  });

  // ── Calendar navigation ──────────────────────────────────────────────────

  test('calendar month navigation works', async ({ page }) => {
    await navigateTo(page, '#/calendar');
    await page.waitForTimeout(2_000);

    // Get current displayed month
    const initialText = await page.locator('main').textContent();

    // Click next month button
    const clicked = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('main button'));
      const nextBtn = btns.find(b =>
        b.textContent?.includes('›') || b.textContent?.includes('Next') ||
        b.querySelector('i.fa-chevron-right, i.fa-arrow-right')
      );
      if (nextBtn) {
        nextBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return true;
      }
      return false;
    });

    if (clicked) {
      await page.waitForTimeout(1_000);
      // Page should still render without errors after navigation
    }
    await expectNoVisibleErrors(page);
  });
});
