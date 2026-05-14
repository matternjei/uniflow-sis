import React, { useEffect, useState } from 'react';
import AdminCourseMounting from '../components/AdminCourseMounting';
import BulkMountPanel from '../components/admin/BulkMountPanel';
import SetupStepper, {
  deriveCompletedSteps,
  type SetupStepKey,
  type SetupStepperState,
} from '../components/admin/SetupStepper';
import { Card, PageHeader, Tabs, HelpHint } from '../components/ui';
import { useActiveSession } from '../hooks/useActiveSession';

type CourseManagerTab = 'mount' | 'assign' | 'bulk';

const TABS = [
  { key: 'mount',  label: 'Mount Courses',  icon: 'fa-solid fa-layer-group' },
  { key: 'assign', label: 'Assign Tutors',  icon: 'fa-solid fa-user-check' },
  { key: 'bulk',   label: 'Bulk Tools',     icon: 'fa-solid fa-toolbox' },
] as const;

const TAB_TO_STEP: Record<CourseManagerTab, SetupStepKey> = {
  mount:  'mount',
  assign: 'assign',
  bulk:   'mount',
};

function tabFromHash(): CourseManagerTab {
  if (typeof window === 'undefined') return 'mount';
  const hash = window.location.hash.replace('#', '').toLowerCase();
  if (hash === 'assign' || hash === 'bulk') return hash;
  return 'mount';
}

const CourseManager: React.FC = () => {
  const [activeTab, setActiveTab] = useState<CourseManagerTab>(() => tabFromHash());
  const currentStep = TAB_TO_STEP[activeTab];

  useEffect(() => {
    const onHashChange = () => setActiveTab(tabFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleTabChange = (key: string) => {
    const next = key as CourseManagerTab;
    setActiveTab(next);
    window.history.replaceState(null, '', `#${next}`);
  };

  // Compute completedSteps so the stepper renders Semester / Gates as
  // clickable back-links when they're already done. Mount/Assign/Open
  // completion requires CourseOffering data we don't fetch here; leaving
  // them false is correct because the operator is currently *on* those
  // steps.
  const { activeConfig } = useActiveSession();
  const stepperState: SetupStepperState = {
    hasActiveConfig: !!activeConfig?.academicYear,
    gatesConfigured:
      !!activeConfig?.autoGateEnabled
      || (!!activeConfig?.registrationOpenAt && !!activeConfig?.registrationCloseAt),
    hasMountedCourses: false,
    allTutorsAssigned: false,
    registrationFullyOpen: false,
  };
  const completedSteps = deriveCompletedSteps(stepperState);

  return (
    <div className="space-y-5 pb-36 lg:pb-0">
      <PageHeader
        title="Course Manager"
        icon="fa-solid fa-chalkboard-user"
        subtitle="Mount courses, assign tutors, and manage semester offerings."
      />

      {/* P5 — workflow stepper synchronised with the active tab. P6 follow-up:
          completedSteps drives click-to-jump on Semester / Gates. */}
      <SetupStepper currentStep={currentStep} completedSteps={completedSteps} />

      <Tabs
        tabs={[...TABS]}
        activeKey={activeTab}
        onChange={handleTabChange}
        variant="pills"
        className="rounded-[24px] border border-[#bec9c5]/70 bg-white/90 p-1.5 shadow-soft dark:border-slate-700 dark:bg-slate-800"
      />

      {activeTab === 'bulk' ? (
        <Card variant="panel" padding="md" className="space-y-4">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Bulk Tools</h2>
            <HelpHint content="Power-user tools for cloning offerings, copying semester setups end-to-end, and generating resit registrations from PUBLISHED failed results." />
          </div>
          <BulkMountPanel />
        </Card>
      ) : (
        // Both Mount Courses and Assign Tutors render AdminCourseMounting. The
        // tabs are entry-point hints: operators looking to add new mounts use
        // the Setup Courses button; the Assign tab passes focus='assign' so
        // the active-courses table is pre-filtered to rows missing a tutor.
        <AdminCourseMounting focus={activeTab === 'assign' ? 'assign' : 'mount'} />
      )}
    </div>
  );
};

export default CourseManager;
