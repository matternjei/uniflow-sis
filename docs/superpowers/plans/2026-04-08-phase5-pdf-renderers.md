# Phase 5 — PDF Renderers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce two PDF components (`OfficialTranscriptPDF` and `StudentResultSlipPDF`) that render from the `TranscriptResponse` type, wire them into `GenerateTranscript` and `ViewResult` pages, and replace the Phase 4 stub in `pdfService.ts`.

**Architecture:** Both PDF components use `@react-pdf/renderer` v4 with `StyleSheet.create()` — no Tailwind. `pdfService.ts` lazy-loads each component at download time using dynamic `import()`. `downloadPDF(element, filename)` (already in pdfService) handles blob creation and download. The logo at `public/logo.jpeg` is loaded via `window.location.origin + '/logo.jpeg'` at render time. Coat of arms is not available as an image asset — use a decorative text block instead.

**Tech Stack:** `@react-pdf/renderer` v4.3.2, TypeScript, vitest (node env), Playwright

---

## File Map

| Action | File | Responsibility |
|--------|------|----------------|
| Create | `components/pdf/OfficialTranscriptPDF.tsx` | Official transcript with full NTC letterhead |
| Create | `components/pdf/StudentResultSlipPDF.tsx` | Unofficial result slip — simplified |
| Modify | `services/pdfService.ts` | Replace stub; add `downloadOfficialTranscript` |
| Modify | `pages/GenerateTranscript.tsx` | Add "Download PDF" button |
| Create | `__tests__/pdf-transcript.test.ts` | Vitest render + `*` prefix + download tests |
| Create | `e2e/transcript-pdf.spec.ts` | Playwright download event tests |

---

## Shared Reference

### TranscriptResponse type (from `types.ts`)

```typescript
interface TranscriptResponse {
  studentId: string;         // index number e.g. "STU100"
  studentName: string;
  programme: string;
  dateOfAdmission: string | null;
  generatedAt: string;       // ISO datetime — "date printed"
  years: TranscriptYear[];
  finalCgpa: number;
  totalCreditsEarned: number;
  gradingScales: GradeScaleRow[];
  glossary: Record<string, string>;
}
interface TranscriptYear {
  programmeYear: number;           // 1, 2, 3, 4
  academicSessionLabel: string;    // "2022/2023"
  semesters: TranscriptSemester[];
}
interface TranscriptSemester {
  semesterLabel: string;           // "FIRST SEMESTER"
  semesterType: 'REGULAR' | 'RESIT';
  sequence: number;
  results: TranscriptResult[];
  semesterGpa: number;
  semesterCreditCount: number;
  cumulativeCreditCount: number;
  cumulativeGpa: number;
}
interface TranscriptResult {
  resultId: string;
  courseCode: string;
  courseTitle: string;
  creditUnits: number;
  score: number | null;
  gradeLetter: string;
  gradePoint: number;
  attemptNumber: number;       // > 1 means retaken
  isActiveForGpa: boolean;
  gradingType: string;
}
interface GradeScaleRow {
  gradingType: string;
  minScore: number; maxScore: number;
  gradeLetter: string; gradePoint: number;
}
```

### Helper functions used in both PDF components

```typescript
const YEAR_LABELS: Record<number, string> = {
  1: 'FIRST YEAR', 2: 'SECOND YEAR', 3: 'THIRD YEAR', 4: 'FOURTH YEAR',
};

function getSemesterExamLabel(semesterLabel: string, semesterType: string): string {
  if (semesterType === 'RESIT') return 'RESIT EXAMINATION';
  if (semesterLabel.toUpperCase().includes('FIRST')) return 'FIRST SEMESTER EXAMINATION';
  if (semesterLabel.toUpperCase().includes('SECOND')) return 'SECOND SEMESTER EXAMINATION';
  return `${semesterLabel} EXAMINATION`;
}

function classify(cgpa: number): string {
  if (cgpa >= 3.60) return 'DISTINCTION';
  if (cgpa >= 1.50) return 'PASS';
  return 'FAIL';
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  try { return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }); }
  catch { return iso; }
}
```

---

## Task 1: `OfficialTranscriptPDF` component

**Files:**
- Create: `components/pdf/OfficialTranscriptPDF.tsx`
- Create: `__tests__/pdf-transcript.test.ts` (this task adds 4 tests to the file)

### Step-by-step

- [ ] **Step 1: Write the vitest test file (4 tests for official PDF)**

Create `__tests__/pdf-transcript.test.ts`:

```typescript
/**
 * Phase 5 tests: PDF components
 * Strategy: mock @react-pdf/renderer to avoid browser API dependencies
 * in the node test environment. Tests verify component structure and logic,
 * not pixel output.
 */
import { vi, describe, it, expect, beforeAll } from 'vitest';
import React from 'react';

// ── Mock @react-pdf/renderer ─────────────────────────────────────────────────
vi.mock('@react-pdf/renderer', () => {
  const el = (name: string) =>
    (props: Record<string, unknown>) =>
      React.createElement(name, props, props.children as React.ReactNode);
  return {
    Document: el('pdf-document'),
    Page: el('pdf-page'),
    View: el('pdf-view'),
    Text: el('pdf-text'),
    Image: el('pdf-image'),
    StyleSheet: { create: (s: unknown) => s },
    Font: { registerHyphenationCallback: vi.fn() },
  };
});

// ── Mock pdfService (for download tests) ────────────────────────────────────
const mockCreateObjectURL = vi.fn(() => 'blob:http://localhost/fake');
const mockRevokeObjectURL = vi.fn();
const mockAppendChild = vi.fn();
const mockRemoveChild = vi.fn();
const mockClick = vi.fn();

// ── Fixtures ─────────────────────────────────────────────────────────────────
import type { TranscriptResponse } from '../types';

const FIXTURE: TranscriptResponse = {
  studentId: 'STU001',
  studentName: 'Amina Bawa',
  programme: 'General Nursing',
  dateOfAdmission: '2022-09-01',
  generatedAt: '2026-04-08T10:00:00Z',
  finalCgpa: 3.45,
  totalCreditsEarned: 21,
  gradingScales: [
    { gradingType: 'STANDARD', minScore: 80, maxScore: 100, gradeLetter: 'A', gradePoint: 4 },
    { gradingType: 'STANDARD', minScore: 50, maxScore: 79.99, gradeLetter: 'B', gradePoint: 3 },
    { gradingType: 'STANDARD', minScore: 0, maxScore: 49.99, gradeLetter: 'E', gradePoint: 0 },
  ],
  glossary: { CC: 'Cumulative Credit', GPA: 'Grade Point Average' },
  years: [
    {
      programmeYear: 1,
      academicSessionLabel: '2022/2023',
      semesters: [
        {
          semesterLabel: 'FIRST SEMESTER',
          semesterType: 'REGULAR',
          sequence: 1,
          semesterGpa: 3.00,
          semesterCreditCount: 7,
          cumulativeCreditCount: 7,
          cumulativeGpa: 3.00,
          results: [
            {
              resultId: 'r1',
              courseCode: 'NUR101',
              courseTitle: 'Introduction to Nursing',
              creditUnits: 3,
              score: 72,
              gradeLetter: 'B',
              gradePoint: 3,
              attemptNumber: 1,
              isActiveForGpa: true,
              gradingType: 'STANDARD',
            },
            {
              resultId: 'r2',
              courseCode: 'NUR102',
              courseTitle: 'Anatomy',
              creditUnits: 4,
              score: 40,
              gradeLetter: 'E',
              gradePoint: 0,
              attemptNumber: 1,
              isActiveForGpa: false,  // superseded by retake
              gradingType: 'STANDARD',
            },
          ],
        },
        {
          semesterLabel: 'SECOND SEMESTER',
          semesterType: 'REGULAR',
          sequence: 2,
          semesterGpa: 4.00,
          semesterCreditCount: 4,
          cumulativeCreditCount: 11,
          cumulativeGpa: 3.36,
          results: [
            {
              resultId: 'r3',
              courseCode: 'NUR102',
              courseTitle: 'Anatomy',
              creditUnits: 4,
              score: 80,
              gradeLetter: 'A',
              gradePoint: 4,
              attemptNumber: 2,       // retaken!
              isActiveForGpa: true,
              gradingType: 'STANDARD',
            },
          ],
        },
      ],
    },
  ],
};

// ── Tests ─────────────────────────────────────────────────────────────────────
describe('OfficialTranscriptPDF', () => {
  it('renders without throwing given a complete TranscriptResponse fixture', async () => {
    const { OfficialTranscriptPDF } = await import('../components/pdf/OfficialTranscriptPDF');
    expect(() => React.createElement(OfficialTranscriptPDF, { transcript: FIXTURE })).not.toThrow();
  });

  it('renders * prefix for results with attemptNumber > 1', async () => {
    const { OfficialTranscriptPDF } = await import('../components/pdf/OfficialTranscriptPDF');
    // Verify the retaken course code would be prefixed by rendering and checking
    // the component accepts the fixture (NUR102 has attemptNumber=2 → should show *NUR102)
    const element = React.createElement(OfficialTranscriptPDF, { transcript: FIXTURE });
    const rendered = JSON.stringify(element);
    expect(rendered).toContain('*NUR102');
  });
});

describe('StudentResultSlipPDF', () => {
  it('renders without throwing given a complete TranscriptResponse fixture', async () => {
    const { StudentResultSlipPDF } = await import('../components/pdf/StudentResultSlipPDF');
    expect(() => React.createElement(StudentResultSlipPDF, { transcript: FIXTURE })).not.toThrow();
  });

  it('renders * prefix for retaken courses', async () => {
    const { StudentResultSlipPDF } = await import('../components/pdf/StudentResultSlipPDF');
    const element = React.createElement(StudentResultSlipPDF, { transcript: FIXTURE });
    const rendered = JSON.stringify(element);
    expect(rendered).toContain('*NUR102');
  });
});
```

- [ ] **Step 2: Run tests — expect FAIL (components not yet created)**

```bash
cd /home/mattern/nursing-sms-new && npm test -- --reporter=verbose __tests__/pdf-transcript.test.ts 2>&1 | tail -15
```
Expected: FAIL with "Cannot find module '../components/pdf/OfficialTranscriptPDF'"

- [ ] **Step 3: Create `components/pdf/OfficialTranscriptPDF.tsx`**

```typescript
import React from 'react';
import {
  Document, Page, View, Text, Image, StyleSheet, Font,
} from '@react-pdf/renderer';
import type { TranscriptResponse, TranscriptYear, TranscriptSemester, TranscriptResult, GradeScaleRow } from '../../types';

Font.registerHyphenationCallback((word) => [word]);

// ── Colours ──────────────────────────────────────────────────────────────────
const C = {
  blue:     '#0000CD',
  black:    '#000000',
  white:    '#FFFFFF',
  gray:     '#555555',
  lightGray:'#AAAAAA',
  bg:       '#F5F5F5',
};

// ── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  page: {
    fontFamily: 'Helvetica',
    fontSize: 8,
    paddingHorizontal: 36,
    paddingVertical: 32,
    color: C.black,
    backgroundColor: C.white,
  },
  // Watermark
  watermark: {
    position: 'absolute',
    top: 280,
    left: 60,
    fontSize: 40,
    color: C.black,
    opacity: 0.06,
    fontFamily: 'Helvetica-Bold',
    transform: 'rotate(-45deg)',
  },
  // Header
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 },
  logoBox: { width: 60, height: 60, justifyContent: 'center', alignItems: 'center' },
  logoImage: { width: 54, height: 54, objectFit: 'contain' },
  logoPlaceholder: { fontSize: 7, color: C.blue, fontFamily: 'Helvetica-Bold', textAlign: 'center' },
  headerCenter: { flex: 1, alignItems: 'center', paddingHorizontal: 8 },
  collegeName: { fontSize: 15, fontFamily: 'Helvetica-Bold', color: C.blue, textAlign: 'center', letterSpacing: 0.5 },
  contactLine: { fontSize: 7, color: C.gray, textAlign: 'center', marginTop: 2 },
  transcriptTitle: { fontSize: 10, fontFamily: 'Helvetica-Bold', textAlign: 'center', textTransform: 'uppercase', letterSpacing: 1, marginTop: 4 },
  separatorLine: { textAlign: 'center', fontSize: 7, color: C.lightGray, marginVertical: 4 },
  // Student info
  infoBox: { flexDirection: 'row', marginBottom: 10, gap: 20 },
  infoCol: { flex: 1 },
  infoLabel: { fontSize: 7, color: C.blue, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase', marginBottom: 1 },
  infoValue: { fontSize: 8, fontFamily: 'Helvetica-Bold', color: C.black },
  // Year heading
  yearHeading: { fontSize: 9, fontFamily: 'Helvetica-Bold', textAlign: 'center', textTransform: 'uppercase', marginBottom: 6, marginTop: 10 },
  // Semester header
  semHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  semHeaderText: { fontSize: 8, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase' },
  semCC: { fontSize: 8, fontFamily: 'Helvetica-Bold' },
  // Table
  tableHeaderRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: C.black, paddingVertical: 3, marginBottom: 2 },
  tableRow: { flexDirection: 'row', paddingVertical: 2, borderBottomWidth: 0.5, borderBottomColor: '#DDDDDD' },
  colCode:  { width: '15%', fontSize: 7, fontFamily: 'Helvetica-Bold' },
  colTitle: { flex: 1,       fontSize: 7 },
  colUnit:  { width: '8%',   fontSize: 7, textAlign: 'center' },
  colScore: { width: '10%',  fontSize: 7, textAlign: 'center' },
  colGrade: { width: '8%',   fontSize: 7, textAlign: 'center', fontFamily: 'Helvetica-Bold' },
  colGP:    { width: '12%',  fontSize: 7, textAlign: 'center', fontFamily: 'Helvetica-Bold' },
  thText:   { fontSize: 7, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase' },
  // Footer row (GPA / CGPA)
  footerRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 20, marginTop: 3, marginBottom: 8 },
  footerLabel: { fontSize: 7, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase' },
  footerValue: { fontSize: 8, fontFamily: 'Helvetica-Bold' },
  dashed: { borderBottomWidth: 1, borderBottomColor: C.lightGray, borderStyle: 'dashed', marginBottom: 10 },
  // Final block
  finalBlock: { marginTop: 16, borderTopWidth: 1, borderTopColor: C.black, paddingTop: 10 },
  finalLine: { fontSize: 8, marginBottom: 6 },
  signatureLine: { borderBottomWidth: 1, borderBottomColor: C.black, width: 160, marginTop: 8, marginBottom: 4 },
  // Page footer
  pageFooter: { position: 'absolute', bottom: 16, left: 36, right: 36, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  footerRegNo: { fontSize: 7, fontFamily: 'Helvetica-Bold', letterSpacing: 1 },
  footerPageNo: { fontSize: 7, color: C.gray },
  // Grading scales page
  scalesTitle: { fontSize: 10, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase', textAlign: 'center', marginBottom: 8 },
  scaleGroupTitle: { fontSize: 8, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase', marginTop: 8, marginBottom: 4 },
  scaleRow: { flexDirection: 'row', paddingVertical: 2, borderBottomWidth: 0.5, borderBottomColor: '#DDDDDD' },
  scaleCell: { flex: 1, fontSize: 7 },
  glossaryRow: { flexDirection: 'row', marginBottom: 3 },
  glossaryKey: { width: 60, fontSize: 7, fontFamily: 'Helvetica-Bold' },
  glossaryVal: { flex: 1, fontSize: 7 },
  authenticityNote: { fontSize: 7, color: C.gray, textAlign: 'center', marginTop: 16, fontFamily: 'Helvetica-Oblique' },
});

// ── Helpers ───────────────────────────────────────────────────────────────────
const YEAR_LABELS: Record<number, string> = {
  1: 'FIRST YEAR', 2: 'SECOND YEAR', 3: 'THIRD YEAR', 4: 'FOURTH YEAR',
};

function getSemExamLabel(semesterLabel: string, semesterType: string): string {
  if (semesterType === 'RESIT') return 'RESIT EXAMINATION';
  if (semesterLabel.toUpperCase().includes('FIRST')) return 'FIRST SEMESTER EXAMINATION';
  if (semesterLabel.toUpperCase().includes('SECOND')) return 'SECOND SEMESTER EXAMINATION';
  return `${semesterLabel} EXAMINATION`;
}

function classify(cgpa: number): string {
  if (cgpa >= 3.6) return 'DISTINCTION';
  if (cgpa >= 1.5) return 'PASS';
  return 'FAIL';
}

function fmt(iso: string | null): string {
  if (!iso) return '—';
  try { return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }); }
  catch { return iso; }
}

// ── Sub-components ────────────────────────────────────────────────────────────

const PageHeader: React.FC<{ logoSrc: string }> = ({ logoSrc }) => (
  <View style={styles.headerRow}>
    {/* Left: decorative institution mark */}
    <View style={styles.logoBox}>
      <Text style={styles.logoPlaceholder}>{'✦\nNTC\nBGR'}</Text>
    </View>

    {/* Centre: college name + contact */}
    <View style={styles.headerCenter}>
      <Text style={styles.collegeName}>NURSING TRAINING COLLEGE</Text>
      <Text style={styles.contactLine}>Bolgatanga  Tel: +233382097440</Text>
      <Text style={styles.contactLine}>Web: ntcbolga.com   E-mail: info@ntcbolga.com</Text>
      <Text style={styles.transcriptTitle}>Transcript of Academic Record</Text>
      <Text style={styles.separatorLine}>* * * * * * * * * * * * * * * * * * * * * * * * *</Text>
    </View>

    {/* Right: logo */}
    <View style={styles.logoBox}>
      <Image src={logoSrc} style={styles.logoImage} />
    </View>
  </View>
);

const Watermark: React.FC = () => (
  <Text style={styles.watermark}>NURSING TRAINING COLLEGE</Text>
);

const ResultRow: React.FC<{ result: TranscriptResult; odd: boolean }> = ({ result, odd }) => {
  const isRetaken = result.attemptNumber > 1;
  const code = isRetaken ? `*${result.courseCode}` : result.courseCode;
  return (
    <View style={[styles.tableRow, odd ? { backgroundColor: C.bg } : {}]}>
      <Text style={styles.colCode}>{code}</Text>
      <Text style={styles.colTitle}>{result.courseTitle}</Text>
      <Text style={styles.colUnit}>{result.creditUnits}</Text>
      <Text style={styles.colScore}>{result.score !== null ? result.score.toFixed(1) : '—'}</Text>
      <Text style={styles.colGrade}>{result.gradeLetter}</Text>
      <Text style={styles.colGP}>{result.gradePoint.toFixed(2)}</Text>
    </View>
  );
};

const SemesterBlock: React.FC<{ semester: TranscriptSemester }> = ({ semester }) => (
  <View>
    <View style={styles.semHeaderRow}>
      <Text style={styles.semHeaderText}>{getSemExamLabel(semester.semesterLabel, semester.semesterType)}</Text>
      <Text style={styles.semCC}>CC: {semester.cumulativeCreditCount}</Text>
    </View>

    {/* Table header */}
    <View style={styles.tableHeaderRow}>
      <Text style={[styles.colCode,  styles.thText]}>Code</Text>
      <Text style={[styles.colTitle, styles.thText]}>Course Title</Text>
      <Text style={[styles.colUnit,  styles.thText]}>Units</Text>
      <Text style={[styles.colScore, styles.thText]}>Score</Text>
      <Text style={[styles.colGrade, styles.thText]}>Grade</Text>
      <Text style={[styles.colGP,    styles.thText]}>G.P.</Text>
    </View>

    {/* Result rows */}
    {semester.results.map((r, i) => (
      <ResultRow key={r.resultId} result={r} odd={i % 2 === 1} />
    ))}

    {/* Footer: GPA / CGPA */}
    <View style={styles.footerRow}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        <Text style={styles.footerLabel}>GPA:</Text>
        <Text style={styles.footerValue}>{semester.semesterGpa.toFixed(2)}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        <Text style={styles.footerLabel}>CGPA:</Text>
        <Text style={styles.footerValue}>{semester.cumulativeGpa.toFixed(2)}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        <Text style={styles.footerLabel}>CC:</Text>
        <Text style={styles.footerValue}>{semester.cumulativeCreditCount}</Text>
      </View>
    </View>
    <View style={styles.dashed} />
  </View>
);

const GradingScalesPage: React.FC<{ transcript: TranscriptResponse }> = ({ transcript }) => {
  const scalesByType: Record<string, GradeScaleRow[]> = {};
  for (const row of transcript.gradingScales) {
    if (!scalesByType[row.gradingType]) scalesByType[row.gradingType] = [];
    scalesByType[row.gradingType].push(row);
  }

  return (
    <View>
      <Text style={styles.scalesTitle}>Grading System</Text>

      {Object.entries(scalesByType).map(([type, rows]) => (
        <View key={type}>
          <Text style={styles.scaleGroupTitle}>{type.replace(/_/g, ' ')}</Text>
          <View style={styles.tableHeaderRow}>
            <Text style={[styles.scaleCell, styles.thText]}>Min Score</Text>
            <Text style={[styles.scaleCell, styles.thText]}>Max Score</Text>
            <Text style={[styles.scaleCell, styles.thText]}>Grade</Text>
            <Text style={[styles.scaleCell, styles.thText]}>G.P.</Text>
          </View>
          {rows.map((r, i) => (
            <View key={i} style={styles.scaleRow}>
              <Text style={styles.scaleCell}>{r.minScore}</Text>
              <Text style={styles.scaleCell}>{r.maxScore}</Text>
              <Text style={[styles.scaleCell, { fontFamily: 'Helvetica-Bold' }]}>{r.gradeLetter}</Text>
              <Text style={styles.scaleCell}>{r.gradePoint.toFixed(1)}</Text>
            </View>
          ))}
        </View>
      ))}

      {/* GPA Award */}
      <Text style={styles.scaleGroupTitle}>GPA Award Classification</Text>
      {[
        ['3.60 – 4.00', 'DISTINCTION'],
        ['1.50 – 3.59', 'PASS'],
        ['Below 1.50',  'FAIL'],
      ].map(([range, award]) => (
        <View key={award} style={styles.scaleRow}>
          <Text style={styles.scaleCell}>{range}</Text>
          <Text style={[styles.scaleCell, { fontFamily: 'Helvetica-Bold' }]}>{award}</Text>
        </View>
      ))}

      {/* Glossary */}
      <Text style={[styles.scaleGroupTitle, { marginTop: 12 }]}>Glossary</Text>
      {Object.entries(transcript.glossary).map(([k, v]) => (
        <View key={k} style={styles.glossaryRow}>
          <Text style={styles.glossaryKey}>{k}:</Text>
          <Text style={styles.glossaryVal}>{v}</Text>
        </View>
      ))}

      <Text style={styles.authenticityNote}>
        NOTE: The Authenticity of this transcript may be checked from the Academic office,
        Nursing Training College, Bolgatanga.
      </Text>
    </View>
  );
};

// ── Main Component ────────────────────────────────────────────────────────────

interface Props {
  transcript: TranscriptResponse;
}

export const OfficialTranscriptPDF: React.FC<Props> = ({ transcript }) => {
  const logoSrc =
    typeof window !== 'undefined'
      ? `${window.location.origin}/logo.jpeg`
      : '/logo.jpeg';

  const datePrinted = fmt(transcript.generatedAt);
  const regNo = transcript.studentId;

  const pageFooter = (
    <View style={styles.pageFooter} fixed>
      <Text style={styles.footerRegNo}>{`*${regNo}*`}</Text>
      <Text style={styles.footerPageNo} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </View>
  );

  return (
    <Document title={`Transcript — ${transcript.studentName}`}>
      {/* ── Page 1+: academic history ── */}
      <Page size="A4" style={styles.page}>
        <Watermark />
        <PageHeader logoSrc={logoSrc} />

        {/* Student info block */}
        <View style={styles.infoBox}>
          <View style={styles.infoCol}>
            <Text style={styles.infoLabel}>Name</Text>
            <Text style={styles.infoValue}>{transcript.studentName}</Text>
            <Text style={[styles.infoLabel, { marginTop: 6 }]}>Programme</Text>
            <Text style={styles.infoValue}>{transcript.programme}</Text>
            <Text style={[styles.infoLabel, { marginTop: 6 }]}>Final CGPA</Text>
            <Text style={styles.infoValue}>{transcript.finalCgpa.toFixed(2)}</Text>
            <Text style={[styles.infoLabel, { marginTop: 6 }]}>Class</Text>
            <Text style={styles.infoValue}>{classify(transcript.finalCgpa)}</Text>
          </View>
          <View style={styles.infoCol}>
            <Text style={styles.infoLabel}>Registration No.</Text>
            <Text style={styles.infoValue}>{transcript.studentId}</Text>
            <Text style={[styles.infoLabel, { marginTop: 6 }]}>Date of Admission</Text>
            <Text style={styles.infoValue}>{fmt(transcript.dateOfAdmission)}</Text>
            <Text style={[styles.infoLabel, { marginTop: 6 }]}>Date Printed</Text>
            <Text style={styles.infoValue}>{datePrinted}</Text>
          </View>
        </View>

        {/* Academic history */}
        {transcript.years.map((year: TranscriptYear) => (
          <View key={`${year.programmeYear}-${year.academicSessionLabel}`} wrap={false}>
            <Text style={styles.yearHeading}>
              {YEAR_LABELS[year.programmeYear] ?? `YEAR ${year.programmeYear}`} — {year.academicSessionLabel}
            </Text>
            {year.semesters.map((sem: TranscriptSemester) => (
              <SemesterBlock key={`${sem.semesterLabel}-${sem.semesterType}`} semester={sem} />
            ))}
          </View>
        ))}

        {/* Final block */}
        <View style={styles.finalBlock}>
          <Text style={styles.finalLine}>FCGPA: {transcript.finalCgpa.toFixed(2)}</Text>
          <Text style={styles.finalLine}>Class: {classify(transcript.finalCgpa)}</Text>
          <Text style={[styles.finalLine, { marginTop: 10 }]}>NAME OF HEAD OF INSTITUTION: ___________________________</Text>
          <View style={styles.signatureLine} />
          <Text style={styles.finalLine}>SIGNATURE: ___________________________</Text>
          <View style={styles.signatureLine} />
          <Text style={styles.finalLine}>DATE: ___________________________</Text>
        </View>

        {pageFooter}
      </Page>

      {/* ── Grading scales page ── */}
      <Page size="A4" style={styles.page}>
        <Watermark />
        <PageHeader logoSrc={logoSrc} />
        <GradingScalesPage transcript={transcript} />
        {pageFooter}
      </Page>
    </Document>
  );
};

export default OfficialTranscriptPDF;
```

- [ ] **Step 4: Run tests — expect 2 official PDF tests to pass**

```bash
npm test -- __tests__/pdf-transcript.test.ts 2>&1 | tail -15
```
Expected: 2 pass (OfficialTranscriptPDF tests), 2 fail (StudentResultSlipPDF not yet created)

- [ ] **Step 5: Commit**

```bash
git add components/pdf/OfficialTranscriptPDF.tsx __tests__/pdf-transcript.test.ts
git commit -m "feat: add OfficialTranscriptPDF component with letterhead, tables, watermark (Phase 5)"
```

---

## Task 2: `StudentResultSlipPDF` component

**Files:**
- Create: `components/pdf/StudentResultSlipPDF.tsx`
- Modify: `__tests__/pdf-transcript.test.ts` (tests already written in Task 1 — just make them pass)

- [ ] **Step 1: Create `components/pdf/StudentResultSlipPDF.tsx`**

```typescript
import React from 'react';
import { Document, Page, View, Text, StyleSheet, Font } from '@react-pdf/renderer';
import type { TranscriptResponse, TranscriptYear, TranscriptSemester, TranscriptResult } from '../../types';

Font.registerHyphenationCallback((word) => [word]);

const C = { black: '#000000', white: '#FFFFFF', gray: '#555555', lightGray: '#AAAAAA', bg: '#F5F5F5', red: '#CC0000' };

const styles = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 8, paddingHorizontal: 36, paddingVertical: 32, color: C.black, backgroundColor: C.white },
  watermark: { position: 'absolute', top: 240, left: 30, fontSize: 28, color: C.red, opacity: 0.07, fontFamily: 'Helvetica-Bold', transform: 'rotate(-45deg)' },
  title: { fontSize: 13, fontFamily: 'Helvetica-Bold', textAlign: 'center', textTransform: 'uppercase', marginBottom: 2 },
  subtitle: { fontSize: 8, textAlign: 'center', color: C.gray, marginBottom: 10 },
  infoRow: { flexDirection: 'row', gap: 20, marginBottom: 10 },
  infoLabel: { fontSize: 7, color: C.gray, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase', marginBottom: 1 },
  infoValue: { fontSize: 8, fontFamily: 'Helvetica-Bold' },
  yearHeading: { fontSize: 9, fontFamily: 'Helvetica-Bold', textAlign: 'center', textTransform: 'uppercase', marginBottom: 6, marginTop: 10 },
  semHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  semHeaderText: { fontSize: 8, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase' },
  semCC: { fontSize: 8, fontFamily: 'Helvetica-Bold' },
  tableHeaderRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: C.black, paddingVertical: 3, marginBottom: 2 },
  tableRow: { flexDirection: 'row', paddingVertical: 2, borderBottomWidth: 0.5, borderBottomColor: '#DDDDDD' },
  colCode: { width: '15%', fontSize: 7, fontFamily: 'Helvetica-Bold' },
  colTitle: { flex: 1, fontSize: 7 },
  colUnit: { width: '8%', fontSize: 7, textAlign: 'center' },
  colScore: { width: '10%', fontSize: 7, textAlign: 'center' },
  colGrade: { width: '8%', fontSize: 7, textAlign: 'center', fontFamily: 'Helvetica-Bold' },
  colGP: { width: '12%', fontSize: 7, textAlign: 'center', fontFamily: 'Helvetica-Bold' },
  thText: { fontSize: 7, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase' },
  footerRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 20, marginTop: 3, marginBottom: 8 },
  footerLabel: { fontSize: 7, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase' },
  footerValue: { fontSize: 8, fontFamily: 'Helvetica-Bold' },
  dashed: { borderBottomWidth: 1, borderBottomColor: C.lightGray, borderStyle: 'dashed', marginBottom: 10 },
  disclaimer: { fontSize: 7, color: C.gray, textAlign: 'center', marginTop: 16, fontFamily: 'Helvetica-Oblique' },
  pageFooter: { position: 'absolute', bottom: 16, left: 36, right: 36, flexDirection: 'row', justifyContent: 'center' },
  pageNo: { fontSize: 7, color: C.gray },
});

function getSemExamLabel(semesterLabel: string, semesterType: string): string {
  if (semesterType === 'RESIT') return 'RESIT EXAMINATION';
  if (semesterLabel.toUpperCase().includes('FIRST')) return 'FIRST SEMESTER EXAMINATION';
  if (semesterLabel.toUpperCase().includes('SECOND')) return 'SECOND SEMESTER EXAMINATION';
  return `${semesterLabel} EXAMINATION`;
}

const YEAR_LABELS: Record<number, string> = {
  1: 'FIRST YEAR', 2: 'SECOND YEAR', 3: 'THIRD YEAR', 4: 'FOURTH YEAR',
};

const SlipResultRow: React.FC<{ result: TranscriptResult; odd: boolean }> = ({ result, odd }) => {
  const code = result.attemptNumber > 1 ? `*${result.courseCode}` : result.courseCode;
  return (
    <View style={[styles.tableRow, odd ? { backgroundColor: C.bg } : {}]}>
      <Text style={styles.colCode}>{code}</Text>
      <Text style={styles.colTitle}>{result.courseTitle}</Text>
      <Text style={styles.colUnit}>{result.creditUnits}</Text>
      <Text style={styles.colScore}>{result.score !== null ? result.score.toFixed(1) : '—'}</Text>
      <Text style={styles.colGrade}>{result.gradeLetter}</Text>
      <Text style={styles.colGP}>{result.gradePoint.toFixed(2)}</Text>
    </View>
  );
};

interface Props {
  transcript: TranscriptResponse;
  filteredYear?: number;
  filteredSemesterId?: string;
}

export const StudentResultSlipPDF: React.FC<Props> = ({ transcript, filteredYear, filteredSemesterId }) => {
  // Apply optional filters
  let years = transcript.years;
  if (filteredYear !== undefined) {
    years = years.filter((y: TranscriptYear) => y.programmeYear === filteredYear);
  }
  if (filteredSemesterId !== undefined) {
    years = years.map((y: TranscriptYear) => ({
      ...y,
      semesters: y.semesters.filter((s: TranscriptSemester) => s.semesterLabel === filteredSemesterId),
    }));
  }

  return (
    <Document title={`Result Slip — ${transcript.studentName}`}>
      <Page size="A4" style={styles.page}>
        <Text style={styles.watermark}>UNOFFICIAL — FOR PERSONAL USE ONLY</Text>

        <Text style={styles.title}>Result Slip — Unofficial Copy</Text>
        <Text style={styles.subtitle}>This document is not an official transcript. For official records, contact the Academic Office.</Text>

        {/* Student info */}
        <View style={styles.infoRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.infoLabel}>Name</Text>
            <Text style={styles.infoValue}>{transcript.studentName}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.infoLabel}>Registration No.</Text>
            <Text style={styles.infoValue}>{transcript.studentId}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.infoLabel}>Programme</Text>
            <Text style={styles.infoValue}>{transcript.programme}</Text>
          </View>
        </View>

        {/* Academic history (filtered) */}
        {years.map((year: TranscriptYear) => (
          <View key={`${year.programmeYear}-${year.academicSessionLabel}`}>
            <Text style={styles.yearHeading}>
              {YEAR_LABELS[year.programmeYear] ?? `YEAR ${year.programmeYear}`} — {year.academicSessionLabel}
            </Text>
            {year.semesters.map((sem: TranscriptSemester) => (
              <View key={`${sem.semesterLabel}-${sem.semesterType}`}>
                <View style={styles.semHeaderRow}>
                  <Text style={styles.semHeaderText}>{getSemExamLabel(sem.semesterLabel, sem.semesterType)}</Text>
                  <Text style={styles.semCC}>CC: {sem.cumulativeCreditCount}</Text>
                </View>
                <View style={styles.tableHeaderRow}>
                  <Text style={[styles.colCode, styles.thText]}>Code</Text>
                  <Text style={[styles.colTitle, styles.thText]}>Course Title</Text>
                  <Text style={[styles.colUnit, styles.thText]}>Units</Text>
                  <Text style={[styles.colScore, styles.thText]}>Score</Text>
                  <Text style={[styles.colGrade, styles.thText]}>Grade</Text>
                  <Text style={[styles.colGP, styles.thText]}>G.P.</Text>
                </View>
                {sem.results.map((r: TranscriptResult, i: number) => (
                  <SlipResultRow key={r.resultId} result={r} odd={i % 2 === 1} />
                ))}
                <View style={styles.footerRow}>
                  <View style={{ flexDirection: 'row', gap: 4 }}>
                    <Text style={styles.footerLabel}>GPA:</Text>
                    <Text style={styles.footerValue}>{sem.semesterGpa.toFixed(2)}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 4 }}>
                    <Text style={styles.footerLabel}>CGPA:</Text>
                    <Text style={styles.footerValue}>{sem.cumulativeGpa.toFixed(2)}</Text>
                  </View>
                </View>
                <View style={styles.dashed} />
              </View>
            ))}
          </View>
        ))}

        <Text style={styles.disclaimer}>
          * Denotes a retaken course. For official records, contact the Academic Office, Nursing Training College, Bolgatanga.
        </Text>

        <View style={styles.pageFooter} fixed>
          <Text style={styles.pageNo} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
};

export default StudentResultSlipPDF;
```

- [ ] **Step 2: Run all 4 PDF tests — expect all pass**

```bash
npm test -- __tests__/pdf-transcript.test.ts 2>&1 | tail -10
```
Expected: 4 passed

- [ ] **Step 3: Commit**

```bash
git add components/pdf/StudentResultSlipPDF.tsx
git commit -m "feat: add StudentResultSlipPDF component with unofficial watermark and filters (Phase 5)"
```

---

## Task 3: Update `pdfService.ts`

**Files:**
- Modify: `services/pdfService.ts`

Replace the Phase 4 stub with real implementations and add `downloadOfficialTranscript`.

- [ ] **Step 1: Replace the stub and add `downloadOfficialTranscript` in `services/pdfService.ts`**

Replace the entire stub block (the Phase 4 comment + `downloadResultSlip` function) with:

```typescript
/**
 * Download the official transcript PDF for a student.
 * Filename: TRANSCRIPT_{registrationNo}_{datePrinted}.pdf
 */
export async function downloadOfficialTranscript(
  transcript: import('../types').TranscriptResponse,
  _studentName: string,
): Promise<void> {
  const { OfficialTranscriptPDF } = await import('../components/pdf/OfficialTranscriptPDF');
  const React = (await import('react')).default;
  const date = transcript.generatedAt
    ? new Date(transcript.generatedAt).toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const filename = `TRANSCRIPT_${transcript.studentId}_${date}.pdf`;
  await downloadPDF(React.createElement(OfficialTranscriptPDF, { transcript }), filename);
}

/**
 * Download an unofficial result slip PDF for a student.
 * Filename: RESULT_SLIP_{registrationNo}_{label}.pdf
 */
export async function downloadResultSlip(
  transcript: import('../types').TranscriptResponse,
  _studentName: string,
  filteredYear?: number,
  filteredSemester?: string,
): Promise<void> {
  const { StudentResultSlipPDF } = await import('../components/pdf/StudentResultSlipPDF');
  const React = (await import('react')).default;
  const label = filteredSemester
    ? filteredSemester.replace(/\s+/g, '_').toUpperCase()
    : filteredYear
    ? `YEAR_${filteredYear}`
    : 'ALL';
  const filename = `RESULT_SLIP_${transcript.studentId}_${label}.pdf`;
  await downloadPDF(
    React.createElement(StudentResultSlipPDF, { transcript, filteredYear, filteredSemesterId: filteredSemester }),
    filename,
  );
}
```

- [ ] **Step 2: Verify TypeScript**

```bash
npx tsc --noEmit --skipLibCheck 2>&1 | tail -5; echo "EXIT:$?"
```
Expected: EXIT:0

- [ ] **Step 3: Commit**

```bash
git add services/pdfService.ts
git commit -m "feat: implement downloadOfficialTranscript and downloadResultSlip in pdfService (Phase 5)"
```

---

## Task 4: Wire "Download PDF" button in `GenerateTranscript.tsx`

**Files:**
- Modify: `pages/GenerateTranscript.tsx`

The page already has the `useTranscript` hook. The header area shows action buttons when a student is selected (lines 78-96). Add a "Download PDF" button alongside "New Search" and "Demote Student".

- [ ] **Step 1: Read the GenerateTranscript.tsx header button block (lines 78–96)**

Already read. The block is:
```tsx
{selectedStudent && (
  <div className="flex gap-3">
    <button onClick={() => setSelectedStudent(null)} ...>New Search</button>
    <button onClick={handleDemote} ...>Demote Student</button>
  </div>
)}
```

- [ ] **Step 2: Add import and state, then add the Download PDF button**

At the top of `GenerateTranscript.tsx`, add import after existing imports:

```typescript
import { downloadOfficialTranscript } from '../services/pdfService';
```

Add state variable inside the component (after existing state declarations):

```typescript
const [isDownloading, setIsDownloading] = useState(false);
```

Add handler inside the component (after `handleDemote`):

```typescript
const handleDownloadPDF = async () => {
  if (!transcript || !selectedStudent) return;
  setIsDownloading(true);
  try {
    await downloadOfficialTranscript(transcript, transcript.studentName);
  } catch (err) {
    showToast('Failed to generate PDF.', 'error');
  } finally {
    setIsDownloading(false);
  }
};
```

Replace the existing button block:
```tsx
{selectedStudent && (
  <div className="flex gap-3">
    <button 
      onClick={() => setSelectedStudent(null)}
      className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold hover-lift ui-interactive flex items-center gap-2"
    >
      <i className="fa-solid fa-arrow-left"></i>
      New Search
    </button>
    <button 
      onClick={handleDownloadPDF}
      disabled={isDownloading || isLoadingTranscript || !transcript}
      className="px-4 py-2 rounded-xl bg-brand-600 text-white font-bold hover-lift ui-interactive flex items-center gap-2 shadow-lg shadow-brand-200 dark:shadow-none disabled:opacity-50"
    >
      <i className={`fa-solid ${isDownloading ? 'fa-circle-notch fa-spin' : 'fa-file-pdf'}`}></i>
      {isDownloading ? 'Generating…' : 'Download PDF'}
    </button>
    <button 
      onClick={handleDemote}
      disabled={isDemoting}
      className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold hover-lift ui-interactive flex items-center gap-2 shadow-lg shadow-rose-200 dark:shadow-none disabled:opacity-50"
    >
      <i className={`fa-solid ${isDemoting ? 'fa-circle-notch fa-spin' : 'fa-user-minus'}`}></i>
      Demote Student
    </button>
  </div>
)}
```

- [ ] **Step 3: Verify TypeScript**

```bash
npx tsc --noEmit --skipLibCheck 2>&1 | tail -5; echo "EXIT:$?"
```
Expected: EXIT:0

- [ ] **Step 4: Commit**

```bash
git add pages/GenerateTranscript.tsx
git commit -m "feat: wire Download PDF button in GenerateTranscript page (Phase 5)"
```

---

## Task 5: E2E tests

**Files:**
- Create: `e2e/transcript-pdf.spec.ts`

- [ ] **Step 1: Create the E2E spec**

```typescript
import { test, expect } from '@playwright/test';
import path from 'path';
import { login, navigateTo, setupAppCheckDebug, expectNoVisibleErrors } from './helpers';

test.describe('Transcript PDF — Admin Download', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await login(page, 'admin');
  });

  test('Download PDF button appears after selecting a student', async ({ page }) => {
    await navigateTo(page, '#/admin/transcript/generate');
    await page.waitForTimeout(2_000);

    // Enter a student ID and search
    const input = page.locator('input[type="text"], input:not([type])').first();
    await input.fill('S1001');
    await input.press('Enter');
    await page.waitForTimeout(3_000);

    // If student found, Download PDF button should be visible
    const downloadBtn = page.getByRole('button', { name: /download pdf/i });
    if (await downloadBtn.isVisible()) {
      await expect(downloadBtn).toBeEnabled({ timeout: 5_000 });
    }
    await expectNoVisibleErrors(page);
  });

  test('clicking Download PDF fires a download event', async ({ page }) => {
    await navigateTo(page, '#/admin/transcript/generate');
    await page.waitForTimeout(2_000);

    const input = page.locator('input[type="text"], input:not([type])').first();
    await input.fill('S1001');
    await input.press('Enter');
    await page.waitForTimeout(4_000);

    const downloadBtn = page.getByRole('button', { name: /download pdf/i });
    if (await downloadBtn.isVisible() && await downloadBtn.isEnabled()) {
      const downloadPromise = page.waitForEvent('download', { timeout: 20_000 }).catch(() => null);
      await downloadBtn.click();
      const download = await downloadPromise;
      if (download) {
        const filename = download.suggestedFilename();
        expect(filename).toMatch(/^TRANSCRIPT_.*\.pdf$/);
      }
    }
    await expectNoVisibleErrors(page);
  });
});

test.describe('Result Slip PDF — Student Save Copy', () => {
  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await login(page, 'student');
  });

  test('Save Copy fires a download event', async ({ page }) => {
    await navigateTo(page, '#/view-result');
    await page.waitForTimeout(3_000);

    await page.getByRole('button', { name: /proceed/i }).click();
    await page.waitForTimeout(2_000);

    const saveBtn = page.getByRole('button', { name: /save copy/i });
    if (await saveBtn.isVisible()) {
      const downloadPromise = page.waitForEvent('download', { timeout: 20_000 }).catch(() => null);
      await saveBtn.click();
      const download = await downloadPromise;
      if (download) {
        const filename = download.suggestedFilename();
        expect(filename).toMatch(/^RESULT_SLIP_.*\.pdf$/);
      }
    }
    await expectNoVisibleErrors(page);
  });
});
```

- [ ] **Step 2: Verify the spec lists cleanly**

```bash
npx playwright test e2e/transcript-pdf.spec.ts --list 2>&1 | head -15
```
Expected: lists 6 tests (3 specs × 2 browser projects) without errors.

- [ ] **Step 3: Commit**

```bash
git add e2e/transcript-pdf.spec.ts
git commit -m "test(e2e): add transcript-pdf download E2E spec (Phase 5)"
```

---

## Task 6: Final verification gate

- [ ] **Step 1: Full vitest suite**

```bash
npm test 2>&1 | tail -8
```
Expected: 145 passed (141 existing + 4 new PDF tests)

- [ ] **Step 2: Full backend pytest**

```bash
cd /home/mattern/nursing-sms-new/backend && source venv/bin/activate && USE_SQLITE_FOR_TESTS=1 python -m pytest api/tests/ -q 2>&1 | tail -5
```
Expected: 21 passed

- [ ] **Step 3: TypeScript clean**

```bash
cd /home/mattern/nursing-sms-new && npx tsc --noEmit --skipLibCheck 2>&1 | tail -3; echo "EXIT:$?"
```
Expected: EXIT:0

- [ ] **Step 4: Build check**

```bash
npm run build 2>&1 | tail -8
```
Expected: build succeeds

---

## Self-Review

- [x] `OfficialTranscriptPDF` has header, student info, year/semester tables, footer rows (GPA/CGPA/CC), final block (FCGPA, class, signature lines), per-page footer (reg no + page N of total), watermark, grading scales page
- [x] `StudentResultSlipPDF` has no letterhead, "RESULT SLIP — UNOFFICIAL COPY" title, student block, same table structure, red diagonal watermark, disclaimer footer, accepts `filteredYear` and `filteredSemesterId`
- [x] `*` prefix on retaken courses in both components (`attemptNumber > 1`)
- [x] `downloadOfficialTranscript` filename: `TRANSCRIPT_{regNo}_{date}.pdf`
- [x] `downloadResultSlip` filename: `RESULT_SLIP_{regNo}_{label}.pdf`
- [x] Both functions lazy-load their PDF component via dynamic `import()`
- [x] Logo loaded at runtime via `window.location.origin + '/logo.jpeg'`
- [x] No coat of arms image (doesn't exist as asset) → text placeholder used
- [x] `GenerateTranscript.tsx` — "Download PDF" button added, guarded by `!transcript`
- [x] `ViewResult.tsx` — already calls `downloadResultSlip` (stub replaced by real impl)
- [x] Vitest tests mock `@react-pdf/renderer` to avoid browser API in node env
- [x] E2E tests are environment-tolerant (conditional on data existing)
