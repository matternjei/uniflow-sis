import React, { useEffect, useState } from 'react';
import type { AcademicConfig } from '../types';
import { fetchLatestAcademicConfig, formatActiveSession } from '../services/dataService';

interface ActiveSessionBannerProps {
  className?: string;
}

/**
 * Single-line read-only banner showing the currently active academic session.
 * Used at the top of every role's dashboard so students, tutors, HODs and
 * admins all see the same source of truth — `AcademicConfig` (latest open row).
 *
 * P3 of the Academic Setup redesign. Mirrors the compact pill in the Sidebar
 * so the two surfaces never disagree about what is "current".
 */
const ActiveSessionBanner: React.FC<ActiveSessionBannerProps> = ({ className = '' }) => {
  const [config, setConfig] = useState<AcademicConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchLatestAcademicConfig()
      .then((cfg) => { if (!cancelled) setConfig(cfg ?? null); })
      .catch(() => { if (!cancelled) setConfig(null); });
    return () => { cancelled = true; };
  }, []);

  const { year, semester, isOpen } = formatActiveSession(config);
  const hasConfig = !!config?.academicYear;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center gap-3 px-4 py-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm ${className}`}
    >
      <i
        className={`fa-solid fa-calendar-day text-base ${hasConfig ? 'text-brand-500' : 'text-slate-400'}`}
        aria-hidden="true"
      />
      <div className="flex items-center gap-x-2 gap-y-1 flex-wrap text-sm min-w-0">
        <span className="text-slate-500 dark:text-slate-400 font-medium">Active Session:</span>
        <span className="font-bold text-slate-900 dark:text-white">{year}</span>
        <span className="text-slate-400" aria-hidden="true">·</span>
        <span className="font-medium text-slate-700 dark:text-slate-200">{semester}</span>
        <span
          className={`inline-flex items-center gap-1.5 ml-1 px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${
            isOpen
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
              : 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${isOpen ? 'bg-emerald-500' : 'bg-amber-500'}`}
            aria-hidden="true"
          />
          {hasConfig
            ? (isOpen ? 'Open for registration' : 'Registration closed')
            : 'No active session'}
        </span>
      </div>
    </div>
  );
};

export default ActiveSessionBanner;
