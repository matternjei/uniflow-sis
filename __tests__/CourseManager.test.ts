import React from 'react';
import { renderToString } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import CourseManager from '../pages/CourseManager';
import { MountByProgrammeLevelCard } from '../components/admin/BulkMountPanel';
import type { Semester } from '../types';

const semesters: Semester[] = [
  {
    id: '1',
    academicSession: '2026',
    academicSessionLabel: '2026/2027',
    label: 'FIRST SEMESTER',
    semesterType: 'REGULAR',
    sequence: 1,
    semesterNumber: 1,
    parentSemester: null,
  },
  {
    id: '2',
    academicSession: '2026',
    academicSessionLabel: '2026/2027',
    label: 'FIRST SEMESTER RESIT',
    semesterType: 'RESIT',
    sequence: 2,
    semesterNumber: 1,
    parentSemester: '1',
  },
];

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'admin', role: 'ADMIN' } }),
}));

vi.mock('../components/Toast', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock('../hooks/useActiveSession', () => ({
  useActiveSession: () => ({
    activeConfig: {
      isOpen: true,
      feeGateOpen: true,
    },
    activeSession: { id: '2026', label: '2026/2027' },
    activeSemester: semesters[0],
    sessions: [{ id: '2026', label: '2026/2027' }],
    semesters,
    loading: false,
    refetch: vi.fn(),
  }),
}));

vi.mock('../services/api', async () => {
  const actual = await vi.importActual<typeof import('../services/api')>('../services/api');
  return {
    ...actual,
    getProgrammes: vi.fn(async () => [{ id: '10', name: 'BSc Nursing' }]),
    fetchSemesters: vi.fn(async () => semesters),
  };
});

vi.mock('../services/courseService', () => ({
  fetchMountedInstances: vi.fn(async () => []),
  mountCourseInstance: vi.fn(),
  assignTutorToMountedCourse: vi.fn(),
  unmountCourseInstance: vi.fn(),
}));

vi.mock('../services/dataService', () => ({
  fetchCourses: vi.fn(async () => []),
  fetchStaffUsers: vi.fn(async () => []),
  fetchMountedCourses: vi.fn(async () => []),
  fetchAcademicConfig: vi.fn(async () => ({ academicYear: '2026/2027', semester: '1' })),
  fetchProgrammes: vi.fn(async () => [{ id: '10', name: 'BSc Nursing' }]),
}));

vi.mock('../hooks/queries/useMounting', () => ({
  usePreviewBulkMount: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useBulkMountCourses: () => ({ mutate: vi.fn(), isPending: false }),
  useCloneResitOfferings: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useSetupResitWorkflow: () => ({ mutateAsync: vi.fn(), isPending: false, error: null }),
}));

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return renderToString(
    React.createElement(
      QueryClientProvider,
      { client: queryClient },
      React.createElement(MemoryRouter, null, ui),
    ),
  );
}

function renderCourseManagerAt(hash: string) {
  vi.stubGlobal('window', {
    location: { hash },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    history: { replaceState: vi.fn() },
  });

  return renderWithProviders(React.createElement(CourseManager));
}

describe('CourseManager mount and resit workflows', () => {
  it('shows bulk and individual mounting on the mount tab', () => {
    const html = renderCourseManagerAt('#mount');

    expect(html).toContain('Mount by Programme &amp; Level');
    expect(html).toContain('Mount Individual Course');
    expect(html).toContain('Select a semester to begin mounting courses.');
  });

  it('keeps the resit tab focused on local resit setup and next-step links', () => {
    const html = renderCourseManagerAt('#resit');

    expect(html).toContain('Set Up Resit');
    expect(html).toContain('Preview Resit Setup');
    expect(html).not.toContain('Clone Offerings');
    expect(html).not.toContain('Generate Trail Registrations');
    expect(html).toContain('Enter Results');
    expect(html).toContain('Approve/Publish');
    expect(html).toContain('Close Resit Window');
    expect(html).not.toContain('Mount by Programme &amp; Level');
    expect(html).not.toContain('Confirm Mount');
  });

  it('renders a safe empty state when the bulk card has no selected semester', () => {
    const html = renderWithProviders(
      React.createElement(MountByProgrammeLevelCard, {
        regularSemesters: semesters.filter(s => s.semesterType === 'REGULAR'),
        selectedSemesterId: '',
      }),
    );

    expect(html).toContain('Select a semester to begin mounting courses.');
  });

  it('keeps the controlled bulk semester selector editable when an onChange handler is provided', () => {
    const html = renderWithProviders(
      React.createElement(MountByProgrammeLevelCard, {
        regularSemesters: semesters.filter(s => s.semesterType === 'REGULAR'),
        selectedSemesterId: '1',
        onSemesterChange: vi.fn(),
      }),
    );

    const semesterSelect = html.match(/<select[^>]*id="semester-select-[^"]*"[^>]*>/)?.[0] ?? '';
    expect(semesterSelect).not.toMatch(/\sdisabled(?:=|>|\s)/);
  });
});
