/**
 * Course Manager academic-period workflow surface.
 *
 * This locks down the semester setup controls that the live browser workflow
 * walks before mounting, assigning, and opening registration.
 */
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import AcademicPeriodWorkflowPanel from '../components/admin/AcademicPeriodWorkflowPanel';
import type { AcademicSession, Semester } from '../types';

vi.mock('../components/Toast', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

const noop = () => {};
const noopAsync = async () => {};

const sessions: AcademicSession[] = [
  { id: 's-2026', startYear: 2026, label: '2026/2027' },
  { id: 's-2025', startYear: 2025, label: '2025/2026' },
];

function semester(overrides: Partial<Semester>): Semester {
  return {
    id: overrides.id ?? 'sem-x',
    academicSession: overrides.academicSession ?? 's-2026',
    academicSessionLabel: overrides.academicSessionLabel ?? '2026/2027',
    label: overrides.label ?? 'FIRST SEMESTER',
    semesterType: overrides.semesterType ?? 'REGULAR',
    sequence: overrides.sequence ?? 1,
    semesterNumber: overrides.semesterNumber ?? 1,
    parentSemester: overrides.parentSemester ?? null,
  };
}

const semesters: Semester[] = [
  semester({ id: 'sem-1', semesterNumber: 1, semesterType: 'REGULAR', label: 'FIRST SEMESTER' }),
  semester({ id: 'sem-2', semesterNumber: 2, semesterType: 'REGULAR', label: 'SECOND SEMESTER', sequence: 2 }),
  semester({ id: 'sem-r1', semesterNumber: 1, semesterType: 'RESIT', label: 'FIRST SEMESTER RESIT', sequence: 3, parentSemester: 'sem-1' }),
  semester({ id: 'old-1', academicSession: 's-2025', academicSessionLabel: '2025/2026', semesterNumber: 1, label: 'FIRST SEMESTER' }),
];

function render(props: Partial<React.ComponentProps<typeof AcademicPeriodWorkflowPanel>> = {}) {
  return renderToString(
    React.createElement(AcademicPeriodWorkflowPanel, {
      sessions,
      semesters,
      loading: false,
      isAdmin: true,
      selectedSessionId: 's-2026',
      selectedSemesterId: 'sem-1',
      onSessionChange: noop,
      onSemesterChange: noop,
      onRefresh: noopAsync,
      ...props,
    }),
  );
}

describe('AcademicPeriodWorkflowPanel', () => {
  it('keeps academic-year creation out of Course Manager', () => {
    const html = render();

    expect(html).toContain('Semester Setup');
    expect(html).not.toContain('New Academic Year');
    expect(html).not.toContain('Create Academic Year');
  });

  it('renders the academic-year selector and selected-semester control', () => {
    const html = render();

    expect(html).toContain('Academic Year');
    expect(html).toContain('Selected semester');
    expect(html).toContain('value="s-2026"');
    expect(html).toContain('2026/2027');
    expect(html).toContain('FIRST SEMESTER (REGULAR)');
    expect(html).toContain('SECOND SEMESTER (REGULAR)');
    expect(html).toContain('FIRST SEMESTER (RESIT)');
    expect(html).toContain('SECOND SEMESTER (NO RESIT)');
  });

  it('renders the semester slot controls and admin open action', () => {
    const html = render();

    expect(html).toContain('FIRST SEMESTER (REGULAR)');
    expect(html).toContain('SECOND SEMESTER (REGULAR)');
    expect(html).toContain('FIRST SEMESTER (RESIT)');
    expect(html).toContain('SECOND SEMESTER (NO RESIT)');
    expect(html).not.toContain('Sem 1 Resit');
    expect(html).not.toContain('Sem 2 Resit');
    expect(html).toContain('Exists');
    expect(html).toContain('Open');
    expect(html).toContain('Create Semester');
  });

  it('renders schedule and final registration gate controls', () => {
    const html = render();

    expect(html).toContain('Can students register?');
    expect(html).toContain('Course setup ready + semester registration gate open + current date inside schedule window.');
    expect(html).toContain('Course setup');
    expect(html).toContain('NO COURSES MOUNTED');
    expect(html).toContain('Semester gate');
    expect(html).toContain('CLOSED');
    expect(html).toContain('Schedule window');
    expect(html).toContain('NOT ENFORCED');
    expect(html).toContain('href="#assign"');
    expect(html).toContain('Registration Schedule');
    expect(html).toContain('Open at');
    expect(html).toContain('Close at');
    expect(html).not.toContain('type="datetime-local"');
    expect(html).toContain('Enable scheduled enforcement');
    expect(html).toContain('Final Student Registration Gate');
    expect(html).toContain('Registration open');
    expect(html).toContain('Fee gate open');
    expect(html).toContain('Save Registration Gate');
    expect(html).not.toContain('Late Registration Clearance');
  });

  it('keeps late-registration clearance out of the semester setup workflow', () => {
    const html = render({
      initialConfig: {
        id: 44,
        academicYear: '2026/2027',
        semester: '1',
        isOpen: true,
        feeGateOpen: true,
        registrationOpenAt: null,
        registrationCloseAt: null,
        autoGateEnabled: false,
        lateRegistrationMode: true,
        lateRegistrationEnabledAt: '2026-05-23T10:00:00.000Z',
        lateRegistrationEnabledByName: 'Admin User',
      } as any,
    });

    expect(html).not.toContain('Late registration mode');
    expect(html).not.toContain('Late Registration Clearance');
    expect(html).not.toContain('Pending Students');
    expect(html).not.toContain('Single Student Clearance');
    expect(html).not.toContain('Active Clearances and Denials');
  });

  it('shows partial course readiness with assignment and gate detail', () => {
    const html = render({
      courseGateSummary: { total: 15, assigned: 14, open: 15, ready: 14 },
    });
    const text = html.replace(/<!-- -->/g, '');

    expect(text).toContain('14/15 COURSES READY');
    expect(text).toContain('Tutors assigned: 14/15');
    expect(text).toContain('Course gates open: 15/15');
  });

  it('shows all course setup ready and an open semester gate', () => {
    const html = render({
      courseGateSummary: { total: 6, assigned: 6, open: 6, ready: 6 },
      initialConfig: {
        academicYear: '2026/2027',
        semester: '1',
        isOpen: true,
        feeGateOpen: false,
        registrationOpenAt: null,
        registrationCloseAt: null,
        autoGateEnabled: false,
      } as any,
    });

    expect(html).toContain('6/6 COURSES READY');
    expect(html).toContain('OPEN');
  });

  it('shows inside-window schedule status when enforcement is active', () => {
    const html = render({
      initialConfig: {
        academicYear: '2026/2027',
        semester: '1',
        isOpen: false,
        feeGateOpen: false,
        registrationOpenAt: '2026-01-01T00:00:00.000Z',
        registrationCloseAt: '2026-12-31T23:59:00.000Z',
        autoGateEnabled: true,
      } as any,
      readinessNow: new Date('2026-06-01T12:00:00.000Z'),
    });

    expect(html).toContain('INSIDE WINDOW');
  });

  it('shows not-started and ended schedule statuses', () => {
    const notStarted = render({
      initialConfig: {
        academicYear: '2026/2027',
        semester: '1',
        isOpen: false,
        feeGateOpen: false,
        registrationOpenAt: '2026-07-01T00:00:00.000Z',
        registrationCloseAt: '2026-12-31T23:59:00.000Z',
        autoGateEnabled: true,
      } as any,
      readinessNow: new Date('2026-06-01T12:00:00.000Z'),
    });
    const ended = render({
      initialConfig: {
        academicYear: '2026/2027',
        semester: '1',
        isOpen: false,
        feeGateOpen: false,
        registrationOpenAt: '2026-01-01T00:00:00.000Z',
        registrationCloseAt: '2026-05-01T23:59:00.000Z',
        autoGateEnabled: true,
      } as any,
      readinessNow: new Date('2026-06-01T12:00:00.000Z'),
    });

    expect(notStarted).toContain('NOT STARTED');
    expect(ended).toContain('ENDED');
  });

  it('shows the create-year prerequisite empty state when no sessions exist', () => {
    const html = render({
      sessions: [],
      semesters: [],
      selectedSessionId: '',
      selectedSemesterId: '',
    });

    expect(html).toContain('Create an academic year first');
    expect(html).toContain('Semesters are created inside an academic year');
  });
});
