import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import AdminCourseMounting from '../components/AdminCourseMounting';
import {
  CloneSemesterSetupUtility,
  MountByProgrammeLevelCard,
  ResitWorkflowCards,
} from '../components/admin/BulkMountPanel';
import AcademicPeriodWorkflowPanel from '../components/admin/AcademicPeriodWorkflowPanel';
import SetupStepper, {
  deriveCompletedSteps,
  deriveCurrentStep,
  type SetupStepKey,
  type SetupStepperState,
} from '../components/admin/SetupStepper';
import { Badge, Card, EmptyState, HelpHint, PageHeader, Tabs } from '../components/ui';
import { useActiveSession } from '../hooks/useActiveSession';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';
import { fetchMountedInstances } from '../services/courseService';

type CourseManagerTab = 'period' | 'mount' | 'assign' | 'resit' | 'tools';

const TAB_TO_STEP: Record<CourseManagerTab, SetupStepKey> = {
  period: 'semester',
  mount: 'mount',
  assign: 'assign',
  resit: 'mount',
  tools: 'semester',
};

interface MountedWorkflowRow {
  id: string;
  tutorId?: string;
  isRegistrationOpen?: boolean;
  courseDepartment?: string;
  programmeName?: string;
  level?: number | string;
}

function tabFromHash(canUsePeriod: boolean, isAdmin: boolean, sourceHash?: string): CourseManagerTab {
  if (typeof window === 'undefined' && !sourceHash) return canUsePeriod ? 'period' : 'mount';
  const rawHash = sourceHash ?? window.location.hash;
  const hash = rawHash.replace('#', '').toLowerCase();
  if (hash === 'mount' || hash === 'assign' || hash === 'resit') return hash;
  if (canUsePeriod && hash === 'period') return hash;
  if (isAdmin && hash === 'tools') return 'tools';
  return canUsePeriod ? 'period' : 'mount';
}

function buildDepartmentProgress(rows: MountedWorkflowRow[]) {
  const map = new Map<string, {
    department: string;
    total: number;
    assigned: number;
    open: number;
    programmes: Set<string>;
  }>();
  for (const row of rows) {
    const department = row.courseDepartment || 'Unassigned department';
    const current = map.get(department) ?? {
      department,
      total: 0,
      assigned: 0,
      open: 0,
      programmes: new Set<string>(),
    };
    current.total += 1;
    if (row.tutorId) current.assigned += 1;
    if (row.isRegistrationOpen) current.open += 1;
    if (row.programmeName) current.programmes.add(row.programmeName);
    map.set(department, current);
  }
  return [...map.values()].sort((a, b) => a.department.localeCompare(b.department));
}

export function ResitWorkflowStepper() {
  const steps = [
    {
      label: 'Preview Setup',
      icon: 'fa-solid fa-magnifying-glass-chart',
      description: 'Review offerings, skipped items, failed students, and resit registrations before writing.',
    },
    {
      label: 'Confirm Resit Setup',
      icon: 'fa-solid fa-check',
      description: 'Clone missing resit offerings and create resit registrations in one transaction.',
    },
  ];

  return (
    <ol
      aria-label="Resit setup workflow"
      className="grid grid-cols-1 md:grid-cols-2 gap-3"
    >
      {steps.map((step, index) => (
        <li
          key={step.label}
          className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="flex items-start gap-3">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300">
              <i className={step.icon} aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-bold uppercase text-slate-500">Step {index + 1}</p>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">{step.label}</h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{step.description}</p>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

const CourseManager: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const isAdmin = user?.role === UserRole.ADMIN;
  const isHod = user?.role === UserRole.HOD;
  const canUsePeriod = isAdmin || isHod;
  const routeHash = location.hash || (typeof window !== 'undefined' ? window.location.hash : '');
  const [activeTab, setActiveTab] = useState<CourseManagerTab>(() => tabFromHash(canUsePeriod, isAdmin, routeHash));
  const {
    activeConfig,
    activeSession,
    activeSemester,
    sessions,
    semesters,
    loading: sessionLoading,
    refetch: refetchActiveSession,
  } = useActiveSession();
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [selectedSemesterId, setSelectedSemesterId] = useState('');
  const [allowBlankSemesterSelection, setAllowBlankSemesterSelection] = useState(false);

  const handleSemesterSelection = useCallback((id: string) => {
    setSelectedSemesterId(id);
    setAllowBlankSemesterSelection(id === '');
  }, []);

  useEffect(() => {
    const onHashChange = () => setActiveTab(tabFromHash(canUsePeriod, isAdmin));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [canUsePeriod, isAdmin]);

  useEffect(() => {
    setActiveTab(tabFromHash(canUsePeriod, isAdmin, routeHash));
  }, [canUsePeriod, isAdmin, routeHash]);

  useEffect(() => {
    if (selectedSessionId || !activeSession) return;
    setSelectedSessionId(activeSession.id);
  }, [activeSession, selectedSessionId]);

  useEffect(() => {
    if (selectedSemesterId || allowBlankSemesterSelection || !activeSemester) return;
    if (selectedSessionId && String(activeSemester.academicSession) !== String(selectedSessionId)) return;
    setSelectedSemesterId(activeSemester.id);
  }, [activeSemester, allowBlankSemesterSelection, selectedSemesterId, selectedSessionId]);

  const selectedSemester = useMemo(
    () => semesters.find(s => String(s.id) === String(selectedSemesterId)) ?? null,
    [semesters, selectedSemesterId],
  );

  const mountedQ = useQuery({
    queryKey: ['course-manager', 'mounted-progress', selectedSemesterId],
    queryFn: async () => {
      if (!selectedSemesterId) return [] as MountedWorkflowRow[];
      return fetchMountedInstances({ semesterId: selectedSemesterId }) as Promise<MountedWorkflowRow[]>;
    },
    placeholderData: keepPreviousData,
  });
  const mountedRows = mountedQ.data ?? [];
  const mountedLoading = mountedQ.isLoading && mountedRows.length === 0;
  const mountedRefreshing = mountedQ.isFetching && !mountedQ.isLoading;
  const refreshMounted = useCallback(async () => {
    await mountedQ.refetch();
  }, [mountedQ.refetch]);

  const handleTabChange = (key: string) => {
    const next = key as CourseManagerTab;
    if (!canUsePeriod && next === 'period') return;
    if (!isAdmin && next === 'tools') return;
    setActiveTab(next);
    window.history.replaceState(null, '', `#${next}`);
  };

  const finalGateOpen = !!activeConfig?.isOpen && !!activeConfig?.feeGateOpen;
  const gatesConfigured =
    !!activeConfig?.autoGateEnabled
    || (!!activeConfig?.registrationOpenAt && !!activeConfig?.registrationCloseAt)
    || finalGateOpen;
  const setupUnlocked = !!selectedSessionId && !!selectedSemesterId && gatesConfigured;
  const hasMountedCourses = mountedRows.length > 0;
  const allTutorsAssigned = hasMountedCourses && mountedRows.every(row => !!row.tutorId);
  const registrationFullyOpen = hasMountedCourses && mountedRows.every(row => !!row.isRegistrationOpen);
  const stepperState: SetupStepperState = {
    hasActiveConfig: !!selectedSessionId && !!selectedSemesterId,
    gatesConfigured,
    hasMountedCourses,
    allTutorsAssigned,
    registrationFullyOpen: finalGateOpen,
  };
  const completedSteps = deriveCompletedSteps(stepperState);
  const currentStep = activeTab === 'period' ? deriveCurrentStep(stepperState) : TAB_TO_STEP[activeTab];
  const progressRows = useMemo(() => buildDepartmentProgress(mountedRows), [mountedRows]);
  const courseGateSummary = useMemo(() => ({
    total: mountedRows.length,
    assigned: mountedRows.filter(row => !!row.tutorId).length,
    open: mountedRows.filter(row => !!row.isRegistrationOpen).length,
    ready: mountedRows.filter(row => !!row.tutorId && !!row.isRegistrationOpen).length,
  }), [mountedRows]);
  const defaultAssignLevel = useMemo(() => {
    const focusRow = mountedRows.find(row => !row.tutorId || !row.isRegistrationOpen) ?? mountedRows[0];
    return focusRow?.level ? String(focusRow.level) : undefined;
  }, [mountedRows]);
  const canOpenStudentGate =
    progressRows.length > 0
    && progressRows.every(row => row.total > 0 && row.assigned === row.total && row.open === row.total);
  const effectiveSelectedSessionId = selectedSessionId || activeSession?.id || '';
  const regularSemestersForSelectedSession = useMemo(
    () => semesters.filter(s =>
      s.semesterType === 'REGULAR'
      && (!effectiveSelectedSessionId || String(s.academicSession) === String(effectiveSelectedSessionId))
    ),
    [effectiveSelectedSessionId, semesters],
  );
  const resitSemestersForSelectedSession = useMemo(
    () => semesters.filter(s =>
      s.semesterType === 'RESIT'
      && (!effectiveSelectedSessionId || String(s.academicSession) === String(effectiveSelectedSessionId))
    ),
    [effectiveSelectedSessionId, semesters],
  );
  const selectedPeriodIsActive = !!selectedSemester && (
    String(selectedSemester.id) === String(activeSemester?.id ?? '')
    || (
      selectedSemester.semesterType === 'RESIT'
      && String(selectedSemester.parentSemester ?? '') === String(activeSemester?.id ?? '')
    )
  );
  const isHistoricalPeriod = !!selectedSemester && !selectedPeriodIsActive;
  const selectedRegularSemesterId = selectedSemester?.semesterType === 'REGULAR' ? selectedSemesterId : '';

  const tabs = [
    ...(canUsePeriod ? [{ key: 'period', label: 'Academic Period', icon: 'fa-solid fa-calendar-days' }] : []),
    { key: 'mount', label: 'Mount Courses', icon: 'fa-solid fa-layer-group' },
    { key: 'assign', label: 'Assign Tutors', icon: 'fa-solid fa-user-check' },
    { key: 'resit', label: 'Resit Workflow', icon: 'fa-solid fa-rotate-right' },
    ...(isAdmin ? [{ key: 'tools', label: 'Admin Tools', icon: 'fa-solid fa-toolbox' }] : []),
  ];

  return (
    <div className="space-y-5 pb-36 lg:pb-0">
      <PageHeader
        title="Course Manager"
        icon="fa-solid fa-chalkboard-user"
        subtitle="Create academic periods, mount courses, assign tutors, and control registration gates."
      />

      <SetupStepper currentStep={currentStep} completedSteps={completedSteps} />

      {isHod && (
        <Card className={setupUnlocked ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/20' : 'border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/20'}>
          <div className="flex items-start gap-3 text-sm">
            <i className={`fa-solid ${setupUnlocked ? 'fa-circle-check text-emerald-600' : 'fa-clock text-amber-600'} mt-0.5`} />
            <div>
              <p className="font-bold text-slate-900 dark:text-white">
                {setupUnlocked ? 'Department setup is ready' : 'Waiting for Admin setup'}
              </p>
              <p className="text-slate-600 dark:text-slate-300">
                {setupUnlocked
                  ? 'Mount department courses, assign tutors and open course registration for the selected semester.'
                  : 'Academic year, semester and registration schedule must be completed before HOD course setup starts.'}
              </p>
            </div>
          </div>
        </Card>
      )}

      {isAdmin && (
        <Card padding="md" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
              Department Progress
              {mountedRefreshing && <i className="fa-solid fa-spinner fa-spin text-xs text-brand-600" aria-label="Refreshing department progress" />}
              <HelpHint content="Derived from mounted courses for the selected semester. Final student registration stays locked until every department row is fully assigned and open." />
            </h2>
            <Badge variant={canOpenStudentGate ? 'success' : 'warning'}>
              {canOpenStudentGate ? 'Ready for final gate' : 'Final gate locked'}
            </Badge>
          </div>
          {mountedQ.isError ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/20 dark:text-red-300">
              <span>Could not load department progress.</span>
              <button type="button" className="font-semibold underline" onClick={() => mountedQ.refetch()}>Retry</button>
            </div>
          ) : mountedLoading ? (
            <p className="text-sm text-slate-500"><i className="fa-solid fa-spinner fa-spin mr-2" />Loading department progress...</p>
          ) : progressRows.length === 0 ? (
            <EmptyState
              icon="fa-solid fa-list-check"
              title="No mounted courses for this semester"
              description="Department progress appears after HODs mount courses."
            />
          ) : (
            <div className="max-h-80 overflow-auto rounded-xl border border-slate-200 dark:border-slate-700">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900">
                  <tr className="text-left text-xs uppercase text-slate-500">
                    <th className="px-3 py-2">Department</th>
                    <th className="px-3 py-2">Courses Mounted</th>
                    <th className="px-3 py-2">Tutors Assigned</th>
                    <th className="px-3 py-2">Registration Open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {progressRows.map(row => (
                    <tr key={row.department}>
                      <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">{row.department}</td>
                      <td className="px-3 py-2">{row.total}</td>
                      <td className="px-3 py-2">{row.assigned}/{row.total}</td>
                      <td className="px-3 py-2">{row.open}/{row.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      <Tabs
        tabs={tabs}
        activeKey={activeTab}
        onChange={handleTabChange}
        variant="pills"
        className="rounded-[24px] border border-[#bec9c5]/70 bg-white/90 p-1.5 shadow-soft dark:border-slate-700 dark:bg-slate-800"
      />

      {activeTab === 'period' && canUsePeriod ? (
        <AcademicPeriodWorkflowPanel
          sessions={sessions}
          semesters={semesters}
          loading={sessionLoading}
          isAdmin={isAdmin}
          selectedSessionId={selectedSessionId}
          selectedSemesterId={selectedSemesterId}
          onSessionChange={(id) => {
            setSelectedSessionId(id);
            setAllowBlankSemesterSelection(false);
            setSelectedSemesterId(semesters.find(s => String(s.academicSession) === String(id))?.id ?? '');
          }}
          onSemesterChange={handleSemesterSelection}
          onRefresh={async () => {
            await refetchActiveSession();
            await refreshMounted();
          }}
          canOpenStudentGate={canOpenStudentGate}
          studentGateLockReason="All department rows must have mounted courses, assigned tutors and open course registration before opening the student registration gate."
          courseGateSummary={courseGateSummary}
          initialConfig={activeConfig ?? null}
        />
      ) : activeTab === 'mount' ? (
        <div className="space-y-5">
          <section className="space-y-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Mount by Programme & Level</h2>
              <p className="text-sm text-slate-500">Bulk mount all mapped courses for one programme, level, and selected regular semester.</p>
            </div>
            <MountByProgrammeLevelCard
              regularSemesters={regularSemestersForSelectedSession}
              selectedSemesterId={selectedRegularSemesterId}
              onSemesterChange={handleSemesterSelection}
              onMountComplete={refreshMounted}
            />
          </section>

          <section className="space-y-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Mount Individual Course</h2>
              <p className="text-sm text-slate-500">Select courses manually, assign tutors, and manage per-course registration controls.</p>
            </div>
            <AdminCourseMounting
              focus="mount"
              selectedSessionId={selectedSessionId}
              selectedSemesterId={selectedSemesterId}
              onSessionChange={setSelectedSessionId}
              onSemesterChange={handleSemesterSelection}
              onMountingChanged={refreshMounted}
              readOnly={isHistoricalPeriod}
              setupUnlocked={setupUnlocked}
            />
          </section>
        </div>
      ) : activeTab === 'resit' ? (
        <section className="space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Resit Workflow</h2>
            <p className="text-sm text-slate-500">Complete the local resit setup, then continue to results, approvals, and resit closure.</p>
          </div>
          <ResitWorkflowStepper />
          <ResitWorkflowCards
            regularSemesters={regularSemestersForSelectedSession}
            resitSemesters={resitSemestersForSelectedSession}
          />
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900/50">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Next steps</h3>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Link
                to="/results-entry"
                className="inline-flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:border-brand-300 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Enter Results
                <i className="fa-solid fa-arrow-right text-xs" aria-hidden="true" />
              </Link>
              <Link
                to="/approvals"
                className="inline-flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:border-brand-300 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Approve/Publish
                <i className="fa-solid fa-arrow-right text-xs" aria-hidden="true" />
              </Link>
              <Link
                to="/promotions"
                className="inline-flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:border-brand-300 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Close Resit Window
                <i className="fa-solid fa-arrow-right text-xs" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      ) : activeTab === 'tools' && isAdmin ? (
        <Card variant="panel" padding="md" className="space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Admin Tools</h2>
            <p className="text-sm text-slate-500">Utility tasks kept outside the guided mounting flow.</p>
          </div>
          <CloneSemesterSetupUtility />
        </Card>
      ) : (
        <AdminCourseMounting
          focus="assign"
          selectedSessionId={selectedSessionId}
          selectedSemesterId={selectedSemesterId}
          onSessionChange={setSelectedSessionId}
          onSemesterChange={handleSemesterSelection}
          onMountingChanged={refreshMounted}
          readOnly={isHistoricalPeriod}
          setupUnlocked={setupUnlocked}
          initialLevel={defaultAssignLevel}
        />
      )}
    </div>
  );
};

export default CourseManager;
