/**
 * Phase 5 tests: PDF components
 * Strategy: mock @react-pdf/renderer to avoid browser API dependencies
 * in the node test environment. Tests verify component structure and logic,
 * not pixel output.
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// ── Mocks ─────────────────────────────────────────────────────────────────────
vi.mock('../services/auditService', () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../firebaseConfig', () => ({ auth: { currentUser: { uid: 'test-uid' } } }));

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
    pdf: () => ({ toBlob: async () => new Blob(['%PDF'], { type: 'application/pdf' }) }),
  };
});

// ── Fixtures ──────────────────────────────────────────────────────────────────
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
  institution: {
    name: 'Bolgatanga Nursing Training College',
    address: 'P.O. Box 45, Bolgatanga',
    contact: '+233000000000',
    website: 'ntcbolga.edu.gh',
    email: 'registrar@ntcbolga.edu.gh',
    headOfInstitution: 'The Principal',
  },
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
              isActiveForGpa: false,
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
              attemptNumber: 2,       // retaken — should render as *NUR102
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
    const element = React.createElement(OfficialTranscriptPDF, { transcript: FIXTURE });
    const rendered = renderToStaticMarkup(element);
    expect(rendered).toContain('*NUR102');
  });

  it('renders institution settings used on official documents', async () => {
    const { OfficialTranscriptPDF } = await import('../components/pdf/OfficialTranscriptPDF');
    const element = React.createElement(OfficialTranscriptPDF, { transcript: FIXTURE });
    const rendered = renderToStaticMarkup(element);
    expect(rendered).toContain('BOLGATANGA NURSING TRAINING COLLEGE');
    expect(rendered).toContain('P.O. Box 45, Bolgatanga');
    expect(rendered).toContain('registrar@ntcbolga.edu.gh');
    expect(rendered).toContain('The Principal');
  });
});

describe('StudentResultSlipPDF', () => {
  it('renders without throwing given a complete TranscriptResponse fixture', async () => {
    const { StudentResultSlipPDF } = await import('../components/pdf/StudentResultSlipPDF');
    expect(() => React.createElement(StudentResultSlipPDF, { transcript: FIXTURE, filteredYear: null, filteredSemesterId: null })).not.toThrow();
  });

  it('renders * prefix for retaken courses', async () => {
    const { StudentResultSlipPDF } = await import('../components/pdf/StudentResultSlipPDF');
    const element = React.createElement(StudentResultSlipPDF, { transcript: FIXTURE, filteredYear: null, filteredSemesterId: null });
    const rendered = renderToStaticMarkup(element);
    expect(rendered).toContain('*NUR102');
  });
});

describe('pdfService download functions', () => {
  let anchorClick: ReturnType<typeof vi.fn>;
  let anchor: { href: string; download: string; click: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    anchorClick = vi.fn();
    anchor = { href: '', download: '', click: anchorClick };
    // Spy on URL static methods without replacing the constructor
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fake-url');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    // Define document in Node environment
    Object.defineProperty(global, 'document', {
      value: {
        createElement: vi.fn(() => anchor),
        body: { appendChild: vi.fn(), removeChild: vi.fn() },
      },
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('downloadOfficialTranscript triggers a browser download with correct filename pattern', async () => {
    const { downloadOfficialTranscript } = await import('../services/pdfService');
    await downloadOfficialTranscript(FIXTURE, FIXTURE.studentName);
    expect(anchorClick).toHaveBeenCalledOnce();
    expect(anchor.download).toMatch(/^TRANSCRIPT_STU001_\d{8}\.pdf$/);
  });

  it('downloadResultSlip triggers a browser download with correct filename pattern', async () => {
    const { downloadResultSlip } = await import('../services/pdfService');
    await downloadResultSlip(FIXTURE, FIXTURE.studentName);
    expect(anchorClick).toHaveBeenCalledOnce();
    expect(anchor.download).toMatch(/^RESULT_SLIP_STU001_ALL\.pdf$/);
  });
});
