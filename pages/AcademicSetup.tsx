import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, Semester, CreateSemesterPayload } from '../types';
import { Navigate } from 'react-router-dom';
import AdminAssessmentConfig from '../components/AdminAssessmentConfig';
import AdminSystemMaintenance from '../components/AdminSystemMaintenance';
import { fetchAcademicConfig, fetchDebarmentThreshold, saveDebarmentThreshold, saveSessionConfig } from '../services/dataService';
import { fetchSemesters, createSemester } from '../services/api';
import { PageHeader, Card, Badge, Button, Input, HelpHint, EmptyState } from '../components/ui';
import SetupStepper, { deriveCompletedSteps, deriveCurrentStep, type SetupStepperState } from '../components/admin/SetupStepper';
import SessionSelect from '../components/admin/SessionSelect';
import AcademicYearsCard from '../components/admin/AcademicYearsCard';
import { useActiveSession } from '../hooks/useActiveSession';
import type { AcademicSession } from '../types';
import {
  SEMESTER_TILES,
  computeTileState,
  deriveSemesterDefaults,
  deriveSessions,
  type TileKey,
} from './AcademicSetup.helpers';

type AcademicSetupTab = 'ASSESSMENT' | 'ATTENDANCE' | 'SEMESTERS' | 'MAINTENANCE';

function tabFromHash(): AcademicSetupTab {
  if (typeof window === 'undefined') return 'ASSESSMENT';
  switch (window.location.hash.replace('#', '').toLowerCase()) {
    case 'attendance':
      return 'ATTENDANCE';
    case 'semesters':
      return 'SEMESTERS';
    case 'maintenance':
      return 'MAINTENANCE';
    default:
      return 'ASSESSMENT';
  }
}

const TAB_HASH: Record<AcademicSetupTab, string> = {
  ASSESSMENT: '#assessment',
  ATTENDANCE: '#attendance',
  SEMESTERS: '#semesters',
  MAINTENANCE: '#maintenance',
};

// Convert an ISO string from the server into a value the native datetime-local
// input accepts (YYYY-MM-DDTHH:MM in the user's local timezone).
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const AcademicSetup: React.FC = () => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<AcademicSetupTab>(() => tabFromHash());

  // Attendance debarment threshold
  const [threshold, setThreshold] = useState<number>(21);
  const [thresholdInput, setThresholdInput] = useState<string>('21');
  const [thresholdSaving, setThresholdSaving] = useState(false);
  const [thresholdSaved, setThresholdSaved] = useState(false);

  // Semesters
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [currentConfig, setCurrentConfig] = useState<{
    academicYear?: string;
    semester?: string;
    isOpen?: boolean;
    feeGateOpen?: boolean;
    registrationOpenAt?: string | null;
    registrationCloseAt?: string | null;
    autoGateEnabled?: boolean;
  } | null>(null);
  // PR 4 — Scheduled-gate editor state.
  const [gateOpenAt, setGateOpenAt] = useState<string>('');
  const [gateCloseAt, setGateCloseAt] = useState<string>('');
  const [gateEnabled, setGateEnabled] = useState<boolean>(false);
  const [gateSaving, setGateSaving] = useState(false);
  const [gateMessage, setGateMessage] = useState<string | null>(null);
  // P6 gap-2 — Open Registration footer band: isOpen + feeGateOpen toggles
  // for the currently active AcademicConfig.
  const [registrationOpenInput, setRegistrationOpenInput] = useState<boolean>(false);
  const [feeGateOpenInput, setFeeGateOpenInput] = useState<boolean>(false);
  const [registrationSaving, setRegistrationSaving] = useState<boolean>(false);
  const [registrationMessage, setRegistrationMessage] = useState<string | null>(null);
  const [semLoading, setSemLoading] = useState(false);
  const [semSaving, setSemSaving] = useState(false);
  const [semError, setSemError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // P4 — canonical sessions list + active session detection comes from the
  // shared useActiveSession hook. Local `selectedSessionId` state still owns
  // the operator's current choice so a user override survives the hook's
  // re-fetch (P4 checkpoint).
  const {
    sessions: hookSessions,
    activeSession: hookActiveSession,
    loading: hookLoading,
    refetch: refetchActiveSession,
  } = useActiveSession();
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [selectedTile, setSelectedTile] = useState<TileKey | null>(null);
  const [labelOverride, setLabelOverride] = useState<string | null>(null);
  const [sequenceOverride, setSequenceOverride] = useState<number | null>(null);
  const [parentOverride, setParentOverride] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);

  useEffect(() => {
    const loadThreshold = async () => {
      const t = await fetchDebarmentThreshold();
      setThreshold(t);
      setThresholdInput(String(t));
    };
    loadThreshold();
  }, []);

  useEffect(() => {
    const onHashChange = () => setActiveTab(tabFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleTabChange = (tab: AcademicSetupTab) => {
    setActiveTab(tab);
    window.history.replaceState(null, '', TAB_HASH[tab]);
  };

  useEffect(() => {
    if (activeTab !== 'SEMESTERS') return;
    setSemLoading(true);
    Promise.all([fetchSemesters(), fetchAcademicConfig().catch(() => null)])
      .then(([semesterRows, config]) => {
        setSemesters(semesterRows);
        const cfg = config as typeof currentConfig;
        setCurrentConfig(cfg);
        // Hydrate the scheduled-gate editor from the latest config.
        setGateOpenAt(cfg?.registrationOpenAt ? toLocalInput(cfg.registrationOpenAt) : '');
        setGateCloseAt(cfg?.registrationCloseAt ? toLocalInput(cfg.registrationCloseAt) : '');
        setGateEnabled(!!cfg?.autoGateEnabled);
        setRegistrationOpenInput(!!cfg?.isOpen);
        setFeeGateOpenInput(!!cfg?.feeGateOpen);
      })
      .catch(() => setSemError('Failed to load semesters.'))
      .finally(() => setSemLoading(false));
  }, [activeTab]);

  const handleSaveThreshold = async () => {
    const val = parseInt(thresholdInput, 10);
    if (isNaN(val) || val < 1 || val > 365) return;
    setThresholdSaving(true);
    try {
      await saveDebarmentThreshold(val);
      setThreshold(val);
      setThresholdSaved(true);
      setTimeout(() => setThresholdSaved(false), 3000);
    } catch (e) {
      console.error('Failed to save threshold:', e);
    } finally {
      setThresholdSaving(false);
    }
  };

  // Prefer the hook's canonical sessions list. Fall back to deriving sessions
  // from the local `semesters` snapshot if the academic-sessions endpoint is
  // empty or unreachable — this keeps the form usable when the new endpoint
  // is offline.
  const sessionsList = useMemo(
    () => (hookSessions.length > 0 ? hookSessions : deriveSessions(semesters)),
    [hookSessions, semesters],
  );

  const sessionSemesters = useMemo(
    () => semesters.filter((s) => s.academicSession === selectedSessionId),
    [semesters, selectedSessionId],
  );

  const tileStates = useMemo(
    () => SEMESTER_TILES.map((t) => ({ tile: t, state: computeTileState(t, sessionSemesters) })),
    [sessionSemesters],
  );

  // Pre-select active session once the sessions list resolves. Active session
  // comes from the hook's match against `AcademicConfig.academicYear`; the
  // selected id is owned by the page so user overrides persist across
  // re-fetches.
  useEffect(() => {
    if (selectedSessionId || sessionsList.length === 0) return;
    const fromHook = hookActiveSession?.id;
    const fromDerived = sessionsList.find((s) => s.label === currentConfig?.academicYear)?.id;
    setSelectedSessionId(fromHook ?? fromDerived ?? sessionsList[0].id);
  }, [sessionsList, hookActiveSession, currentConfig?.academicYear, selectedSessionId]);

  // Pre-select the first available tile whenever the underlying state shifts.
  useEffect(() => {
    const current = tileStates.find((ts) => ts.tile.key === selectedTile);
    if (current && current.state.kind === 'available') return;
    const firstAvailable = tileStates.find((ts) => ts.state.kind === 'available');
    setSelectedTile(firstAvailable?.tile.key ?? null);
  }, [tileStates, selectedTile]);

  // Reset Advanced overrides whenever the operator switches tiles.
  useEffect(() => {
    setLabelOverride(null);
    setSequenceOverride(null);
    setParentOverride(null);
  }, [selectedTile]);

  const derivedDefaults = useMemo(() => {
    if (!selectedSessionId || !selectedTile) return null;
    return deriveSemesterDefaults(selectedSessionId, selectedTile, sessionSemesters);
  }, [selectedSessionId, selectedTile, sessionSemesters]);

  const handleCreateSemester = async () => {
    if (!derivedDefaults) {
      setSemError('Select a session and a semester tile first.');
      return;
    }
    const payload: CreateSemesterPayload = {
      ...derivedDefaults,
      label: labelOverride ?? derivedDefaults.label,
      sequence: sequenceOverride ?? derivedDefaults.sequence,
      parentSemester:
        derivedDefaults.semesterType === 'RESIT'
          ? (parentOverride ?? derivedDefaults.parentSemester)
          : null,
    };
    setSemSaving(true);
    setSemError(null);
    try {
      const created = await createSemester(payload);
      setSemesters((prev) => [...prev, created].sort((a, b) => a.sequence - b.sequence));
      setAdvancedOpen(false);
    } catch (e: any) {
      setSemError(e?.message || 'Failed to create semester.');
    } finally {
      setSemSaving(false);
    }
  };

  const handleSaveRegistration = async () => {
    if (!currentConfig?.academicYear || !currentConfig?.semester) {
      setRegistrationMessage('No active academic config to update.');
      return;
    }
    setRegistrationSaving(true);
    setRegistrationMessage(null);
    try {
      await saveSessionConfig(currentConfig.academicYear, currentConfig.semester, {
        isOpen: registrationOpenInput,
        feeGateOpen: feeGateOpenInput,
      });
      const fresh = await fetchAcademicConfig();
      setCurrentConfig(fresh as typeof currentConfig);
      setRegistrationMessage('Registration settings saved.');
      setTimeout(() => setRegistrationMessage(null), 4000);
    } catch (e: any) {
      setRegistrationMessage(e?.message || 'Failed to save registration settings.');
    } finally {
      setRegistrationSaving(false);
    }
  };

  const handleSaveScheduledGates = async () => {
    if (!currentConfig?.academicYear || !currentConfig?.semester) {
      setGateMessage('No active academic config to schedule against.');
      return;
    }
    setGateSaving(true);
    setGateMessage(null);
    try {
      await saveSessionConfig(currentConfig.academicYear, currentConfig.semester, {
        registrationOpenAt: gateOpenAt ? new Date(gateOpenAt).toISOString() : null,
        registrationCloseAt: gateCloseAt ? new Date(gateCloseAt).toISOString() : null,
        autoGateEnabled: gateEnabled,
      });
      const fresh = await fetchAcademicConfig();
      setCurrentConfig(fresh as typeof currentConfig);
      setGateMessage('Schedule saved. The Celery beat task will enforce it.');
      setTimeout(() => setGateMessage(null), 4000);
    } catch (e: any) {
      setGateMessage(e?.message || 'Failed to save schedule.');
    } finally {
      setGateSaving(false);
    }
  };

  // P2a — when the operator creates a new academic year, refresh the hook's
  // sessions list and auto-select the new year in the SessionSelect below.
  const handleAcademicYearCreated = async (newSession: AcademicSession) => {
    setSelectedSessionId(newSession.id);
    setSemError(null);
    await refetchActiveSession();
  };

  const handleToggleSemester = async (s: Semester, targetOpen: boolean) => {
    setTogglingId(s.id);
    setSemError(null);
    try {
      await saveSessionConfig(s.academicSessionLabel, String(s.semesterNumber), {
        isOpen: targetOpen,
      });
      const [semesterRows, config] = await Promise.all([
        fetchSemesters(),
        fetchAcademicConfig(),
      ]);
      setSemesters(semesterRows);
      setCurrentConfig(config as typeof currentConfig);
    } catch (e: any) {
      setSemError(e?.message || 'Failed to update semester state.');
    } finally {
      setTogglingId(null);
    }
  };

  // Security Check
  if (user?.role !== UserRole.HOD && user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  const isAdmin = user?.role === UserRole.ADMIN;

  // Workflow stepper state. Mount/assign/open-registration completion is
  // populated by later phases that own the CourseOffering data.
  const stepperState: SetupStepperState = {
    hasActiveConfig: !!currentConfig?.academicYear,
    gatesConfigured:
      !!currentConfig?.autoGateEnabled
      || (!!currentConfig?.registrationOpenAt && !!currentConfig?.registrationCloseAt),
    hasMountedCourses: false,
    allTutorsAssigned: false,
    // "Fully open" means both gates are flipped — the contract from the plan.
    // feeGateOpen is the presence-of-policy gate (see CLAUDE.md).
    registrationFullyOpen: !!currentConfig?.isOpen && !!currentConfig?.feeGateOpen,
  };
  const currentStep = deriveCurrentStep(stepperState);
  const completedSteps = deriveCompletedSteps(stepperState);

  const tabCls = (t: string, danger = false) => {
    const active = activeTab === t;
    const base = 'px-4 py-2.5 text-sm font-bold rounded-2xl border';
    if (active && danger) return `${base} border-red-200 bg-red-50 text-red-700 dark:text-red-400 dark:border-red-900/60 dark:bg-red-950/20`;
    if (active) return `${base} border-brand-700 bg-brand-700 text-white dark:border-brand-500 dark:bg-brand-500/20 dark:text-brand-100`;
    return `${base} border-transparent text-slate-500 hover:text-brand-800 hover:bg-brand-50 dark:text-slate-400 dark:hover:bg-slate-800`;
  };

  return (
    <div className="space-y-5 pb-20">
      <PageHeader
        title="Academic Setup"
        subtitle="Manage assessment rules, attendance thresholds, and academic periods."
        icon="fa-solid fa-gear"
      />

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 rounded-[24px] border border-[#bec9c5]/70 bg-white/90 p-1.5 shadow-soft dark:border-slate-700 dark:bg-slate-800">
        <Button variant="ghost" onClick={() => handleTabChange('ASSESSMENT')} icon="fa-solid fa-clipboard-question" className={tabCls('ASSESSMENT')}>
          Assessments
        </Button>
        <Button variant="ghost" onClick={() => handleTabChange('ATTENDANCE')} icon="fa-solid fa-clipboard-user" className={tabCls('ATTENDANCE')}>
          Attendance
        </Button>
        <Button variant="ghost" onClick={() => handleTabChange('SEMESTERS')} icon="fa-solid fa-calendar-days" className={tabCls('SEMESTERS')}>
          Semesters
        </Button>
        {isAdmin && (
          <Button variant="ghost" onClick={() => handleTabChange('MAINTENANCE')} icon="fa-solid fa-screwdriver-wrench" className={tabCls('MAINTENANCE', true)}>
            Maintenance
          </Button>
        )}
      </div>

      <Card padding="md" variant="panel" className="overflow-hidden">
        {activeTab === 'ASSESSMENT' ? <AdminAssessmentConfig /> :
         activeTab === 'ATTENDANCE' ? (
          <div className="max-w-xl">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1 inline-flex items-center gap-2">
              Absence Debarment Threshold
              <HelpHint content="Students who accumulate this many absences in a course are automatically marked DEBARRED when the debarment check runs from the Attendance Summary tab. Debarred students cannot have results entered." />
            </h2>
            <p className="text-sm text-slate-500 mb-6">
              Auto-debar trigger for the Attendance Summary tab.
            </p>

            <div className="flex items-end gap-4">
              <div className="flex-1">
                <label className="block text-xs font-bold text-slate-500 uppercase mb-2">
                  <span className="inline-flex items-center gap-1.5">
                    Maximum Absences Before Debarment
                    <HelpHint content={`Warning badge shows at ${Math.floor((parseInt(thresholdInput, 10) || 21) * 0.75)} absences (75% of this threshold) to flag students approaching the cap.`} />
                  </span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1" max="365"
                    value={thresholdInput}
                    onChange={e => setThresholdInput(e.target.value)}
                    className="w-28 px-4 py-2.5 text-xl font-bold text-center border-2 border-[#bec9c5] dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 focus:border-brand-600 focus:outline-none"
                  />
                  <span className="text-slate-500 font-medium">days absent</span>
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center gap-4">
              <Button
                variant="primary"
                onClick={handleSaveThreshold}
                disabled={thresholdSaving || parseInt(thresholdInput, 10) === threshold}
                loading={thresholdSaving}
                icon="fa-solid fa-floppy-disk"
              >
                Save Threshold
              </Button>
              <HelpHint content="Updates the debarment cap. Existing debarred students are not retroactively unmarked." />
              {thresholdSaved && (
                <Badge variant="success"><i className="fa-solid fa-check-circle mr-1"></i> Saved successfully</Badge>
              )}
            </div>

            <div className="mt-8 p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-2xl">
              <h3 className="text-sm font-bold text-amber-800 dark:text-amber-300 mb-2"><i className="fa-solid fa-circle-info mr-2"></i>How Debarment Works</h3>
              <ul className="text-xs text-amber-700 dark:text-amber-400 space-y-1.5 list-disc pl-4">
                <li>Debarment is triggered manually from the Attendance &gt; Summary tab by HOD/Admin.</li>
                <li>Students exceeding the threshold get their registration status set to <strong>DEBARRED</strong>.</li>
                <li>Debarred students are locked from having results entered in the Results Entry sheet.</li>
                <li>Changing this threshold does not retroactively undebarr students.</li>
              </ul>
            </div>
          </div>
         ) : activeTab === 'SEMESTERS' ? (
          <div className="max-w-3xl space-y-6">
            {/* Workflow stepper */}
            <SetupStepper currentStep={currentStep} completedSteps={completedSteps} />

            {/* P2a — Academic Years card. Prerequisite to the workflow steps;
                deliberately rendered above the stepper-driven cards. */}
            <AcademicYearsCard
              sessions={hookSessions}
              loading={hookLoading}
              isAdmin={isAdmin}
              onCreated={handleAcademicYearCreated}
            />

            {/* Step 1 — Manage Semesters (with simplified create form) */}
            <section className="space-y-4">
              <header>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                  Manage Semesters
                  <HelpHint content="Create REGULAR and RESIT semesters for each academic session. Each tile pre-fills the label, sequence and parent semester — open Advanced to override." />
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  Create the academic period students will register against.
                </p>
              </header>

              <div className="space-y-5 rounded-[24px] border border-[#bec9c5]/70 bg-[#f1f8f7] p-5 dark:border-slate-700 dark:bg-slate-800/50">
                <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wide">New Semester</h3>

                {semLoading ? (
                  <p className="text-sm text-slate-400">
                    <i className="fa-solid fa-spinner fa-spin mr-2"></i>Loading sessions…
                  </p>
                ) : sessionsList.length === 0 ? (
                  <p className="text-sm text-amber-600 dark:text-amber-400">
                    <i className="fa-solid fa-triangle-exclamation mr-1"></i>
                    No academic years found yet. Create one in the <strong>Academic Years</strong> card above before adding semesters.
                  </p>
                ) : (
                  <>
                    {/* Session dropdown — P4: backed by useActiveSession +
                        SessionSelect. The operator's choice in `selectedSessionId`
                        survives the hook's re-fetch. */}
                    <SessionSelect
                      value={selectedSessionId}
                      onChange={setSelectedSessionId}
                      sessions={sessionsList}
                      loading={hookLoading && hookSessions.length === 0}
                      helpHint="Pre-selected to the currently active session. Switch to a different session to create historical or future semesters."
                    />

                    {/* Tile selector */}
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-2">
                        <span className="inline-flex items-center gap-1.5">
                          Which semester?
                          <HelpHint content="Pick the semester slot to create. Slots that already exist show an 'Exists' badge with an inline open/close toggle." />
                        </span>
                      </label>
                      <div role="radiogroup" aria-label="Semester slot" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        {tileStates.map(({ tile, state }) => {
                          const isAvailable = state.kind === 'available';
                          const isBlocked = state.kind === 'blocked';
                          const isExists = state.kind === 'exists';
                          const isSelected = selectedTile === tile.key;
                          const sem = isExists ? state.semester : null;
                          const isCurrentlyActive =
                            !!sem
                            && sem.academicSessionLabel === currentConfig?.academicYear
                            && String(sem.semesterNumber) === String(currentConfig?.semester);
                          const isOpen = isCurrentlyActive && !!currentConfig?.isOpen;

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
                              role={isAvailable ? 'radio' : 'presentation'}
                              aria-checked={isAvailable ? isSelected : undefined}
                              aria-disabled={isBlocked || undefined}
                              tabIndex={isAvailable ? 0 : -1}
                              onClick={isAvailable ? () => setSelectedTile(tile.key) : undefined}
                              onKeyDown={isAvailable ? (e) => {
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
                                    <HelpHint
                                      content="RESIT semesters only allow students with a published failing grade (E) to register courses."
                                      side="left"
                                    />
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

                              {isExists && isAdmin && sem && (
                                <div className="flex items-center gap-1.5 mt-auto" onClick={(e) => e.stopPropagation()}>
                                  <Button
                                    variant={isOpen ? 'danger' : 'secondary'}
                                    size="sm"
                                    onClick={() => handleToggleSemester(sem, !isOpen)}
                                    loading={togglingId === sem.id}
                                    icon={isOpen ? 'fa-solid fa-lock' : 'fa-solid fa-lock-open'}
                                  >
                                    {isOpen ? 'Close' : 'Open'}
                                  </Button>
                                  <HelpHint content="Opening this semester will automatically close any other open semester." />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Advanced disclosure */}
                    {selectedTile && derivedDefaults && (
                      <details
                        open={advancedOpen}
                        onToggle={(e) => setAdvancedOpen((e.target as HTMLDetailsElement).open)}
                        className="rounded-2xl bg-white dark:bg-slate-900 border border-[#bec9c5]/70 dark:border-slate-700"
                      >
                        <summary className="cursor-pointer px-4 py-2 text-sm font-medium text-brand-800 dark:text-slate-300 hover:bg-brand-50 dark:hover:bg-slate-800/50 select-none">
                          <span className="inline-flex items-center gap-2">
                            <i className="fa-solid fa-chevron-right text-xs transition-transform" style={{ transform: advancedOpen ? 'rotate(90deg)' : 'none' }} aria-hidden="true" />
                            Advanced (auto-filled — click to override)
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
                                  Parent Semester
                                  <HelpHint content="Auto-resolves to the regular semester with the same number. Override if you need to point this resit at a different parent." />
                                </span>
                              </label>
                              <select
                                value={parentOverride ?? derivedDefaults.parentSemester ?? ''}
                                onChange={(e) => setParentOverride(e.target.value || null)}
                                className="w-full rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                              >
                                <option value="">— None —</option>
                                {sessionSemesters
                                  .filter((s) => s.semesterType === 'REGULAR')
                                  .map((s) => (
                                    <option key={s.id} value={s.id}>{s.label}</option>
                                  ))}
                              </select>
                            </div>
                          )}
                        </div>
                      </details>
                    )}

                    {semError && <p className="text-sm text-red-600 dark:text-red-400">{semError}</p>}

                    <div className="flex items-center gap-2">
                      <Button
                        variant="primary"
                        onClick={handleCreateSemester}
                        loading={semSaving}
                        disabled={!derivedDefaults || semSaving}
                        icon="fa-solid fa-plus"
                      >
                        Create Semester
                      </Button>
                      <HelpHint content="Adds a new semester to the selected session. Sequence controls transcript ordering — lower numbers appear first." />
                      {!derivedDefaults && !semLoading && sessionsList.length > 0 && (
                        <span className="text-xs text-slate-500">All four slots in this session are already created.</span>
                      )}
                    </div>
                  </>
                )}
              </div>
            </section>

            {/* Step 2 — Scheduled Registration Gates */}
            <section className="space-y-4">
              <header className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                    Schedule Registration Gates
                    <HelpHint content="When enabled, a periodic Celery task flips the active semester's isOpen / feeGateOpen automatically at the times below. Leave disabled to continue using the manual per-semester open/close toggle on each tile above." />
                  </h2>
                  <p className="text-sm text-slate-500 mt-1">
                    Pick when the active semester opens and closes registration.
                  </p>
                </div>
                <Badge variant={gateEnabled ? 'success' : 'neutral'}>{gateEnabled ? 'Enabled' : 'Disabled'}</Badge>
              </header>

              {!currentConfig?.academicYear ? (
                <EmptyState
                  icon="fa-solid fa-circle-info"
                  title="Create a semester first"
                  description="Schedule editing unlocks once an AcademicConfig exists. Use the tiles above to open one."
                />
              ) : (
                <div className="bg-[#f1f8f7] dark:bg-slate-800/50 rounded-[24px] p-5 border border-[#bec9c5]/70 dark:border-slate-700 space-y-4">
                  <p className="text-xs text-slate-500">
                    Editing schedule for{' '}
                    <span className="font-mono font-bold">{currentConfig.academicYear} S{currentConfig.semester}</span>.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                        <span className="inline-flex items-center gap-1.5">
                          Open at
                          <HelpHint content="The datetime when the Celery task will flip the active semester's isOpen flag to true." />
                        </span>
                      </label>
                      <input
                        type="datetime-local"
                        value={gateOpenAt}
                        onChange={(e) => setGateOpenAt(e.target.value)}
                        className="w-full rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                        <span className="inline-flex items-center gap-1.5">
                          Close at
                          <HelpHint content="The datetime when the task will flip isOpen back to false. After this, students can no longer register." />
                        </span>
                      </label>
                      <input
                        type="datetime-local"
                        value={gateCloseAt}
                        onChange={(e) => setGateCloseAt(e.target.value)}
                        className="w-full rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={gateEnabled}
                      onChange={(e) => setGateEnabled(e.target.checked)}
                      className="accent-brand-600"
                    />
                    Enable scheduled gate enforcement
                    <HelpHint content="Without this flag the times above are stored but not enforced. Toggle it on to let the Celery beat task apply them." />
                  </label>
                  <div className="flex items-center gap-2">
                    <Button
                      onClick={handleSaveScheduledGates}
                      loading={gateSaving}
                      disabled={!currentConfig?.academicYear || gateSaving}
                      icon="fa-solid fa-clock"
                    >
                      Save Schedule
                    </Button>
                    <HelpHint content="Stores the open/close datetimes. Takes effect only when 'Enable scheduled gate enforcement' is checked." />
                    {gateMessage && <span className="text-xs text-slate-500">{gateMessage}</span>}
                  </div>
                </div>
              )}
            </section>

            {/* Step 3 — Open Registration footer band. Single commit point for
                isOpen + feeGateOpen on the active AcademicConfig. */}
            <section className="space-y-4">
              <header>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                  Open Registration
                  <HelpHint content="Final step: flip both registration switches on the active semester. Students can only register when isOpen AND feeGateOpen are both true (when a fee policy exists for the semester)." />
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  Commit the active semester for student course registration.
                </p>
              </header>

              {!currentConfig?.academicYear ? (
                <EmptyState
                  icon="fa-solid fa-circle-info"
                  title="No active semester"
                  description="Open a semester via a tile above first; registration switches unlock then."
                />
              ) : (
                <div className="bg-[#f1f8f7] dark:bg-slate-800/50 rounded-[24px] p-5 border border-[#bec9c5]/70 dark:border-slate-700 space-y-4">
                  <p className="text-xs text-slate-500">
                    Editing registration for{' '}
                    <span className="font-mono font-bold">{currentConfig.academicYear} S{currentConfig.semester}</span>.
                  </p>

                  <label className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={registrationOpenInput}
                      onChange={(e) => setRegistrationOpenInput(e.target.checked)}
                      className="mt-0.5 accent-brand-600 w-4 h-4"
                    />
                    <span className="flex-1">
                      <span className="font-semibold inline-flex items-center gap-1.5">
                        Registration open
                        <HelpHint content="When checked, the active AcademicConfig.isOpen flag is true and students can submit course registrations (subject to fee gate and per-course gates)." />
                      </span>
                      <span className="block text-xs text-slate-500 mt-0.5">
                        Master switch for student course registration on this semester.
                      </span>
                    </span>
                  </label>

                  <label className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={feeGateOpenInput}
                      onChange={(e) => setFeeGateOpenInput(e.target.checked)}
                      className="mt-0.5 accent-brand-600 w-4 h-4"
                    />
                    <span className="flex-1">
                      <span className="font-semibold inline-flex items-center gap-1.5">
                        Fee gate open
                        <HelpHint content="When checked AND a FeeItem exists for this semester, only students whose StudentBill.status='PAID' can register. Set to true once fee structures are finalised and bills have been issued. When no FeeItem exists for the semester, this flag is moot (school is billing externally)." />
                      </span>
                      <span className="block text-xs text-slate-500 mt-0.5">
                        Presence-of-policy fee gate (CLAUDE.md). Defer until bills are issued.
                      </span>
                    </span>
                  </label>

                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      variant="primary"
                      onClick={handleSaveRegistration}
                      loading={registrationSaving}
                      disabled={registrationSaving}
                      icon="fa-solid fa-door-open"
                    >
                      Save &amp; Open
                    </Button>
                    <HelpHint content="Saves both switches in one call. Students see the change on their next page load." />
                    {registrationMessage && (
                      <span className="text-xs text-slate-500">{registrationMessage}</span>
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>
         ) : (activeTab === 'MAINTENANCE' && isAdmin ? <AdminSystemMaintenance /> : null)}
      </Card>
    </div>
  );
};

export default AcademicSetup;
