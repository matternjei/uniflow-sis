/**
 * Course Manager academic-period workflow surface.
 *
 * This locks down the semester setup controls that the live browser workflow
 * walks before mounting, assigning, and opening registration.
 */
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import AcademicPeriodWorkflowPanel from '../components/admin/AcademicPeriodWorkflowPanel';
import type { AcademicSession, Semester } from '../types';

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
    expect(html).toContain('FIRST SEMESTER');
    expect(html).toContain('SECOND SEMESTER');
    expect(html).toContain('FIRST SEMESTER RESIT');
  });

  it('renders the semester slot controls and admin open action', () => {
    const html = render();

    expect(html).toContain('Semester 1');
    expect(html).toContain('Semester 2');
    expect(html).toContain('Sem 1 Resit');
    expect(html).toContain('Sem 2 Resit');
    expect(html).toContain('Exists');
    expect(html).toContain('Open');
    expect(html).toContain('Create Semester');
  });

  it('renders schedule and final registration gate controls', () => {
    const html = render();

    expect(html).toContain('Registration Schedule');
    expect(html).toContain('Open at');
    expect(html).toContain('Close at');
    expect(html).toContain('Enable scheduled enforcement');
    expect(html).toContain('Final Student Registration Gate');
    expect(html).toContain('Registration open');
    expect(html).toContain('Fee gate open');
    expect(html).toContain('Save Registration Gate');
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
