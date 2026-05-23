import React, { useEffect, useMemo, useState } from 'react';
import type { AcademicConfig, Semester } from '../types';
import { useAuth } from '../context/AuthContext';
import { useActiveSession } from '../hooks/useActiveSession';
import { fetchSessionConfig } from '../services/dataService';
import { Card, EmptyState, PageHeader } from '../components/ui';
import SessionSelect from '../components/admin/SessionSelect';
import LateRegistrationClearancePanel, { type ClearanceConfig } from '../components/admin/LateRegistrationClearancePanel';
import { semesterSlotDisplayLabel } from './AcademicSetup.helpers';
import { UserRole } from '../types';

function normalizeConfig(raw: Record<string, unknown> | AcademicConfig | null): ClearanceConfig {
  if (!raw) return null;
  return {
    ...(raw as AcademicConfig),
    id: (raw as any).id,
    academicYear: String((raw as any).academicYear ?? (raw as any).academic_year ?? ''),
    semester: String((raw as any).semester ?? ''),
    lateRegistrationMode: Boolean((raw as any).lateRegistrationMode ?? (raw as any).late_registration_mode ?? false),
    lateRegistrationEnabledAt: ((raw as any).lateRegistrationEnabledAt ?? (raw as any).late_registration_enabled_at ?? null) as string | null,
    lateRegistrationEnabledByName: String((raw as any).lateRegistrationEnabledByName ?? (raw as any).late_registration_enabled_by_name ?? ''),
  };
}

const LateRegistrationClearance: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === UserRole.ADMIN;
  const {
    activeConfig,
    activeSession,
    activeSemester,
    sessions,
    semesters,
    loading,
    refetch,
  } = useActiveSession();
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [selectedSemesterId, setSelectedSemesterId] = useState('');
  const [config, setConfig] = useState<ClearanceConfig>(null);
  const [configLoading, setConfigLoading] = useState(false);

  useEffect(() => {
    if (selectedSessionId || !activeSession) return;
    setSelectedSessionId(activeSession.id);
  }, [activeSession, selectedSessionId]);

  const regularSemesters = useMemo(
    () => semesters
      .filter(s => s.semesterType === 'REGULAR' && (!selectedSessionId || String(s.academicSession) === String(selectedSessionId)))
      .sort((a, b) => a.semesterNumber - b.semesterNumber || a.sequence - b.sequence),
    [semesters, selectedSessionId],
  );

  useEffect(() => {
    if (selectedSemesterId || regularSemesters.length === 0) return;
    const activeRegular = regularSemesters.find(s =>
      String(s.id) === String(activeSemester?.id ?? '')
      || (
        s.academicSessionLabel === activeConfig?.academicYear
        && String(s.semesterNumber) === String(activeConfig?.semester)
      )
    );
    setSelectedSemesterId((activeRegular ?? regularSemesters[0]).id);
  }, [activeConfig?.academicYear, activeConfig?.semester, activeSemester?.id, regularSemesters, selectedSemesterId]);

  const selectedSemester = useMemo(
    () => regularSemesters.find(s => String(s.id) === String(selectedSemesterId)) ?? null,
    [regularSemesters, selectedSemesterId],
  );

  useEffect(() => {
    let alive = true;
    const loadConfig = async () => {
      if (!selectedSemester) {
        setConfig(null);
        return;
      }
      setConfigLoading(true);
      try {
        const next = await fetchSessionConfig(
          selectedSemester.academicSessionLabel,
          String(selectedSemester.semesterNumber),
        );
        if (alive) setConfig(normalizeConfig(next));
      } catch {
        if (alive) setConfig(null);
      } finally {
        if (alive) setConfigLoading(false);
      }
    };
    loadConfig();
    return () => { alive = false; };
  }, [selectedSemester]);

  const handleSessionChange = (id: string) => {
    setSelectedSessionId(id);
    const nextSemester = semesters
      .filter((s): s is Semester => s.semesterType === 'REGULAR' && String(s.academicSession) === String(id))
      .sort((a, b) => a.semesterNumber - b.semesterNumber || a.sequence - b.sequence)[0];
    setSelectedSemesterId(nextSemester?.id ?? '');
  };

  const selectedSemesterLabel = selectedSemester
    ? semesterSlotDisplayLabel(selectedSemester.semesterNumber, selectedSemester.semesterType, true)
    : '';

  return (
    <div className="space-y-5 pb-36 lg:pb-0">
      <PageHeader
        title="Late Registration"
        icon="fa-solid fa-user-clock"
        subtitle="Clear students for late course registration or deny registration for a selected academic period."
      />

      <Card padding="md" className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <SessionSelect
            label="Academic Year"
            value={selectedSessionId}
            onChange={handleSessionChange}
            sessions={sessions}
            loading={loading}
            helpHint="Choose the academic year that contains the semester for late registration clearance."
          />
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1" htmlFor="late-registration-semester">
              Semester
            </label>
            <select
              id="late-registration-semester"
              value={selectedSemesterId}
              onChange={(event) => setSelectedSemesterId(event.target.value)}
              disabled={loading || regularSemesters.length === 0}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {regularSemesters.length === 0 ? (
                <option value="">No regular semesters available</option>
              ) : regularSemesters.map(semester => (
                <option key={semester.id} value={semester.id}>
                  {semesterSlotDisplayLabel(semester.semesterNumber, semester.semesterType, true)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {regularSemesters.length === 0 ? (
        <EmptyState
          icon="fa-solid fa-calendar-xmark"
          title="No semester available"
          description="Create a regular semester in Course Manager before managing late registration clearance."
        />
      ) : configLoading ? (
        <Card padding="md">
          <p className="text-sm text-slate-500">
            <i className="fa-solid fa-spinner fa-spin mr-2" />
            Loading late registration clearance...
          </p>
        </Card>
      ) : (
        <LateRegistrationClearancePanel
          config={config}
          isAdmin={isAdmin}
          selectedAcademicYear={selectedSemester?.academicSessionLabel ?? ''}
          selectedSemesterLabel={selectedSemesterLabel}
          onConfigChange={(next) => {
            setConfig(next);
            refetch();
          }}
        />
      )}
    </div>
  );
};

export default LateRegistrationClearance;
