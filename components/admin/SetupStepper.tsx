import React from 'react';
import { Link, useNavigate } from 'react-router-dom';

export const ACADEMIC_SETUP_STEPS = [
  { key: 'semester', label: 'Create Semester',   route: '/academic-setup#semesters', icon: 'fa-solid fa-calendar-plus' },
  { key: 'gates',    label: 'Schedule Gates',    route: '/academic-setup#semesters', icon: 'fa-solid fa-clock' },
  { key: 'mount',    label: 'Mount Courses',     route: '/course-manager#mount', icon: 'fa-solid fa-layer-group' },
  { key: 'assign',   label: 'Assign Tutors',     route: '/course-manager#assign', icon: 'fa-solid fa-user-check' },
  { key: 'open',     label: 'Open Registration', route: '/academic-setup#semesters', icon: 'fa-solid fa-door-open' },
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
  /**
   * Steps already completed. When provided, completed steps that are not the
   * current step render as clickable buttons that navigate to that step's
   * route (gap-1 follow-up). Omit to fall back to the read-only pipeline.
   */
  completedSteps?: SetupStepKey[];
  className?: string;
}

const SetupStepper: React.FC<SetupStepperProps> = ({
  currentStep,
  completedSteps,
  className = '',
}) => {
  const navigate = useNavigate();
  const completedSet = new Set(completedSteps ?? []);
  const currentIndex = ACADEMIC_SETUP_STEPS.findIndex((s) => s.key === currentStep);
  const nextStep =
    currentIndex >= 0 && currentIndex < ACADEMIC_SETUP_STEPS.length - 1
      ? ACADEMIC_SETUP_STEPS[currentIndex + 1]
      : null;

  return (
    <div className={`max-w-full overflow-x-auto pb-1 ${className}`}>
      <div className="flex min-w-[620px] items-start gap-4 sm:min-w-0">
      <ol className="flex-1 min-w-0 flex items-start" aria-label="Academic setup workflow">
        {ACADEMIC_SETUP_STEPS.map((step, i) => {
          const isCompleted = completedSet.has(step.key);
          const isCurrent = step.key === currentStep;
          const isLast = i === ACADEMIC_SETUP_STEPS.length - 1;
          const clickable = isCompleted && !isCurrent;

          const circleBase =
            'flex items-center justify-center rounded-full border-2 w-8 h-8 text-xs transition-colors';
          const circleColour = isCompleted
            ? 'bg-emerald-500 border-emerald-500 text-white'
            : isCurrent
              ? 'bg-brand-600 border-brand-600 text-white'
              : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-400 dark:text-slate-500';

          const labelClass = `mt-2 text-center whitespace-nowrap text-[10px] ${
            isCompleted || isCurrent
              ? 'text-slate-900 dark:text-white font-medium'
              : 'text-slate-400 dark:text-slate-500'
          }`;

          const stepContents = (
            <>
              <span className={`${circleBase} ${circleColour}`} aria-hidden="true">
                {isCompleted ? (
                  <i className="fa-solid fa-check" />
                ) : (
                  <i className={step.icon} />
                )}
              </span>
              <span className={labelClass}>{step.label}</span>
            </>
          );

          return (
            <React.Fragment key={step.key}>
              <li className="flex flex-col items-center">
                {clickable ? (
                  <button
                    type="button"
                    onClick={() => navigate(step.route)}
                    aria-label={`Jump back to ${step.label}`}
                    className="flex flex-col items-center cursor-pointer rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 transition-transform hover:-translate-y-0.5"
                  >
                    {stepContents}
                  </button>
                ) : (
                  <span
                    className="flex flex-col items-center"
                    aria-current={isCurrent ? 'step' : undefined}
                  >
                    {stepContents}
                  </span>
                )}
              </li>

              {!isLast && (
                <div
                  className={`flex-1 h-0.5 mx-2 mt-4 ${
                    completedSet.has(step.key)
                      ? 'bg-emerald-500'
                      : 'bg-slate-200 dark:bg-slate-700'
                  }`}
                  aria-hidden="true"
                />
              )}
            </React.Fragment>
          );
        })}
      </ol>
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
    </div>
  );
};

export default SetupStepper;
