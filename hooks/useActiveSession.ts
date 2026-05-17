/**
 * P4 — useActiveSession
 *
 * Fans out to the three endpoints that together describe "what is currently
 * active": the current open `AcademicConfig` plus the
 * full `AcademicSession` and `Semester` lists used to render dropdowns.
 *
 * Consumers initialise their own local selection from `activeSession` /
 * `activeSemester` on first non-null read. The hook itself does **not**
 * manage selection state — that lets user overrides persist across re-fetches
 * (P4 checkpoint).
 *
 * Errors from individual endpoints are isolated: a failing call yields an
 * empty value rather than rejecting the whole hook, so the UI stays usable
 * (and the SessionSelect simply shows "No sessions available").
 */
import { useCallback, useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { AcademicConfig, AcademicSession, Semester } from '../types';
import { fetchAcademicSessions, fetchSemesters } from '../services/api';
import { fetchAcademicConfig } from '../services/dataService';
import { useAuth } from '../context/AuthContext';

/**
 * Pure derivation — find the session whose label matches the active
 * AcademicConfig's `academicYear`. Exported so it can be unit-tested
 * without spinning up a DOM.
 */
export function findActiveSession(
  activeConfig: AcademicConfig | null | undefined,
  sessions: AcademicSession[],
): AcademicSession | null {
  if (!activeConfig?.academicYear) return null;
  return sessions.find((s) => s.label === activeConfig.academicYear) ?? null;
}

/**
 * Pure derivation — find the Semester row that matches the active
 * AcademicConfig's `academicYear` + `semester` number.
 */
export function findActiveSemester(
  activeConfig: AcademicConfig | null | undefined,
  semesters: Semester[],
): Semester | null {
  if (!activeConfig?.academicYear || !activeConfig?.semester) return null;
  return (
    semesters.find(
      (s) =>
        s.academicSessionLabel === activeConfig.academicYear &&
        String(s.semesterNumber) === String(activeConfig.semester),
    ) ?? null
  );
}

export interface UseActiveSessionResult {
  activeConfig: AcademicConfig | null;
  activeSession: AcademicSession | null;
  activeSemester: Semester | null;
  sessions: AcademicSession[];
  semesters: Semester[];
  loading: boolean;
  refetch: () => Promise<void>;
}

export function useActiveSession(): UseActiveSessionResult {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const enabled = !authLoading && isAuthenticated;
  const activeConfigQ = useQuery({
    queryKey: ['active-session', 'config'],
    queryFn: () => fetchAcademicConfig().catch(() => null),
    placeholderData: keepPreviousData,
    enabled,
  });
  const sessionsQ = useQuery({
    queryKey: ['active-session', 'sessions'],
    queryFn: () => fetchAcademicSessions().catch(() => [] as AcademicSession[]),
    placeholderData: keepPreviousData,
    enabled,
  });
  const semestersQ = useQuery({
    queryKey: ['active-session', 'semesters'],
    queryFn: () => fetchSemesters().catch(() => [] as Semester[]),
    placeholderData: keepPreviousData,
    enabled,
  });

  const activeConfig = activeConfigQ.data ?? null;
  const sessions = sessionsQ.data ?? [];
  const semesters = semestersQ.data ?? [];
  const loading = authLoading || activeConfigQ.isLoading || sessionsQ.isLoading || semestersQ.isLoading;

  const refetch = useCallback(async () => {
    await Promise.all([
      activeConfigQ.refetch(),
      sessionsQ.refetch(),
      semestersQ.refetch(),
    ]);
  }, [activeConfigQ, sessionsQ, semestersQ]);

  const activeSession = useMemo<AcademicSession | null>(
    () => findActiveSession(activeConfig, sessions),
    [activeConfig, sessions],
  );

  const activeSemester = useMemo<Semester | null>(
    () => findActiveSemester(activeConfig, semesters),
    [activeConfig, semesters],
  );

  return {
    activeConfig,
    activeSession,
    activeSemester,
    sessions,
    semesters,
    loading,
    refetch,
  };
}
