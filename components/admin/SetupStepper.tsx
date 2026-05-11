import React from 'react';
import { Link } from 'react-router-dom';
import StatusPipeline from '../ui/StatusPipeline';

export const ACADEMIC_SETUP_STEPS = [
  { key: 'semester', label: 'Create Semester',   route: '/academic-setup', icon: 'fa-solid fa-calendar-plus' },
  { key: 'gates',    label: 'Schedule Gates',    route: '/academic-setup', icon: 'fa-solid fa-clock' },
  { key: 'mount',    label: 'Mount Courses',     route: '/course-manager', icon: 'fa-solid fa-layer-group' },
  { key: 'assign',   label: 'Assign Tutors',     route: '/course-manager', icon: 'fa-solid fa-user-check' },
  { key: 'open',     label: 'Open Registration', route: '/academic-setup', icon: 'fa-solid fa-door-open' },
] as const;

export type SetupStepKey = typeof ACADEMIC_SETUP_STEPS[number]['key'];

export interface SetupStepperState {
  hasActiveConfig: boolean;
  gatesConfigured: boolean;
  hasMountedCourses: boolean;
  allTutorsAssigned: boolean;
  registrationFullyOpen: boolean;
}

export function deriveCurrentStep(state: SetupStepperState): SetupStepKey {
  if (!state.hasActiveConfig) return 'semester';
  if (!state.gatesConfigured) return 'gates';
  if (!state.hasMountedCourses) return 'mount';
  if (!state.allTutorsAssigned) return 'assign';
  return 'open';
}

export function deriveCompletedSteps(state: SetupStepperState): SetupStepKey[] {
  const completed: SetupStepKey[] = [];
  if (state.hasActiveConfig) completed.push('semester');
  if (state.gatesConfigured) completed.push('gates');
  if (state.hasMountedCourses) completed.push('mount');
  if (state.allTutorsAssigned) completed.push('assign');
  if (state.registrationFullyOpen) completed.push('open');
  return completed;
}

interface SetupStepperProps {
  currentStep: SetupStepKey;
  className?: string;
}

const SetupStepper: React.FC<SetupStepperProps> = ({ currentStep, className = '' }) => {
  const currentIndex = ACADEMIC_SETUP_STEPS.findIndex(s => s.key === currentStep);
  const nextStep =
    currentIndex >= 0 && currentIndex < ACADEMIC_SETUP_STEPS.length - 1
      ? ACADEMIC_SETUP_STEPS[currentIndex + 1]
      : null;

  return (
    <div className={`flex items-start gap-4 ${className}`}>
      <div className="flex-1 min-w-0">
        <StatusPipeline
          steps={ACADEMIC_SETUP_STEPS.map(s => ({ key: s.key, label: s.label, icon: s.icon }))}
          currentStep={currentStep}
          size="sm"
        />
      </div>
      {nextStep && (
        <Link
          to={nextStep.route}
          className="flex-shrink-0 inline-flex items-center text-sm font-medium text-brand-600 hover:text-brand-700 dark:text-brand-300 whitespace-nowrap pt-1"
        >
          Next: {nextStep.label}
          <i className="fa-solid fa-arrow-right ml-1.5" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
};

export default SetupStepper;
