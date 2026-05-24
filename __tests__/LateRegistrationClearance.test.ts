import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import Sidebar from '../components/Sidebar';
import LateRegistrationClearancePanel from '../components/admin/LateRegistrationClearancePanel';
import type { RegistrationClearancePendingStudent, User } from '../types';
import { UserRole } from '../types';

let mockUser: Partial<User> | null = {
  id: 'admin',
  role: UserRole.ADMIN,
  name: 'Admin User',
  permissions: [],
};

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    logout: vi.fn(),
  }),
}));

vi.mock('../context/FeatureContext', () => ({
  useFeatures: () => ({
    isLoading: false,
    flags: {
      maintenance_mode: false,
      staff_course_mounting: true,
      staff_result_entry: true,
    },
  }),
}));

vi.mock('../hooks/useActiveSession', () => ({
  useActiveSession: () => ({
    activeConfig: { academicYear: '2026/2027', semester: '1', isOpen: true },
    activeSession: { id: 's-2026', label: '2026/2027' },
    activeSemester: { id: 'sem-1', academicSession: 's-2026', academicSessionLabel: '2026/2027', label: 'FIRST SEMESTER (REGULAR)', semesterType: 'REGULAR', sequence: 1, semesterNumber: 1 },
    sessions: [{ id: 's-2026', label: '2026/2027' }],
    semesters: [],
    loading: false,
    refetch: vi.fn(),
  }),
}));

vi.mock('../services/dataService', () => ({
  fetchActiveCoursesForEntry: vi.fn(async () => []),
  formatActiveSession: () => ({ year: '2026/2027', semester: 'Semester 1', isOpen: true }),
  subscribeToUnreadResultsCount: vi.fn(() => () => {}),
}));

vi.mock('../components/Toast', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

function renderSidebar(pathname = '/') {
  return renderToString(
    React.createElement(
      MemoryRouter,
      { initialEntries: [pathname] },
      React.createElement(Sidebar, {
        isOpen: true,
        isDesktopCollapsed: false,
        onClose: vi.fn(),
        onDesktopCollapse: vi.fn(),
      }),
    ),
  );
}

function renderPanel(isAdmin = true, pending: RegistrationClearancePendingStudent[] = []) {
  return renderToString(
    React.createElement(LateRegistrationClearancePanel, {
      config: {
        id: 10,
        academicYear: '2026/2027',
        semester: '1',
        lateRegistrationMode: true,
        lateRegistrationEnabledAt: '2026-05-23T10:00:00.000Z',
        lateRegistrationEnabledByName: 'Admin User',
      },
      isAdmin,
      selectedAcademicYear: '2026/2027',
      selectedSemesterLabel: 'FIRST SEMESTER (REGULAR)',
      initialPendingStudents: pending,
      initialClearances: [{
        id: 'c-1',
        student: '1',
        studentIdNumber: 'S1001',
        studentName: 'Ama Student',
        studentDepartment: 'Nursing',
        studentProgram: 'BSc Nursing',
        studentLevel: 400,
        academicConfig: 10,
        academicYear: '2026/2027',
        semester: '1',
        registrationType: 'REGULAR',
        status: 'DENIED',
        reason: 'Disciplinary block',
        grantedByName: 'Admin User',
      }],
    }),
  );
}

describe('LateRegistrationClearancePanel', () => {
  it('shows late registration controls and Admin-only toggle', () => {
    const html = renderPanel(true, [{
      id: '1',
      studentId: 'S1002',
      name: 'Kofi Student',
      department: 'Nursing',
      program: 'BSc Nursing',
      level: 400,
    }]);

    expect(html).toContain('Late Registration Clearance');
    expect(html).toContain('Regular');
    expect(html).toContain('Trail/Resit');
    expect(html.replace(/<!-- -->/g, '')).toContain('1 students need clearance');
    expect(html).toContain('Kofi Student');
    expect(html).toContain('Single Student Clearance');
    expect(html).toContain('Grant');
    expect(html).toContain('Deny');
    expect(html).toContain('Active Clearances and Denials');
    expect(html).toContain('Disciplinary block');
    expect(html).toContain('aria-label="Toggle late registration mode"');
  });

  it('shows student name verification before single-student actions', () => {
    const html = renderPanel(true);

    expect(html).toContain('Student ID');
    expect(html).toContain('Student Name');
    expect(html).toContain('Student name appears after lookup');
    expect(html).toContain('Reason');
    expect(html).toContain('disabled=""');
  });

  it('hides the late-mode toggle for HOD users', () => {
    const html = renderPanel(false);

    expect(html).toContain('Late Registration Clearance');
    expect(html).not.toContain('aria-label="Toggle late registration mode"');
  });
});

describe('Late Registration sidebar link', () => {
  it('appears below Course Manager for Admin users', () => {
    mockUser = {
      id: 'admin',
      role: UserRole.ADMIN,
      name: 'Admin User',
      permissions: [],
    };
    const html = renderSidebar('/late-registration-clearance');

    const courseManagerIndex = html.indexOf('Course Manager');
    const lateRegistrationIndex = html.indexOf('Late Registration');
    expect(courseManagerIndex).toBeGreaterThan(-1);
    expect(lateRegistrationIndex).toBeGreaterThan(courseManagerIndex);
    expect(html).toContain('href="/late-registration-clearance"');
  });

  it('appears for HOD users with clearance permission', () => {
    mockUser = {
      id: 'hod',
      role: UserRole.HOD,
      name: 'HOD User',
      permissions: ['academics.manage_mounting', 'registrations.manage_clearances'],
    };
    const html = renderSidebar('/late-registration-clearance');

    expect(html).toContain('Late Registration');
    expect(html).toContain('href="/late-registration-clearance"');
  });
});
