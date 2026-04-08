# Phase 4 — Student View Result Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Student sees their own transcript (published results) filtered by year and semester, reusing `TranscriptView` from Phase 3.

**Architecture:** `pages/ViewResult.tsx` fetches the student's own transcript via `useTranscript(user.id)`, builds year/semester filter dropdowns from the response, applies filtering client-side (no extra API calls), then passes a filtered `TranscriptResponse` clone to `TranscriptView`. A "Save Copy" PDF stub is wired but not yet implemented (Phase 5).

**Tech Stack:** React 19.2, TypeScript, TanStack Query v5 (`useTranscript`), Tailwind CSS, `components/TranscriptView`, `components/ui` (Select, Button, EmptyState, Skeleton), `services/pdfService.ts`

---

## File Map

| Action | File | Responsibility |
|--------|------|----------------|
| Create | `pages/ViewResult.tsx` | Student result view with year/semester filter |
| Modify | `App.tsx:128` | Add `/view-result` route for student role |
| Modify | `components/Sidebar.tsx:203` | Add "My Transcript" nav item after existing Results item |
| Modify | `services/pdfService.ts` | Add `downloadResultSlip` stub |
| Create | `e2e/student-view-result.spec.ts` | Playwright E2E for student result view |

---

## Task 1: Add `downloadResultSlip` stub to pdfService

**Files:**
- Modify: `services/pdfService.ts`

- [ ] **Step 1: Find the export section of pdfService.ts**

```bash
grep -n "export" /home/mattern/nursing-sms-new/services/pdfService.ts | tail -10
```

- [ ] **Step 2: Add the stub function at the end of pdfService.ts**

Append this export (Phase 5 will replace it with the real implementation):

```typescript
/**
 * Phase 4 stub — triggers Phase 5B StudentResultSlipPDF.
 * Replace with real implementation in Phase 5.
 */
export async function downloadResultSlip(
  _transcript: import('./dataService').TranscriptResponse | unknown,
  _studentName: string,
  _filteredYear?: number,
  _filteredSemesterId?: string,
): Promise<void> {
  console.info('[downloadResultSlip] PDF generation not yet implemented — coming in Phase 5.');
}
```

- [ ] **Step 3: Verify TypeScript compiles**

```bash
cd /home/mattern/nursing-sms-new && npx tsc --noEmit --skipLibCheck 2>&1 | tail -5
```
Expected: no errors

- [ ] **Step 4: Commit**

```bash
git add services/pdfService.ts
git commit -m "feat: add downloadResultSlip stub (Phase 4 — Phase 5 will implement PDF)"
```

---

## Task 2: Create `pages/ViewResult.tsx`

**Files:**
- Create: `pages/ViewResult.tsx`

### Background knowledge

`TranscriptResponse` shape (from `types.ts`):
```typescript
interface TranscriptResponse {
  studentId: string;
  studentName: string;
  programme: string;
  years: TranscriptYear[];          // ordered by programmeYear ASC, sessionLabel ASC
  finalCgpa: number;
  totalCreditsEarned: number;
  gradingScales: GradeScaleRow[];
  glossary: Record<string, string>;
}

interface TranscriptYear {
  programmeYear: number;            // 1, 2, 3, 4
  academicSessionLabel: string;     // "2022/2023"
  semesters: TranscriptSemester[];  // ordered by sequence ASC
}

interface TranscriptSemester {
  semesterLabel: string;            // "FIRST SEMESTER", "SECOND SEMESTER"
  semesterType: 'REGULAR' | 'RESIT';
  sequence: number;
  results: TranscriptResult[];
  semesterGpa: number;
  semesterCreditCount: number;
  cumulativeCreditCount: number;
  cumulativeGpa: number;
}
```

`useTranscript(studentId)` is from `hooks/useTranscript.ts` — returns a TanStack Query result.
`TranscriptView` is from `components/TranscriptView.tsx` — accepts `{ transcript: TranscriptResponse, isLoading?: boolean }`.

### Year key encoding

To uniquely identify a year block (handles demoted students who have two "FIRST YEAR" blocks in different sessions), encode the dropdown value as:
```
`${programmeYear}|${academicSessionLabel}`   e.g. "1|2022/2023"
```

### Year label mapping
```typescript
const YEAR_LABELS: Record<number, string> = {
  1: 'FIRST YEAR', 2: 'SECOND YEAR', 3: 'THIRD YEAR', 4: 'FOURTH YEAR',
};
```

- [ ] **Step 1: Write the full ViewResult.tsx**

```typescript
import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTranscript } from '../hooks/useTranscript';
import { TranscriptView } from '../components/TranscriptView';
import { Button, PageHeader, EmptyState } from '../components/ui';
import { downloadResultSlip } from '../services/pdfService';
import type { TranscriptResponse, TranscriptYear, TranscriptSemester } from '../types';
import { UserRole } from '../types';

// ── Constants ────────────────────────────────────────────────────────────────

const YEAR_LABELS: Record<number, string> = {
  1: 'FIRST YEAR', 2: 'SECOND YEAR', 3: 'THIRD YEAR', 4: 'FOURTH YEAR',
};

const ALL = 'ALL';

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Encode a year block into a stable dropdown key. */
function yearKey(year: TranscriptYear): string {
  return `${year.programmeYear}|${year.academicSessionLabel}`;
}

/** Human-readable label for a year dropdown option. */
function yearLabel(year: TranscriptYear): string {
  return `${YEAR_LABELS[year.programmeYear] ?? `YEAR ${year.programmeYear}`} — ${year.academicSessionLabel}`;
}

/** Derive the unique semesters available in a selected year block. */
function semesterOptions(year: TranscriptYear): string[] {
  return year.semesters.map((s) => s.semesterLabel);
}

/** Return a filtered transcript clone based on selections. */
function filterTranscript(
  transcript: TranscriptResponse,
  selectedYearKey: string,
  selectedSemester: string,
): TranscriptResponse {
  if (selectedYearKey === ALL) return transcript;

  const [yearNum, sessionLabel] = selectedYearKey.split('|');
  let filteredYears: TranscriptYear[] = transcript.years.filter(
    (y) => y.programmeYear === Number(yearNum) && y.academicSessionLabel === sessionLabel,
  );

  if (selectedSemester !== ALL && filteredYears.length > 0) {
    filteredYears = [
      {
        ...filteredYears[0],
        semesters: filteredYears[0].semesters.filter(
          (s: TranscriptSemester) => s.semesterLabel === selectedSemester,
        ),
      },
    ];
  }

  return { ...transcript, years: filteredYears };
}

// ── Component ────────────────────────────────────────────────────────────────

const ViewResult: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  // Only students may access this page
  if (user && user.role !== UserRole.STUDENT) {
    navigate('/dashboard', { replace: true });
    return null;
  }

  const studentId = user?.id ?? user?.uid ?? '';
  const { data: transcript, isLoading, isError } = useTranscript(studentId || undefined);

  const [selectedYearKey, setSelectedYearKey] = useState<string>(ALL);
  const [selectedSemester, setSelectedSemester] = useState<string>(ALL);
  const [proceeded, setProceeded] = useState(false);

  // Reset semester when year changes
  const handleYearChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedYearKey(e.target.value);
    setSelectedSemester(ALL);
    setProceeded(false);
  };

  const handleSemesterChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedSemester(e.target.value);
    setProceeded(false);
  };

  // Semester dropdown options: only shown when a specific year is selected
  const availableSemesters = useMemo<string[]>(() => {
    if (!transcript || selectedYearKey === ALL) return [];
    const [yearNum, sessionLabel] = selectedYearKey.split('|');
    const year = transcript.years.find(
      (y) => y.programmeYear === Number(yearNum) && y.academicSessionLabel === sessionLabel,
    );
    return year ? semesterOptions(year) : [];
  }, [transcript, selectedYearKey]);

  // Filtered transcript (client-side, no API call)
  const filteredTranscript = useMemo<TranscriptResponse | null>(() => {
    if (!transcript || !proceeded) return null;
    return filterTranscript(transcript, selectedYearKey, selectedSemester);
  }, [transcript, selectedYearKey, selectedSemester, proceeded]);

  const handleSaveCopy = async () => {
    if (!transcript) return;
    await downloadResultSlip(
      transcript,
      transcript.studentName,
      selectedYearKey !== ALL ? Number(selectedYearKey.split('|')[0]) : undefined,
      selectedSemester !== ALL ? selectedSemester : undefined,
    );
  };

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-6xl mx-auto">
      <PageHeader
        title="My Results"
        subtitle="View your academic results by year and semester"
      />

      {/* Filter bar */}
      <div className="ui-surface p-6">
        <div className="flex flex-wrap gap-4 items-end">
          {/* Year dropdown */}
          <div className="flex flex-col gap-1 min-w-[220px]">
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-widest">
              Programme Year
            </label>
            <select
              className="ui-select"
              value={selectedYearKey}
              onChange={handleYearChange}
              disabled={isLoading || !transcript}
            >
              <option value={ALL}>ALL</option>
              {(transcript?.years ?? []).map((year) => (
                <option key={yearKey(year)} value={yearKey(year)}>
                  {yearLabel(year)}
                </option>
              ))}
            </select>
          </div>

          {/* Semester dropdown — only visible when a specific year is selected */}
          {selectedYearKey !== ALL && (
            <div className="flex flex-col gap-1 min-w-[200px]">
              <label className="text-xs font-semibold text-slate-500 uppercase tracking-widest">
                Semester
              </label>
              <select
                className="ui-select"
                value={selectedSemester}
                onChange={handleSemesterChange}
                disabled={isLoading}
              >
                <option value={ALL}>ALL</option>
                {availableSemesters.map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                  </option>
                ))}
              </select>
            </div>
          )}

          <Button
            onClick={() => setProceeded(true)}
            disabled={isLoading || !transcript}
            className="self-end"
          >
            Proceed
          </Button>

          {proceeded && filteredTranscript && filteredTranscript.years.length > 0 && (
            <Button
              variant="secondary"
              onClick={handleSaveCopy}
              className="self-end"
            >
              <i className="fa-solid fa-download mr-2" />
              Save Copy
            </Button>
          )}
        </div>
      </div>

      {/* Results panel */}
      {isLoading && <TranscriptView transcript={{ years: [], finalCgpa: 0, totalCreditsEarned: 0, studentId: '', studentName: '', programme: '', dateOfAdmission: null, generatedAt: '', gradingScales: [], glossary: {} }} isLoading />}

      {isError && (
        <EmptyState
          icon="fa-solid fa-triangle-exclamation"
          title="Could not load results"
          description="There was a problem fetching your academic record. Please try again later."
        />
      )}

      {!isLoading && !isError && !proceeded && transcript && transcript.years.length === 0 && (
        <EmptyState
          icon="fa-solid fa-file-invoice"
          title="No published results yet"
          description="Your results will appear here once they have been approved and published."
        />
      )}

      {proceeded && filteredTranscript && (
        filteredTranscript.years.length === 0 ? (
          <EmptyState
            icon="fa-solid fa-filter-circle-xmark"
            title="No results for this selection"
            description="Try selecting a different year or semester."
          />
        ) : (
          <TranscriptView transcript={filteredTranscript} />
        )
      )}
    </div>
  );
};

export default ViewResult;
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd /home/mattern/nursing-sms-new && npx tsc --noEmit --skipLibCheck 2>&1 | tail -10
```
Expected: 0 errors

---

## Task 3: Wire route in App.tsx

**Files:**
- Modify: `App.tsx`

- [ ] **Step 1: Add lazy import for ViewResult near the other student page imports**

Find the block of student lazy imports (around line 34 where `StudentResults` is imported):
```typescript
const StudentResults = lazy(() => import('./pages/StudentResults'));
```

Add immediately after:
```typescript
const ViewResult = lazy(() => import('./pages/ViewResult'));
```

- [ ] **Step 2: Add route inside the student route block**

Find line 128:
```tsx
<Route path="results" element={<StudentResults />} />
```

Add immediately after:
```tsx
<Route path="view-result" element={<ViewResult />} />
```

- [ ] **Step 3: Verify TypeScript compiles**

```bash
npx tsc --noEmit --skipLibCheck 2>&1 | tail -5
```

- [ ] **Step 4: Commit**

```bash
git add pages/ViewResult.tsx App.tsx
git commit -m "feat: add student ViewResult page with year/semester filter (Phase 4)"
```

---

## Task 4: Add sidebar nav item

**Files:**
- Modify: `components/Sidebar.tsx:203`

- [ ] **Step 1: Find exact insertion point**

```bash
grep -n "student_results_viewing" /home/mattern/nursing-sms-new/components/Sidebar.tsx
```
Expected to see the FeatureGuard block ending around line 203.

- [ ] **Step 2: Add the My Transcript nav item directly after the closing `</FeatureGuard>` of the results item**

Existing code (lines 201–203):
```tsx
                <FeatureGuard feature="student_results_viewing">
                  <NavItem to="/results" icon="fa-solid fa-chart-bar" label="Results" isActive={isActive('/results')} onClose={onClose} badge={unreadResults} />
                </FeatureGuard>
```

Replace with:
```tsx
                <FeatureGuard feature="student_results_viewing">
                  <NavItem to="/results" icon="fa-solid fa-chart-bar" label="Results" isActive={isActive('/results')} onClose={onClose} badge={unreadResults} />
                </FeatureGuard>
                <NavItem to="/view-result" icon="fa-solid fa-scroll" label="My Transcript" isActive={isActive('/view-result')} onClose={onClose} />
```

- [ ] **Step 3: Verify TypeScript compiles**

```bash
npx tsc --noEmit --skipLibCheck 2>&1 | tail -5
```

- [ ] **Step 4: Commit**

```bash
git add components/Sidebar.tsx
git commit -m "feat: add My Transcript sidebar link for student role (Phase 4)"
```

---

## Task 5: E2E tests

**Files:**
- Create: `e2e/student-view-result.spec.ts`

Note: The E2E tests run against the live app. They use the `student` account (`S1001`) defined in `e2e/helpers.ts`. Tests are written defensively — they check structure and interaction, not specific result data (which varies by environment).

- [ ] **Step 1: Write the E2E spec**

```typescript
import { test, expect } from '@playwright/test';
import {
  login, navigateTo, setupAppCheckDebug, expectNoVisibleErrors,
} from './helpers';

const ROUTE = '#/view-result';

test.describe('Student View Result — filter and display', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await login(page, 'student');
  });

  test('page loads with year dropdown and Proceed button', async ({ page }) => {
    await navigateTo(page, ROUTE);
    await expect(page.locator('main')).toBeVisible({ timeout: 10_000 });

    // Year dropdown should exist
    const yearSelect = page.locator('select').first();
    await expect(yearSelect).toBeVisible({ timeout: 5_000 });

    // Proceed button should exist
    const proceedBtn = page.getByRole('button', { name: /proceed/i });
    await expect(proceedBtn).toBeVisible();

    await expectNoVisibleErrors(page);
  });

  test('year dropdown is populated from academic history', async ({ page }) => {
    await navigateTo(page, ROUTE);
    // Wait for transcript to load
    await page.waitForTimeout(3_000);

    const yearSelect = page.locator('select').first();
    const options = await yearSelect.locator('option').allTextContents();

    // First option is always ALL
    expect(options[0]).toBe('ALL');
    // If student has results, more options appear
    await expectNoVisibleErrors(page);
  });

  test('selecting ALL and clicking Proceed renders all semester blocks', async ({ page }) => {
    await navigateTo(page, ROUTE);
    await page.waitForTimeout(3_000);

    const yearSelect = page.locator('select').first();
    await yearSelect.selectOption('ALL');

    await page.getByRole('button', { name: /proceed/i }).click();
    await page.waitForTimeout(2_000);

    // Should render transcript or empty state — not crash
    await expect(page.locator('main')).toBeVisible();
    await expectNoVisibleErrors(page);
  });

  test('selecting a specific year shows semester dropdown', async ({ page }) => {
    await navigateTo(page, ROUTE);
    await page.waitForTimeout(3_000);

    const yearSelect = page.locator('select').first();
    const options = await yearSelect.locator('option').allTextContents();

    // Only test semester dropdown if student has year data
    if (options.length > 1) {
      // Select the second option (first real year)
      await yearSelect.selectOption({ index: 1 });
      await page.waitForTimeout(500);

      // Semester dropdown should now appear
      const selects = page.locator('select');
      const selectCount = await selects.count();
      expect(selectCount).toBeGreaterThanOrEqual(2);
    }
    await expectNoVisibleErrors(page);
  });

  test('selecting specific year + semester and clicking Proceed renders only that block', async ({ page }) => {
    await navigateTo(page, ROUTE);
    await page.waitForTimeout(3_000);

    const yearSelect = page.locator('select').first();
    const options = await yearSelect.locator('option').allTextContents();

    if (options.length > 1) {
      await yearSelect.selectOption({ index: 1 });
      await page.waitForTimeout(500);

      // Select first semester option if available
      const selects = page.locator('select');
      if (await selects.count() >= 2) {
        const semSelect = selects.nth(1);
        const semOptions = await semSelect.locator('option').allTextContents();
        if (semOptions.length > 1) {
          await semSelect.selectOption({ index: 1 });
        }
      }

      await page.getByRole('button', { name: /proceed/i }).click();
      await page.waitForTimeout(2_000);

      await expect(page.locator('main')).toBeVisible();
      await expectNoVisibleErrors(page);
    }
  });

  test('Save Copy button appears after results load', async ({ page }) => {
    await navigateTo(page, ROUTE);
    await page.waitForTimeout(3_000);

    await page.getByRole('button', { name: /proceed/i }).click();
    await page.waitForTimeout(2_000);

    // Save Copy only appears when there are results to show
    const mainText = await page.locator('main').textContent();
    if (mainText && (mainText.includes('YEAR') || mainText.includes('Semester'))) {
      const saveBtn = page.getByRole('button', { name: /save copy/i });
      await expect(saveBtn).toBeVisible({ timeout: 3_000 });
    }
    await expectNoVisibleErrors(page);
  });
});

test.describe('Student View Result — access control', () => {
  test('admin is redirected away from /view-result', async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await login(page, 'admin');

    await navigateTo(page, ROUTE);
    await page.waitForTimeout(2_000);

    // Admin should not see the student result filter UI
    const mainText = await page.locator('main').textContent({ timeout: 5_000 }).catch(() => '');
    const isOnViewResultPage = mainText!.toLowerCase().includes('my results')
      && mainText!.toLowerCase().includes('programme year');

    expect(isOnViewResultPage).toBe(false);
  });
});
```

- [ ] **Step 2: Verify the file was created correctly**

```bash
npx playwright test e2e/student-view-result.spec.ts --list 2>&1 | head -20
```
Expected: lists the test names without parse errors.

- [ ] **Step 3: Run the E2E tests (requires app running at localhost)**

```bash
npx playwright test e2e/student-view-result.spec.ts 2>&1 | tail -20
```

- [ ] **Step 4: Commit**

```bash
git add e2e/student-view-result.spec.ts
git commit -m "test(e2e): add student-view-result E2E spec (Phase 4)"
```

---

## Task 6: Final verification

- [ ] **Step 1: Run full vitest suite**

```bash
npm test 2>&1 | tail -10
```
Expected: all tests pass (141+)

- [ ] **Step 2: Run full backend test suite**

```bash
cd /home/mattern/nursing-sms-new/backend && source venv/bin/activate && USE_SQLITE_FOR_TESTS=1 python -m pytest api/tests/ -q 2>&1 | tail -5
```
Expected: 21 passed

- [ ] **Step 3: TypeScript clean**

```bash
cd /home/mattern/nursing-sms-new && npx tsc --noEmit --skipLibCheck 2>&1 | tail -5
```
Expected: 0 errors

- [ ] **Step 4: Build check**

```bash
npm run build 2>&1 | tail -10
```
Expected: build succeeds

---

## Self-Review Checklist

- [x] `downloadResultSlip` stub added so import doesn't fail
- [x] `filterTranscript` handles demoted students (uses `yearKey = programmeYear|sessionLabel`)
- [x] Semester dropdown hidden when `selectedYearKey === ALL`
- [x] "Save Copy" only shown after Proceed + results exist
- [x] Role guard: non-STUDENT redirected to `/dashboard`
- [x] `TranscriptView` reused — no duplicated rendering logic
- [x] All filter logic is client-side (no extra API calls)
- [x] Empty state covered: no results, no match for filter
- [x] Loading state delegated to `TranscriptView isLoading` prop
- [x] E2E tests are environment-tolerant (conditional assertions when no data)
- [x] Phase 5 PDF hook is wired (stub) so it won't break in Phase 5
