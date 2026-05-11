import React, { useState } from 'react';
import AdminCourseMounting from '../components/AdminCourseMounting';
import BulkMountPanel from '../components/admin/BulkMountPanel';
import SetupStepper, { type SetupStepKey } from '../components/admin/SetupStepper';
import { PageHeader, Tabs, HelpHint } from '../components/ui';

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

const CourseManager: React.FC = () => {
  const [activeTab, setActiveTab] = useState<CourseManagerTab>('mount');
  const currentStep = TAB_TO_STEP[activeTab];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Course Manager"
        icon="fa-solid fa-chalkboard-user"
        subtitle="Mount courses, assign tutors, and manage semester offerings."
      />

      {/* P5 — workflow stepper synchronised with the active tab. */}
      <SetupStepper currentStep={currentStep} />

      <Tabs
        tabs={[...TABS]}
        activeKey={activeTab}
        onChange={(k) => setActiveTab(k as CourseManagerTab)}
      />

      {activeTab === 'bulk' ? (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Bulk Tools</h2>
            <HelpHint content="Power-user tools for cloning offerings, copying semester setups end-to-end, and generating resit registrations from PUBLISHED failed results." />
          </div>
          <BulkMountPanel />
        </div>
      ) : (
        // Both Mount Courses and Assign Tutors render AdminCourseMounting. The
        // tabs are entry-point hints: operators looking to add new mounts use
        // the Setup Courses button, operators reassigning tutors use the
        // per-row tutor selector in the existing-mounts table.
        <AdminCourseMounting />
      )}
    </div>
  );
};

export default CourseManager;
