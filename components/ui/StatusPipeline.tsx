import React from 'react';

interface PipelineStep {
  key: string;
  label: string;
  icon?: string;
}

interface StatusPipelineProps {
  steps: PipelineStep[];
  currentStep: string;
  className?: string;
  size?: 'sm' | 'md';
  onStepClick?: (stepKey: string) => void;
  isStepClickable?: (stepKey: string) => boolean;
}

const StatusPipeline: React.FC<StatusPipelineProps> = ({
  steps,
  currentStep,
  className = '',
  size = 'md',
  onStepClick,
  isStepClickable,
}) => {
  const currentIndex = steps.findIndex((s) => s.key === currentStep);

  return (
    <div className={`flex items-center w-full ${className}`}>
      {steps.map((step, i) => {
        const isCompleted = i < currentIndex;
        const isCurrent = i === currentIndex;
        const isLast = i === steps.length - 1;
        const canClick = Boolean(onStepClick && (isStepClickable ? isStepClickable(step.key) : true));
        const StepShell = canClick ? 'button' : 'div';

        return (
          <React.Fragment key={step.key}>
            <StepShell
              type={canClick ? 'button' : undefined}
              onClick={canClick ? () => onStepClick?.(step.key) : undefined}
              aria-current={isCurrent ? 'step' : undefined}
              className={`
                flex flex-col items-center relative rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-600/30
                ${canClick ? 'cursor-pointer group' : ''}
              `.trim()}
            >
              {/* Circle */}
              <div
                className={`
                  flex items-center justify-center rounded-full border-2 transition-all
                  ${size === 'sm' ? 'w-8 h-8' : 'w-10 h-10'}
                  ${isCompleted
                    ? 'bg-emerald-500 border-emerald-500 text-white'
                    : isCurrent
                      ? 'bg-brand-700 border-brand-700 text-white'
                      : 'bg-white dark:bg-slate-800 border-[#bec9c5] dark:border-slate-600 text-slate-400 dark:text-slate-500'}
                  ${canClick && !isCurrent ? 'group-hover:border-brand-500 group-hover:text-brand-700 dark:group-hover:text-brand-300' : ''}
                `.trim()}
              >
                {isCompleted ? (
                  <i className={`fa-solid fa-check ${size === 'sm' ? 'text-xs' : 'text-sm'}`} />
                ) : step.icon ? (
                  <i className={`${step.icon} ${size === 'sm' ? 'text-xs' : 'text-sm'}`} />
                ) : (
                  <span className={`font-semibold ${size === 'sm' ? 'text-xs' : 'text-sm'}`}>
                    {i + 1}
                  </span>
                )}
              </div>
              {/* Label */}
              <span
                className={`
                  mt-2 text-center whitespace-nowrap
                  ${size === 'sm' ? 'text-[10px]' : 'text-xs'}
                  ${isCompleted || isCurrent
                    ? 'text-slate-900 dark:text-white font-medium'
                    : 'text-slate-400 dark:text-slate-500'}
                  ${canClick && !isCurrent ? 'group-hover:text-brand-700 dark:group-hover:text-brand-300' : ''}
                `.trim()}
              >
                {step.label}
              </span>
            </StepShell>

            {/* Connector line */}
            {!isLast && (
              <div
                className={`
                  flex-1 h-0.5 mx-2 mt-[-1.25rem] self-start
                  ${size === 'sm' ? 'mt-[-1rem]' : 'mt-[-1.25rem]'}
                  ${i < currentIndex
                    ? 'bg-emerald-500'
                    : 'bg-[#bec9c5] dark:bg-slate-700'}
                `.trim()}
              />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};

export default StatusPipeline;
