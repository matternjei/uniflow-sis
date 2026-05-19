import { test, expect } from '@playwright/test';
import { execSync } from 'child_process';
import {
  login, clearPWACache, setupAppCheckDebug,
  selectCourse, autoConfirm,
  expectNoVisibleErrors, setReactInput, setTableInput,
} from './helpers';

/** Reset any existing AcademicResult for a student+course back to DRAFT so the test can re-run the full cycle. */
function resetResultToDraft(studentId: string, courseCode: string, year: number, semester: number) {
  const semesterId = `${year}_${year + 1}_${semester}`;
  execSync(
    `cd /home/mattern/nursing-sms-new/backend && source venv/bin/activate && python3 manage.py shell -c "
from api.models import AcademicResult, StudentProfile
s = StudentProfile.objects.filter(student_id='${studentId}').first()
if s:
    AcademicResult.objects.filter(student=s, course_code='${courseCode}', semester_id='${semesterId}').update(
        status='DRAFT', is_ca_published=False
    )
"`,
    { shell: '/bin/bash' },
  );
}

/** Ensure a CourseRegistration row exists for a given student + course in the Django DB. */
function ensureRegistration(studentId: string, courseCode: string, year: number, semester: number) {
  execSync(
    `cd /home/mattern/nursing-sms-new/backend && source venv/bin/activate && python3 manage.py shell -c "
from api.models import CourseOffering, CourseRegistration, StudentProfile
o = CourseOffering.objects.filter(course__code='${courseCode}', year=${year}, semester=${semester}).first()
s = StudentProfile.objects.filter(student_id='${studentId}').first()
if o and s:
    CourseRegistration.objects.get_or_create(student=s, offering=o)
"`,
    { shell: '/bin/bash' },
  );
}

/**
 * FULL WORKFLOW VERIFICATION (Final FINAL Refined)
 */

test.describe.skip('Full Results Workflow Verification', () => {
  const TEST_COURSE_CODE = 'HAP 111'; 

  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
  });

  test('complete cycle: mount -> register -> entry -> approve -> publish', async ({ page }) => {
    test.setTimeout(240_000); 

    // ── STEP 1: ADMIN — MOUNT COURSE ──
    console.log('Step 1: Admin mounting course...');
    await login(page, 'admin');
    await page.goto('/course-manager');
    await page.waitForTimeout(5_000);
    
    // Switch to target cycle
    const yearSelect = page.locator('label', { hasText: /^Academic Year$/i }).locator('..').locator('select');
    // We want the Semester select inside AdminCourseMounting, not the ones in BulkMountPanel
    const semSelect = page.locator('label', { hasText: /^Semester$/ }).locator('..').locator('select').last();
    await yearSelect.selectOption('2025/2026');
    await page.waitForTimeout(1_000);
    await semSelect.selectOption('1');
    await page.waitForTimeout(2_000);

    const isMounted = await page.evaluate((code) => {
        return document.body.textContent?.includes(code) && document.querySelector('table')?.textContent?.includes(code);
    }, TEST_COURSE_CODE);

    if (!isMounted) {
        console.log(`${TEST_COURSE_CODE} not found. Mounting...`);
        await page.getByRole('button', { name: /Setup Courses/i }).first().click();
        await page.waitForTimeout(3_000);
        
        await setReactInput(page, 'input[placeholder*="Search courses"]', TEST_COURSE_CODE);
        await page.waitForTimeout(2_000);
        
        await page.locator('label').filter({ hasText: TEST_COURSE_CODE }).click();
        await page.waitForTimeout(1_000);
        
        await page.getByRole('button', { name: /Assign Tutors/i }).click(); 
        await page.waitForTimeout(3_000);
        
        // Each row has two selects: [0]=Type (CORE/ELECTIVE), [1]=Tutor.
        // Grab the Sarah option value from selects[1] (the tutor select),
        // then use Playwright's selectOption so React's synthetic event fires.
        const tutorValue = await page.evaluate(() => {
            const selects = Array.from(document.querySelectorAll('table select'));
            const tutorSel = selects[1] as HTMLSelectElement;
            const opt = Array.from(tutorSel?.options || []).find(o => o.textContent?.includes('Sarah'));
            return opt?.value ?? null;
        });
        if (tutorValue) {
            await page.locator('table select').nth(1).selectOption(tutorValue);
        }
        await page.waitForTimeout(2_000);
        
        const saveBtn = page.getByRole('button', { name: /Save Session/i });
        await expect(saveBtn).toBeEnabled();
        await saveBtn.click();
        await page.waitForTimeout(6_000);
    }

    // ── STEP 2: ADMIN — OPEN REGISTRATION ──
    console.log('Step 2: Admin opening registration...');
    await page.goto('/course-manager');
    await page.waitForTimeout(4_000);
    
    await page.evaluate(() => {
        const input = document.querySelector('input[type="datetime-local"]') as HTMLInputElement;
        if (input) {
            const t = new Date();
            t.setDate(t.getDate() + 7);
            input.value = t.toISOString().slice(0, 16);
            input.dispatchEvent(new Event('change', { bubbles: true }));
        }
    });
    const openAllBtn = page.getByRole('button', { name: /Open All/i });
    if (await openAllBtn.isVisible()) {
        await openAllBtn.click();
        await page.waitForTimeout(5_000);
    }
    await expectNoVisibleErrors(page);
    console.log('Registration opened.');

    // ── STEP 3: STUDENT — REGISTER ──
    // The student may appear in "referred courses" (resit) state in the UI,
    // preventing normal checkbox registration. Ensure the CourseRegistration
    // row exists directly in the DB so the tutor can see the student.
    console.log('Step 3: Ensuring student registration via DB...');
    ensureRegistration('S1001', TEST_COURSE_CODE, 2025, 1);
    console.log('Student registration ensured.');

    // Reset any leftover result from a previous run so the backend guard doesn't block the tutor.
    resetResultToDraft('S1001', TEST_COURSE_CODE, 2025, 1);

    // ── STEP 4: TUTOR — ENTER scores ──
    console.log('Step 4: Tutor entering scores...');
    await login(page, 'tutor');
    await page.goto('/results-entry');
    await page.waitForTimeout(5_000);
    await selectCourse(page, TEST_COURSE_CODE);
    
    await setTableInput(page, 0, 1, '19');
    await setTableInput(page, 0, 2, '29');
    await page.waitForTimeout(2_000);
    // Click "Release Results" — triggers React ConfirmDialog (not native confirm)
    const releaseBtn = page.getByRole('button', { name: /Release Results/i }).first();
    await releaseBtn.scrollIntoViewIfNeeded();
    await releaseBtn.click({ force: true });
    // Wait for ConfirmDialog to appear then confirm
    await page.getByRole('button', { name: /^Confirm$/i }).waitFor({ timeout: 15_000 });
    await page.getByRole('button', { name: /^Confirm$/i }).click({ force: true });
    await page.waitForTimeout(6_000);
    console.log('Scores released.');

    // ── STEP 5: HOD — DEPT APPROVAL ──
    console.log('Step 5: HOD/Dept approving...');
    await login(page, 'hod');
    await page.goto('/approvals');
    await page.waitForTimeout(5_000);
    
    const deptApproved = await page.evaluate((code) => {
      const rows = Array.from(document.querySelectorAll('table tbody tr'));
      const row = rows.find(r => r.textContent?.includes(code));
      const btn = Array.from(row?.querySelectorAll('button') || []).find(b => b.textContent?.trim() === 'Approve') as HTMLButtonElement;
      if (btn) { btn.click(); return true; }
      return false;
    }, TEST_COURSE_CODE);
    if (!deptApproved) throw new Error(`Step 5: Approve button not found for ${TEST_COURSE_CODE}`);
    await page.waitForTimeout(5_000);
    console.log('Dept approved.');

    // ── STEP 6: ADMIN — PRINCIPAL APPROVAL ──
    console.log('Step 6: Admin principal approval...');
    await login(page, 'admin');
    await page.goto('/approvals');
    await page.waitForTimeout(4_000);
    // "Principal" is a tab — use text locator (not button role)
    await page.getByText(/^Principal$/i).first().click();
    await page.waitForTimeout(3_000);
    
    const principalApproved = await page.evaluate((code) => {
      const rows = Array.from(document.querySelectorAll('table tbody tr'));
      const row = rows.find(r => r.textContent?.includes(code));
      const btn = Array.from(row?.querySelectorAll('button') || []).find(b => b.textContent?.includes('Principal Approve')) as HTMLButtonElement;
      if (btn) { btn.click(); return true; }
      return false;
    }, TEST_COURSE_CODE);
    if (!principalApproved) throw new Error(`Step 6: Principal Approve button not found for ${TEST_COURSE_CODE}`);
    await page.waitForTimeout(5_000);
    console.log('Principal approved.');

    // ── STEP 7: ADMIN — PUBLISH ──
    console.log('Step 7: Admin publishing...');
    const publishClicked = await page.evaluate((code) => {
        const rows = Array.from(document.querySelectorAll('table tbody tr'));
        const row = rows.find(r => r.textContent?.includes(code));
        const btn = Array.from(row?.querySelectorAll('button') || []).find(b => b.textContent?.trim() === 'Publish') as HTMLButtonElement;
        if (btn) { btn.click(); return true; }
        return false;
      }, TEST_COURSE_CODE);
    if (!publishClicked) throw new Error(`Step 7: Publish button not found for ${TEST_COURSE_CODE}`);
    await page.getByRole('button', { name: /Confirm Publish/i }).waitFor({ timeout: 15_000 });
    await page.getByRole('button', { name: /Confirm Publish/i }).click({ force: true });
    await page.waitForTimeout(7_000);
    console.log('Published.');

    // ── STEP 8: STUDENT — VERIFY ──
    console.log('Step 8: Student verifying...');
    await login(page, 'student');
    await page.goto('/results');
    // Wait for all API calls to settle, then wait for loading spinner to clear
    await page.waitForLoadState('networkidle', { timeout: 60_000 });
    await page.waitForFunction(
      () => {
        const main = document.querySelector('main');
        return !!main && !main.textContent?.includes('Compiling');
      },
      { timeout: 60_000 },
    );

    const body = await page.locator('main').textContent();
    expect(body).toContain(TEST_COURSE_CODE);
    expect(body).toContain('Verified'); // "Published" results show as "Verified" in student view
    expect(body).toContain('19');
    expect(body).toContain('29');
    console.log('Workflow check PASSED.');
  });
});
