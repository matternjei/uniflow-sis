import React from 'react';

export interface TimelineEvent {
  id: string;
  date: string;
  title: string;
  description?: string;
  icon?: string;
  variant?: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
}

interface TimelineProps {
  events: TimelineEvent[];
  className?: string;
}

const variantStyles: Record<NonNullable<TimelineEvent['variant']>, { dot: string; icon: string }> = {
  success: { dot: 'bg-emerald-500 ring-emerald-100 dark:ring-emerald-900/40', icon: 'text-emerald-600 dark:text-emerald-400' },
  warning: { dot: 'bg-amber-500 ring-amber-100 dark:ring-amber-900/40', icon: 'text-amber-600 dark:text-amber-400' },
  danger:  { dot: 'bg-red-500 ring-red-100 dark:ring-red-900/40',       icon: 'text-red-600 dark:text-red-400' },
  info:    { dot: 'bg-blue-500 ring-blue-100 dark:ring-blue-900/40',    icon: 'text-blue-600 dark:text-blue-400' },
  neutral: { dot: 'bg-slate-400 ring-slate-100 dark:ring-slate-700',    icon: 'text-slate-500 dark:text-slate-400' },
};

const Timeline: React.FC<TimelineProps> = ({ events, className = '' }) => {
  if (events.length === 0) {
    return (
      <div className={`flex flex-col items-center justify-center py-10 text-slate-400 dark:text-slate-500 ${className}`}>
        <i className="fa-solid fa-timeline text-3xl mb-3 opacity-40"></i>
        <p className="text-sm">No timeline events yet.</p>
      </div>
    );
  }

  return (
    <ol className={`relative ${className}`}>
      {events.map((event, idx) => {
        const styles = variantStyles[event.variant ?? 'neutral'];
        const isLast = idx === events.length - 1;

        return (
          <li key={event.id} className="relative pl-8 pb-6">
            {/* Vertical connector line */}
            {!isLast && (
              <span
                className="absolute left-[11px] top-5 bottom-0 w-px bg-slate-200 dark:bg-slate-700"
                aria-hidden="true"
              />
            )}

            {/* Dot marker */}
            <span
              className={`absolute left-0 top-1 flex h-6 w-6 items-center justify-center rounded-full ring-4 ${styles.dot}`}
              aria-hidden="true"
            />

            {/* Content */}
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-0.5">
                {event.date}
              </p>
              <div className="flex items-center gap-2">
                {event.icon && (
                  <i className={`${event.icon} text-sm ${styles.icon} flex-shrink-0`} />
                )}
                <p className="text-sm font-bold text-slate-800 dark:text-white leading-snug">
                  {event.title}
                </p>
              </div>
              {event.description && (
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {event.description}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
};

export default Timeline;
