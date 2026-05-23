import React, { useEffect, useMemo, useState } from 'react';
import type { AcademicConfig, AcademicSession, CreateSemesterPayload, Semester } from '../../types';
import {
  createSemester,
  fetchSemesters,
} from '../../services/api';
import { fetchAcademicConfig, saveSessionConfig } from '../../services/dataService';
import { Badge, Button, Card, EmptyState, HelpHint, Input } from '../ui';
import LocalDateTimePicker from '../ui/LocalDateTimePicker';
import { useToast } from '../Toast';
import SessionSelect from './SessionSelect';
import {
  SEMESTER_TILES,
  computeTileState,
  deriveSemesterDefaults,
  semesterSlotDisplayLabel,
  type TileKey,
} from '../../pages/AcademicSetup.helpers';

type ConfigState = Pick<
  AcademicConfig,
  'academicYear' | 'semester' | 'isOpen' | 'feeGateOpen' | 'registrationOpenAt' | 'registrationCloseAt' | 'autoGateEnabled'
> & { id?: string | number } | null;

interface CourseGateSummary {
  total: number;
  assigned: number;
  open: number;
  ready: number;
}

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
  courseGateSummary?: CourseGateSummary;
  initialConfig?: ConfigState;
  readinessNow?: Date;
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

function readinessTone(isReady: boolean, isPartial = false) {
  if (isReady) return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800';
  if (isPartial) return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800';
  return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-800';
}

function scheduleWindowStatus(
  enabled: boolean,
  openAt: string,
  closeAt: string,
  now: Date,
): { label: string; ready: boolean; partial: boolean; detail: string } {
  if (!enabled || !openAt || !closeAt) {
    return { label: 'NOT ENFORCED', ready: true, partial: false, detail: 'Date window is not blocking registration.' };
  }
  const open = new Date(openAt);
  const close = new Date(closeAt);
  if (Number.isNaN(open.getTime()) || Number.isNaN(close.getTime()) || close <= open) {
    return { label: 'NOT ENFORCED', ready: true, partial: false, detail: 'Date window is not blocking registration.' };
  }
  if (now < open) {
    return { label: 'NOT STARTED', ready: false, partial: true, detail: 'Registration starts at the scheduled open date.' };
  }
  if (now > close) {
    return { label: 'ENDED', ready: false, partial: false, detail: 'Registration ended at the scheduled close date.' };
  }
  return { label: 'INSIDE WINDOW', ready: true, partial: false, detail: 'Current date is inside the registration window.' };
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
  courseGateSummary = { total: 0, assigned: 0, open: 0, ready: 0 },
  initialConfig = null,
  readinessNow,
}) => {
  const { showToast } = useToast();
  const [config, setConfig] = useState<ConfigState>(initialConfig);
  const [semRows, setSemRows] = useState<Semester[]>(semesters);
  const [selectedTile, setSelectedTile] = useState<TileKey | null>(null);
  const [sequenceOverride, setSequenceOverride] = useState<number | null>(null);
  const [parentOverride, setParentOverride] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [savingSemester, setSavingSemester] = useState(false);
  const [togglingSemesterId, setTogglingSemesterId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gateOpenAt, setGateOpenAt] = useState(initialConfig?.registrationOpenAt ? toLocalInput(initialConfig.registrationOpenAt) : '');
  const [gateCloseAt, setGateCloseAt] = useState(initialConfig?.registrationCloseAt ? toLocalInput(initialConfig.registrationCloseAt) : '');
  const [gateEnabled, setGateEnabled] = useState(!!initialConfig?.autoGateEnabled);
  const [registrationOpen, setRegistrationOpen] = useState(!!initialConfig?.isOpen);
  const [feeGateOpen, setFeeGateOpen] = useState(!!initialConfig?.feeGateOpen);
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
  const selectedSemesterTile = useMemo(
    () => selectedSemester
      ? SEMESTER_TILES.find(
        tile => tile.semNum === selectedSemester.semesterNumber && tile.type === selectedSemester.semesterType,
      )?.key ?? null
      : null,
    [selectedSemester],
  );
  const derivedDefaults = useMemo(
    () => selectedSessionId && selectedTile ? deriveSemesterDefaults(selectedSessionId, selectedTile, sessionSemesters) : null,
    [selectedSessionId, selectedTile, sessionSemesters],
  );
  const semesterSelectorValue = selectedSemesterId || (selectedTile ? `create:${selectedTile}` : '');
  const scheduleComplete = !!gateEnabled || (!!gateOpenAt && !!gateCloseAt);
  const scheduleStatus = scheduleWindowStatus(gateEnabled, gateOpenAt, gateCloseAt, readinessNow ?? new Date());
  const courseGateTone = readinessTone(
    courseGateSummary.total > 0 && courseGateSummary.ready === courseGateSummary.total,
    courseGateSummary.ready > 0 && courseGateSummary.ready < courseGateSummary.total,
  );
  const semesterGateTone = readinessTone(registrationOpen);
  const scheduleTone = readinessTone(scheduleStatus.ready, scheduleStatus.partial);
  const courseGateLabel = courseGateSummary.total > 0
    ? `${courseGateSummary.ready}/${courseGateSummary.total} COURSES READY`
    : 'NO COURSES MOUNTED';

  useEffect(() => {
    if (selectedSemesterId) {
      if (selectedTile) setSelectedTile(null);
      return;
    }
    const current = tileStates.find(ts => ts.tile.key === selectedTile);
    if (current?.state.kind === 'available') return;
    setSelectedTile(tileStates.find(ts => ts.state.kind === 'available')?.tile.key ?? null);
  }, [selectedSemesterId, selectedTile, tileStates]);

  useEffect(() => {
    if (!selectedSemesterTile) return;
    setSelectedTile(null);
  }, [selectedSemesterTile]);

  useEffect(() => {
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
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Selected semester / slot</label>
            <select
              value={semesterSelectorValue}
              onChange={(e) => {
                const value = e.target.value;
                if (value.startsWith('create:')) {
                  onSemesterChange('');
                  setSelectedTile(value.replace('create:', '') as TileKey);
                  return;
                }
                onSemesterChange(value);
                setSelectedTile(null);
              }}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            >
              <option value="">Select semester or slot</option>
              {tileStates.map(({ tile, state }) => {
                if (state.kind === 'exists') {
                  return (
                    <option key={tile.key} value={state.semester.id}>
                      {semesterSlotDisplayLabel(state.semester.semesterNumber, state.semester.semesterType, true)}
                    </option>
                  );
                }
                if (state.kind === 'available') {
                  return (
                    <option key={tile.key} value={`create:${tile.key}`}>
                      {semesterSlotDisplayLabel(tile.semNum, tile.type, false)}
                    </option>
                  );
                }
                return (
                  <option key={tile.key} value={`blocked:${tile.key}`} disabled>
                    {semesterSlotDisplayLabel(tile.semNum, tile.type, false)}
                  </option>
                );
              })}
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
                const semester = isExists ? state.semester : null;
                const isSelected = isExists
                  ? String(semester?.id ?? '') === String(selectedSemesterId)
                  : !selectedSemesterId && selectedTile === tile.key;
                const isCurrentlyActive =
                  !!semester
                  && semester.academicSessionLabel === config?.academicYear
                  && String(semester.semesterNumber) === String(config?.semester);
                const isOpen = isCurrentlyActive && !!config?.isOpen;
                const displayLabel = isExists && semester
                  ? semesterSlotDisplayLabel(semester.semesterNumber, semester.semesterType, true)
                  : semesterSlotDisplayLabel(tile.semNum, tile.type, false);
                const tileBase = 'relative rounded-2xl border-2 p-3 transition-all flex flex-col gap-2 min-h-[6.5rem] text-left';
                const tileColour = isAvailable
                  ? (isSelected
                    ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/20 shadow-sm cursor-pointer'
                    : 'border-[#bec9c5]/70 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-brand-300 cursor-pointer')
                  : isExists
                    ? (isSelected
                      ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/20 shadow-sm cursor-pointer'
                      : 'border-[#bec9c5]/70 dark:border-slate-700 bg-white/70 dark:bg-slate-800/40 hover:border-brand-300 cursor-pointer')
                    : 'border-[#bec9c5]/50 dark:border-slate-800 bg-white/50 dark:bg-slate-900/40 opacity-60';

                return (
                  <div
                    key={tile.key}
                    role={(isAvailable || isExists) && isAdmin ? 'radio' : 'presentation'}
                    aria-checked={(isAvailable || isExists) && isAdmin ? isSelected : undefined}
                    aria-disabled={(isBlocked || !isAdmin) || undefined}
                    tabIndex={(isAvailable || isExists) && isAdmin ? 0 : -1}
                    onClick={(isAvailable || isExists) && isAdmin ? () => {
                      if (isExists && semester) {
                        onSemesterChange(semester.id);
                        setSelectedTile(null);
                        return;
                      }
                      onSemesterChange('');
                      setSelectedTile(tile.key);
                    } : undefined}
                    onKeyDown={(isAvailable || isExists) && isAdmin ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (isExists && semester) {
                          onSemesterChange(semester.id);
                          setSelectedTile(null);
                          return;
                        }
                        onSemesterChange('');
                        setSelectedTile(tile.key);
                      }
                    } : undefined}
                    className={`${tileBase} ${tileColour}`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <div>
                        <p className={`text-sm font-bold ${tile.type === 'RESIT' ? 'text-amber-700 dark:text-amber-300' : 'text-slate-900 dark:text-white'}`}>
                          {displayLabel}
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
                    <HelpHint content="Override the auto-derived sequence or parent. The semester label is standardized automatically." />
                  </span>
                </summary>
                <div className="px-4 py-3 space-y-3 border-t border-[#bec9c5]/70 dark:border-slate-700">
                  <Input
                    label="Label"
                    value={derivedDefaults.label}
                    disabled
                    helperText="Semester labels are standardized automatically."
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
                          <option key={s.id} value={s.id}>
                            {semesterSlotDisplayLabel(s.semesterNumber, s.semesterType, true)}
                          </option>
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
        <header>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Can students register?</h2>
          <p className="text-sm text-slate-500 mt-1">
            Course setup ready + semester registration gate open + current date inside schedule window.
          </p>
        </header>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
            <p className="text-xs font-bold uppercase text-slate-500">Course setup</p>
            <a
              href="#assign"
              className={`mt-2 inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-black uppercase tracking-widest transition hover:underline ${courseGateTone}`}
            >
              {courseGateLabel}
            </a>
            <p className="mt-2 text-xs text-slate-500">
              Tutors assigned: {courseGateSummary.assigned}/{courseGateSummary.total} &middot; Course gates open: {courseGateSummary.open}/{courseGateSummary.total}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
            <p className="text-xs font-bold uppercase text-slate-500">Semester gate</p>
            <span className={`mt-2 inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-black uppercase tracking-widest ${semesterGateTone}`}>
              {registrationOpen ? 'OPEN' : 'CLOSED'}
            </span>
            <p className="mt-2 text-xs text-slate-500">Master semester switch for student registration.</p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
            <p className="text-xs font-bold uppercase text-slate-500">Schedule window</p>
            <span className={`mt-2 inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-black uppercase tracking-widest ${scheduleTone}`}>
              {scheduleStatus.label}
            </span>
            <p className="mt-2 text-xs text-slate-500">{scheduleStatus.detail}</p>
          </div>
        </div>
      </Card>

      <Card padding="md" className="space-y-4">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
              Registration Schedule
              <HelpHint content="Controls the date window for student registration." />
            </h2>
            <p className="text-sm text-slate-500 mt-1">The schedule window controls when registration is allowed by date.</p>
          </div>
          <Badge variant={scheduleComplete ? 'success' : 'warning'}>{scheduleComplete ? 'Ready' : 'Needed'}</Badge>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <LocalDateTimePicker label="Open at" value={gateOpenAt} onChange={setGateOpenAt} />
          <LocalDateTimePicker label="Close at" value={gateCloseAt} onChange={setGateCloseAt} />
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
            <HelpHint content="Master semester switch. Students still need ready course setup and a valid schedule window." />
          </h2>
          <p className="text-sm text-slate-500 mt-1">This opens the semester gate after course setup and schedule readiness are in place.</p>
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
