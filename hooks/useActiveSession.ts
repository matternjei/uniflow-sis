/**
 * P4 — useActiveSession
 *
 * Fans out to the three endpoints that together describe "what is currently
 * active": the latest `AcademicConfig` (the single open semester) plus the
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
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AcademicConfig, AcademicSession, Semester } from '../types';
import { fetchAcademicSessions, fetchSemesters } from '../services/api';
import { fetchLatestAcademicConfig } from '../services/dataService';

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
  const [activeConfig, setActiveConfig] = useState<AcademicConfig | null>(null);
  const [sessions, setSessions] = useState<AcademicSession[]>([]);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [loading, setLoading] = useState(true);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const [cfg, sess, sems] = await Promise.all([
      fetchLatestAcademicConfig().catch(() => null),
      fetchAcademicSessions().catch(() => [] as AcademicSession[]),
      fetchSemesters().catch(() => [] as Semester[]),
    ]);
    if (!mountedRef.current) return;
    setActiveConfig(cfg ?? null);
    setSessions(sess ?? []);
    setSemesters(sems ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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
    refetch: load,
  };
}
