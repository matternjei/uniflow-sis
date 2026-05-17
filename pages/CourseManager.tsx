import React, { useCallback, useEffect, useMemo, useState } from 'react';
import AdminCourseMounting from '../components/AdminCourseMounting';
import BulkMountPanel, { CloneSemesterSetupUtility } from '../components/admin/BulkMountPanel';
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
}

function tabFromHash(isAdmin: boolean): CourseManagerTab {
  if (typeof window === 'undefined') return isAdmin ? 'period' : 'mount';
  const hash = window.location.hash.replace('#', '').toLowerCase();
  if (hash === 'mount' || hash === 'assign' || hash === 'resit') return hash;
  if (isAdmin && (hash === 'period' || hash === 'tools')) return hash;
  return isAdmin ? 'period' : 'mount';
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

const CourseManager: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === UserRole.ADMIN;
  const isHod = user?.role === UserRole.HOD;
  const [activeTab, setActiveTab] = useState<CourseManagerTab>(() => tabFromHash(isAdmin));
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
  const [mountedRows, setMountedRows] = useState<MountedWorkflowRow[]>([]);
  const [mountedLoading, setMountedLoading] = useState(false);

  useEffect(() => {
    const onHashChange = () => setActiveTab(tabFromHash(isAdmin));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [isAdmin]);

  useEffect(() => {
    if (selectedSessionId || !activeSession) return;
    setSelectedSessionId(activeSession.id);
  }, [activeSession, selectedSessionId]);

  useEffect(() => {
    if (selectedSemesterId || !activeSemester) return;
    setSelectedSemesterId(activeSemester.id);
  }, [activeSemester, selectedSemesterId]);

  useEffect(() => {
    if (selectedSemesterId) return;
    const firstForSession = semesters.find(s => String(s.academicSession) === String(selectedSessionId));
    if (firstForSession) setSelectedSemesterId(firstForSession.id);
  }, [selectedSessionId, selectedSemesterId, semesters]);

  const selectedSemester = useMemo(
    () => semesters.find(s => String(s.id) === String(selectedSemesterId)) ?? null,
    [semesters, selectedSemesterId],
  );

  const refreshMounted = useCallback(async () => {
    if (!selectedSemesterId) {
      setMountedRows([]);
      return;
    }
    setMountedLoading(true);
    try {
      const rows = await fetchMountedInstances({ semesterId: selectedSemesterId });
      setMountedRows(rows as MountedWorkflowRow[]);
    } finally {
      setMountedLoading(false);
    }
  }, [selectedSemesterId]);

  useEffect(() => {
    refreshMounted();
  }, [refreshMounted]);

  const handleTabChange = (key: string) => {
    const next = key as CourseManagerTab;
    if (!isAdmin && (next === 'period' || next === 'tools')) return;
    setActiveTab(next);
    window.history.replaceState(null, '', `#${next}`);
  };

  const gatesConfigured =
    !!activeConfig?.autoGateEnabled
    || (!!activeConfig?.registrationOpenAt && !!activeConfig?.registrationCloseAt);
  const setupUnlocked = !!selectedSessionId && !!selectedSemesterId && gatesConfigured;
  const hasMountedCourses = mountedRows.length > 0;
  const allTutorsAssigned = hasMountedCourses && mountedRows.every(row => !!row.tutorId);
  const registrationFullyOpen = hasMountedCourses && mountedRows.every(row => !!row.isRegistrationOpen);
  const finalGateOpen = !!activeConfig?.isOpen && !!activeConfig?.feeGateOpen;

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
  const canOpenStudentGate =
    progressRows.length > 0
    && progressRows.every(row => row.total > 0 && row.assigned === row.total && row.open === row.total);
  const selectedPeriodIsActive = !!selectedSemester && String(selectedSemester.id) === String(activeSemester?.id ?? '');
  const isHistoricalPeriod = !!selectedSemester && !selectedPeriodIsActive;

  const tabs = [
    ...(isAdmin ? [{ key: 'period', label: 'Academic Period', icon: 'fa-solid fa-calendar-days' }] : []),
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
              <HelpHint content="Derived from mounted courses for the selected semester. Final student registration stays locked until every department row is fully assigned and open." />
            </h2>
            <Badge variant={canOpenStudentGate ? 'success' : 'warning'}>
              {canOpenStudentGate ? 'Ready for final gate' : 'Final gate locked'}
            </Badge>
          </div>
          {mountedLoading ? (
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

      {activeTab === 'period' && isAdmin ? (
        <AcademicPeriodWorkflowPanel
          sessions={sessions}
          semesters={semesters}
          loading={sessionLoading}
          isAdmin={isAdmin}
          selectedSessionId={selectedSessionId}
          selectedSemesterId={selectedSemesterId}
          onSessionChange={(id) => {
            setSelectedSessionId(id);
            setSelectedSemesterId(semesters.find(s => String(s.academicSession) === String(id))?.id ?? '');
          }}
          onSemesterChange={setSelectedSemesterId}
          onRefresh={async () => {
            await refetchActiveSession();
            await refreshMounted();
          }}
          canOpenStudentGate={canOpenStudentGate}
          studentGateLockReason="All department rows must have mounted courses, assigned tutors and open course registration before opening the student registration gate."
        />
      ) : activeTab === 'resit' ? (
        <Card variant="panel" padding="md" className="space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Resit Workflow</h2>
            <p className="text-sm text-slate-500">Clone regular offerings into resit semesters and generate trail registrations.</p>
          </div>
          <BulkMountPanel />
        </Card>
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
          focus={activeTab === 'assign' ? 'assign' : 'mount'}
          selectedSessionId={selectedSessionId}
          selectedSemesterId={selectedSemesterId}
          onSessionChange={setSelectedSessionId}
          onSemesterChange={setSelectedSemesterId}
          readOnly={isHistoricalPeriod}
          setupUnlocked={setupUnlocked}
        />
      )}
    </div>
  );
};

export default CourseManager;
