/**
 * P4 — useActiveSession pure derivations.
 *
 * The hook itself wraps `useState` + `useEffect` and fans out to three
 * network endpoints; the dynamic load/refetch flow is verified by the
 * manual P4 walk-through in the plan. These tests pin down the pure
 * matching logic (active-session by year label, active-semester by
 * year + semesterNumber) so consumers can rely on the contract.
 */
import { describe, expect, it } from 'vitest';
import type { AcademicConfig, AcademicSession, Semester } from '../types';
import { findActiveSemester, findActiveSession } from '../hooks/useActiveSession';

const sessions: AcademicSession[] = [
  { id: 's1', startYear: 2024, label: '2024/2025' },
  { id: 's2', startYear: 2025, label: '2025/2026' },
];

function sem(overrides: Partial<Semester>): Semester {
  return {
    id: overrides.id ?? 'sem-x',
    academicSession: overrides.academicSession ?? 's2',
    academicSessionLabel: overrides.academicSessionLabel ?? '2025/2026',
    label: overrides.label ?? 'FIRST SEMESTER',
    semesterType: overrides.semesterType ?? 'REGULAR',
    sequence: overrides.sequence ?? 1,
    semesterNumber: overrides.semesterNumber ?? 1,
    parentSemester: overrides.parentSemester ?? null,
  };
}

describe('findActiveSession', () => {
  it('returns null when there is no active config', () => {
    expect(findActiveSession(null, sessions)).toBeNull();
  });

  it('returns null when the config has no academicYear', () => {
    const cfg = { academicYear: '', semester: '1' } as AcademicConfig;
    expect(findActiveSession(cfg, sessions)).toBeNull();
  });

  it('matches the session whose label equals the active academicYear', () => {
    const cfg: AcademicConfig = { academicYear: '2025/2026', semester: '1' };
    expect(findActiveSession(cfg, sessions)?.id).toBe('s2');
  });

  it('returns null when no session label matches the active year', () => {
    const cfg: AcademicConfig = { academicYear: '2030/2031', semester: '1' };
    expect(findActiveSession(cfg, sessions)).toBeNull();
  });

  it('tolerates an empty sessions list', () => {
    const cfg: AcademicConfig = { academicYear: '2025/2026', semester: '1' };
    expect(findActiveSession(cfg, [])).toBeNull();
  });
});

describe('findActiveSemester', () => {
  const semesters: Semester[] = [
    sem({ id: 'a', academicSessionLabel: '2025/2026', semesterNumber: 1, semesterType: 'REGULAR' }),
    sem({ id: 'b', academicSessionLabel: '2025/2026', semesterNumber: 2, semesterType: 'REGULAR' }),
    sem({ id: 'c', academicSessionLabel: '2024/2025', semesterNumber: 1, semesterType: 'REGULAR' }),
    sem({ id: 'd', academicSessionLabel: '2025/2026', semesterNumber: 1, semesterType: 'RESIT' }),
  ];

  it('returns null when no active config', () => {
    expect(findActiveSemester(null, semesters)).toBeNull();
  });

  it('returns null when the config has no semester field', () => {
    const cfg = { academicYear: '2025/2026', semester: '' } as AcademicConfig;
    expect(findActiveSemester(cfg, semesters)).toBeNull();
  });

  it('matches by academicYear label + semesterNumber', () => {
    const cfg: AcademicConfig = { academicYear: '2025/2026', semester: '2' };
    expect(findActiveSemester(cfg, semesters)?.id).toBe('b');
  });

  it('returns the first match across both REGULAR and RESIT for the same number', () => {
    const cfg: AcademicConfig = { academicYear: '2025/2026', semester: '1' };
    // The REGULAR row is registered before the RESIT row in our fixture, so it wins.
    expect(findActiveSemester(cfg, semesters)?.id).toBe('a');
  });

  it('coerces a numeric-string mismatch (active config stores "1" but semesterNumber is 1)', () => {
    const cfg: AcademicConfig = { academicYear: '2024/2025', semester: '1' };
    expect(findActiveSemester(cfg, semesters)?.id).toBe('c');
  });

  it('returns null when nothing matches', () => {
    const cfg: AcademicConfig = { academicYear: '2030/2031', semester: '1' };
    expect(findActiveSemester(cfg, semesters)).toBeNull();
  });
});
