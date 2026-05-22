import React, { useEffect, useMemo, useState } from 'react';
import type { AcademicConfig, AcademicSession, CreateSemesterPayload, Semester } from '../../types';
import { fetchSemesters, createSemester } from '../../services/api';
import { fetchAcademicConfig, saveSessionConfig } from '../../services/dataService';
import { Badge, Button, Card, EmptyState, HelpHint, Input } from '../ui';
import { useToast } from '../Toast';
import SessionSelect from './SessionSelect';
import {
  SEMESTER_TILES,
  computeTileState,
  deriveSemesterDefaults,
  type TileKey,
} from '../../pages/AcademicSetup.helpers';

type ConfigState = Pick<
  AcademicConfig,
  'academicYear' | 'semester' | 'isOpen' | 'feeGateOpen' | 'registrationOpenAt' | 'registrationCloseAt' | 'autoGateEnabled'
> | null;

interface AcademicPeriodWorkflowPanelProps {
  sessions: AcademicSession[];
  semesters: Semester[];
  loading: boolean;
  isAdmin: boolean;
  selectedSessionId: string;
  selectedSemesterId: string;
  onSessionChange: (id: string) => void;
  onSemesterChange: (id: string) => void;
  onRefresh: () => Promise<void>;
  canOpenStudentGate?: boolean;
  studentGateLockReason?: string;
}

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultScheduleWindow(): { openAt: string; closeAt: string } {
  const now = new Date();
  now.setSeconds(0, 0);
  const close = new Date(now);
  close.setDate(close.getDate() + 90);
  return {
    openAt: toLocalInput(now.toISOString()),
    closeAt: toLocalInput(close.toISOString()),
  };
}

const AcademicPeriodWorkflowPanel: React.FC<AcademicPeriodWorkflowPanelProps> = ({
  sessions,
  semesters,
  loading,
  isAdmin,
  selectedSessionId,
  selectedSemesterId,
  onSessionChange,
  onSemesterChange,
  onRefresh,
  canOpenStudentGate = true,
  studentGateLockReason = 'Complete department mounting, tutor assignment and course registration before opening the student gate.',
}) => {
  const { showToast } = useToast();
  const [config, setConfig] = useState<ConfigState>(null);
  const [semRows, setSemRows] = useState<Semester[]>(semesters);
  const [selectedTile, setSelectedTile] = useState<TileKey | null>(null);
  const [labelOverride, setLabelOverride] = useState<string | null>(null);
  const [sequenceOverride, setSequenceOverride] = useState<number | null>(null);
  const [parentOverride, setParentOverride] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [savingSemester, setSavingSemester] = useState(false);
  const [togglingSemesterId, setTogglingSemesterId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gateOpenAt, setGateOpenAt] = useState('');
  const [gateCloseAt, setGateCloseAt] = useState('');
  const [gateEnabled, setGateEnabled] = useState(false);
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [feeGateOpen, setFeeGateOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => setSemRows(semesters), [semesters]);

  const selectedSession = useMemo(
    () => sessions.find(s => String(s.id) === String(selectedSessionId)) ?? null,
    [sessions, selectedSessionId],
  );
  const selectedSemester = useMemo(
    () => semRows.find(s => String(s.id) === String(selectedSemesterId)) ?? null,
    [semRows, selectedSemesterId],
  );
  const sessionSemesters = useMemo(
    () => semRows.filter(s => String(s.academicSession) === String(selectedSessionId)),
    [semRows, selectedSessionId],
  );
  const tileStates = useMemo(
    () => SEMESTER_TILES.map(tile => ({ tile, state: computeTileState(tile, sessionSemesters) })),
    [sessionSemesters],
  );
  const derivedDefaults = useMemo(
    () => selectedSessionId && selectedTile ? deriveSemesterDefaults(selectedSessionId, selectedTile, sessionSemesters) : null,
    [selectedSessionId, selectedTile, sessionSemesters],
  );
  const scheduleComplete = !!gateEnabled || (!!gateOpenAt && !!gateCloseAt);

  useEffect(() => {
    const current = tileStates.find(ts => ts.tile.key === selectedTile);
    if (current?.state.kind === 'available') return;
    setSelectedTile(tileStates.find(ts => ts.state.kind === 'available')?.tile.key ?? null);
  }, [tileStates, selectedTile]);

  useEffect(() => {
    setLabelOverride(null);
    setSequenceOverride(null);
    setParentOverride(null);
  }, [selectedTile]);

  useEffect(() => {
    let alive = true;
    fetchAcademicConfig()
      .then((cfg) => {
        if (!alive) return;
        const next = cfg as ConfigState;
        setConfig(next);
        setGateOpenAt(next?.registrationOpenAt ? toLocalInput(next.registrationOpenAt) : '');
        setGateCloseAt(next?.registrationCloseAt ? toLocalInput(next.registrationCloseAt) : '');
        setGateEnabled(!!next?.autoGateEnabled);
        setRegistrationOpen(!!next?.isOpen);
        setFeeGateOpen(!!next?.feeGateOpen);
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const refreshAll = async () => {
    const [freshSemesters, freshConfig] = await Promise.all([
      fetchSemesters(),
      fetchAcademicConfig().catch(() => null),
      onRefresh(),
    ]);
    setSemRows(freshSemesters);
    const next = freshConfig as ConfigState;
    setConfig(next);
    setGateOpenAt(next?.registrationOpenAt ? toLocalInput(next.registrationOpenAt) : '');
    setGateCloseAt(next?.registrationCloseAt ? toLocalInput(next.registrationCloseAt) : '');
    setGateEnabled(!!next?.autoGateEnabled);
    setRegistrationOpen(!!next?.isOpen);
    setFeeGateOpen(!!next?.feeGateOpen);
  };

  const handleCreateSemester = async () => {
    if (!derivedDefaults || !isAdmin) return;
    const payload: CreateSemesterPayload = {
      ...derivedDefaults,
      label: labelOverride ?? derivedDefaults.label,
      sequence: sequenceOverride ?? derivedDefaults.sequence,
      parentSemester:
        derivedDefaults.semesterType === 'RESIT'
          ? (parentOverride ?? derivedDefaults.parentSemester)
          : null,
    };
    setSavingSemester(true);
    setError(null);
    setMessage(null);
    try {
      const created = await createSemester(payload);
      onSemesterChange(created.id);
      setMessage(`${created.label} created.`);
      setAdvancedOpen(false);
      await refreshAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to create semester.');
    } finally {
      setSavingSemester(false);
    }
  };

  const handleToggleSemester = async (semester: Semester, targetOpen: boolean) => {
    if (!isAdmin) return;
    setTogglingSemesterId(semester.id);
    setError(null);
    setMessage(null);
    try {
      await saveSessionConfig(semester.academicSessionLabel, String(semester.semesterNumber), {
        isOpen: targetOpen,
      });
      setMessage(`${semester.label} ${targetOpen ? 'opened' : 'closed'}.`);
      await refreshAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to update semester state.');
    } finally {
      setTogglingSemesterId(null);
    }
  };

  const selectedYear = selectedSemester?.academicSessionLabel ?? selectedSession?.label ?? config?.academicYear ?? '';
  const selectedSemesterNumber = selectedSemester ? String(selectedSemester.semesterNumber) : config?.semester ?? '';

  useEffect(() => {
    if (!selectedYear || !selectedSemesterNumber || gateOpenAt || gateCloseAt) return;
    const defaults = defaultScheduleWindow();
    setGateOpenAt(defaults.openAt);
    setGateCloseAt(defaults.closeAt);
  }, [selectedYear, selectedSemesterNumber, gateOpenAt, gateCloseAt]);

  const handleSaveSchedule = async () => {
    if (!selectedYear || !selectedSemesterNumber) {
      setError('Select a semester before saving its schedule.');
      showToast('Select a semester before saving its schedule.', 'error');
      return;
    }
    const fallback = defaultScheduleWindow();
    const openAt = gateOpenAt || fallback.openAt;
    const closeAt = gateCloseAt || fallback.closeAt;
    const openDate = new Date(openAt);
    const closeDate = new Date(closeAt);
    if (Number.isNaN(openDate.getTime()) || Number.isNaN(closeDate.getTime()) || closeDate <= openDate) {
      setError('Enter a valid registration schedule with a close time after the open time.');
      showToast('Enter a valid registration schedule with a close time after the open time.', 'error');
      setGateOpenAt(openAt);
      setGateCloseAt(closeAt);
      return;
    }
    setGateOpenAt(openAt);
    setGateCloseAt(closeAt);
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await saveSessionConfig(selectedYear, selectedSemesterNumber, {
        registrationOpenAt: openDate.toISOString(),
        registrationCloseAt: closeDate.toISOString(),
        autoGateEnabled: gateEnabled,
      });
      const successMessage = 'Schedule saved. Department setup is ready when the schedule exists.';
      setMessage(successMessage);
      showToast(successMessage, 'success');
      await refreshAll();
    } catch (err: any) {
      const errorMessage = err?.message || 'Failed to save schedule.';
      setError(errorMessage);
      showToast(errorMessage, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRegistration = async () => {
    if (!selectedYear || !selectedSemesterNumber) {
      setError('Select a semester before opening registration.');
      showToast('Select a semester before opening registration.', 'error');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await saveSessionConfig(selectedYear, selectedSemesterNumber, {
        isOpen: registrationOpen,
        feeGateOpen,
      });
      const successMessage = 'Student registration gate saved.';
      setMessage(successMessage);
      showToast(successMessage, 'success');
      await refreshAll();
    } catch (err: any) {
      const errorMessage = err?.message || 'Failed to save registration gate.';
      setError(errorMessage);
      showToast(errorMessage, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Card padding="md" className="space-y-4">
        <header>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
            Semester Setup
            <HelpHint content="Create regular semesters first, then create their resit slots. Course mounting reads from the selected semester below." />
          </h2>
          <p className="text-sm text-slate-500 mt-1">Select the academic period that Course Manager should prepare.</p>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <SessionSelect
            value={selectedSessionId}
            onChange={(id) => {
              onSessionChange(id);
              onSemesterChange(semRows.find(s => String(s.academicSession) === String(id))?.id ?? '');
            }}
            sessions={sessions}
            loading={loading && sessions.length === 0}
            label="Academic Year"
            helpHint="Pre-selected to the currently active session. Switch to a different session to operate on historical or future data."
          />
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Selected semester</label>
            <select
              value={selectedSemesterId}
              onChange={(e) => onSemesterChange(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            >
              <option value="">Select semester</option>
              {sessionSemesters.map(s => (
                <option key={s.id} value={s.id}>{s.label} ({s.semesterType})</option>
              ))}
            </select>
          </div>
        </div>

        {sessions.length === 0 ? (
          <EmptyState
            icon="fa-solid fa-calendar-xmark"
            title="Create an academic year first"
            description="Semesters are created inside an academic year."
          />
        ) : (
          <div className="rounded-2xl border border-[#bec9c5]/70 bg-[#f1f8f7] p-4 dark:border-slate-700 dark:bg-slate-800/50">
            <div role="radiogroup" aria-label="Semester slot" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {tileStates.map(({ tile, state }) => {
                const isAvailable = state.kind === 'available';
                const isBlocked = state.kind === 'blocked';
                const isExists = state.kind === 'exists';
                const isSelected = selectedTile === tile.key;
                const semester = isExists ? state.semester : null;
                const isCurrentlyActive =
                  !!semester
                  && semester.academicSessionLabel === config?.academicYear
                  && String(semester.semesterNumber) === String(config?.semester);
                const isOpen = isCurrentlyActive && !!config?.isOpen;
                const tileBase = 'relative rounded-2xl border-2 p-3 transition-all flex flex-col gap-2 min-h-[6.5rem] text-left';
                const tileColour = isAvailable
                  ? (isSelected
                    ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/20 shadow-sm cursor-pointer'
                    : 'border-[#bec9c5]/70 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-brand-300 cursor-pointer')
                  : isExists
                    ? 'border-[#bec9c5]/70 dark:border-slate-700 bg-white/70 dark:bg-slate-800/40'
                    : 'border-[#bec9c5]/50 dark:border-slate-800 bg-white/50 dark:bg-slate-900/40 opacity-60';

                return (
                  <div
                    key={tile.key}
                    role={isAvailable && isAdmin ? 'radio' : 'presentation'}
                    aria-checked={isAvailable && isAdmin ? isSelected : undefined}
                    aria-disabled={(isBlocked || !isAdmin) || undefined}
                    tabIndex={isAvailable && isAdmin ? 0 : -1}
                    onClick={isAvailable && isAdmin ? () => setSelectedTile(tile.key) : undefined}
                    onKeyDown={isAvailable && isAdmin ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedTile(tile.key);
                      }
                    } : undefined}
                    className={`${tileBase} ${tileColour}`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <div>
                        <p className={`text-sm font-bold ${tile.type === 'RESIT' ? 'text-amber-700 dark:text-amber-300' : 'text-slate-900 dark:text-white'}`}>
                          {tile.label}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">{tile.sub}</p>
                      </div>
                      {tile.type === 'RESIT' && (
                        <span onClick={(e) => e.stopPropagation()}>
                          <HelpHint content="RESIT semesters only allow students with a published failing grade to register courses." side="left" />
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {isExists && <Badge variant="neutral" size="sm">Exists</Badge>}
                      {isCurrentlyActive && isOpen && <Badge variant="success" size="sm">Open</Badge>}
                      {isCurrentlyActive && !isOpen && <Badge variant="warning" size="sm">Closed</Badge>}
                      {isBlocked && (
                        <span onClick={(e) => e.stopPropagation()}>
                          <HelpHint content={state.reason} />
                        </span>
                      )}
                    </div>

                    {isExists && isAdmin && semester && (
                      <div className="flex items-center gap-1.5 mt-auto" onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant={isOpen ? 'danger' : 'secondary'}
                          size="sm"
                          onClick={() => handleToggleSemester(semester, !isOpen)}
                          loading={togglingSemesterId === semester.id}
                          icon={isOpen ? 'fa-solid fa-lock' : 'fa-solid fa-lock-open'}
                        >
                          {isOpen ? 'Close' : 'Open'}
                        </Button>
                        <HelpHint content="Opening this semester automatically closes any other open semester." />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {selectedTile && derivedDefaults && (
              <details
                open={advancedOpen}
                onToggle={(e) => setAdvancedOpen((e.target as HTMLDetailsElement).open)}
                className="mt-4 rounded-xl bg-white dark:bg-slate-900 border border-[#bec9c5]/70 dark:border-slate-700"
              >
                <summary className="cursor-pointer px-4 py-2 text-sm font-medium text-brand-800 dark:text-slate-300 hover:bg-brand-50 dark:hover:bg-slate-800/50 select-none">
                  <span className="inline-flex items-center gap-2">
                    <i className="fa-solid fa-chevron-right text-xs transition-transform" style={{ transform: advancedOpen ? 'rotate(90deg)' : 'none' }} aria-hidden="true" />
                    Advanced (auto-filled - click to override)
                    <HelpHint content="Override the auto-derived label, sequence or parent. Otherwise the form posts the values shown below." />
                  </span>
                </summary>
                <div className="px-4 py-3 space-y-3 border-t border-[#bec9c5]/70 dark:border-slate-700">
                  <Input
                    label="Label"
                    value={labelOverride ?? derivedDefaults.label}
                    onChange={(e) => setLabelOverride(e.target.value)}
                    helperText='e.g. "FIRST SEMESTER"'
                  />
                  <Input
                    label="Sequence"
                    type="number"
                    min="0"
                    value={String(sequenceOverride ?? derivedDefaults.sequence)}
                    onChange={(e) => setSequenceOverride(parseInt(e.target.value, 10) || 0)}
                    helperText="Lower numbers come first on transcripts."
                  />
                  {derivedDefaults.semesterType === 'RESIT' && (
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                        <span className="inline-flex items-center gap-1.5">
                          Parent semester
                          <HelpHint content="Auto-resolves to the regular semester with the same number. Override if you need to point this resit at a different parent." />
                        </span>
                      </label>
                      <select
                        value={parentOverride ?? derivedDefaults.parentSemester ?? ''}
                        onChange={(e) => setParentOverride(e.target.value || null)}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                      >
                        <option value="">None</option>
                        {sessionSemesters.filter(s => s.semesterType === 'REGULAR').map(s => (
                          <option key={s.id} value={s.id}>{s.label}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </details>
            )}

            <div className="mt-4 flex items-center gap-2">
              <Button
                variant="primary"
                onClick={handleCreateSemester}
                loading={savingSemester}
                disabled={!isAdmin || !derivedDefaults || savingSemester}
                icon="fa-solid fa-plus"
              >
                Create Semester
              </Button>
              {!derivedDefaults && <span className="text-xs text-slate-500">All semester slots for this year are already created.</span>}
            </div>
          </div>
        )}
      </Card>

      <Card padding="md" className="space-y-4">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
              Registration Schedule
              <HelpHint content="Saving a schedule completes the Admin handoff prerequisites for HOD course setup." />
            </h2>
            <p className="text-sm text-slate-500 mt-1">HOD setup unlocks after the academic year, semester and schedule exist.</p>
          </div>
          <Badge variant={scheduleComplete ? 'success' : 'warning'}>{scheduleComplete ? 'Ready' : 'Needed'}</Badge>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Input label="Open at" type="datetime-local" value={gateOpenAt} onChange={(e) => setGateOpenAt(e.target.value)} />
          <Input label="Close at" type="datetime-local" value={gateCloseAt} onChange={(e) => setGateCloseAt(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
          <input type="checkbox" checked={gateEnabled} onChange={(e) => setGateEnabled(e.target.checked)} className="accent-brand-600" />
          Enable scheduled enforcement
        </label>
        <Button onClick={handleSaveSchedule} loading={busy} disabled={!isAdmin || !selectedSemesterId || busy} icon="fa-solid fa-clock">
          Save Schedule
        </Button>
      </Card>

      <Card padding="md" className="space-y-4">
        <header>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
            Final Student Registration Gate
            <HelpHint content="Open this only after departments have mounted courses, assigned tutors and opened course registration." />
          </h2>
          <p className="text-sm text-slate-500 mt-1">This is the semester-wide student registration switch.</p>
        </header>
        <label className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300">
          <input type="checkbox" checked={registrationOpen} onChange={(e) => setRegistrationOpen(e.target.checked)} className="mt-0.5 accent-brand-600" />
          <span><span className="font-semibold">Registration open</span><span className="block text-xs text-slate-500">Master switch for student course registration.</span></span>
        </label>
        <label className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300">
          <input type="checkbox" checked={feeGateOpen} onChange={(e) => setFeeGateOpen(e.target.checked)} className="mt-0.5 accent-brand-600" />
          <span><span className="font-semibold">Fee gate open</span><span className="block text-xs text-slate-500">Use when bills and fee policy are ready.</span></span>
        </label>
        {!canOpenStudentGate && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            <i className="fa-solid fa-lock mr-1" />
            {studentGateLockReason}
          </p>
        )}
        <Button onClick={handleSaveRegistration} loading={busy} disabled={!isAdmin || !selectedSemesterId || busy || !canOpenStudentGate} icon="fa-solid fa-door-open">
          Save Registration Gate
        </Button>
      </Card>

      {(message || error) && (
        <p className={`text-sm ${error ? 'text-red-600' : 'text-emerald-700'}`} role="status">
          {error ?? message}
        </p>
      )}
    </div>
  );
};

export default AcademicPeriodWorkflowPanel;
