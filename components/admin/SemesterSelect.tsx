import React, { useMemo } from 'react';
import type { Semester } from '../../types';
import { HelpHint } from '../ui';

interface SemesterSelectProps {
  value: string;
  onChange: (id: string) => void;
  semesters: Semester[];
  filter?: {
    academicSession?: string;
    semesterType?: 'REGULAR' | 'RESIT';
  };
  loading?: boolean;
  disabled?: boolean;
  allowNone?: boolean;
  noneLabel?: string;
  label?: string;
  helpHint?: string;
  className?: string;
  id?: string;
}

/**
 * P4 — controlled <select> over `Semester` rows, optionally filtered to a
 * specific `academicSession` and/or `semesterType`. Like SessionSelect this
 * does not fetch or pre-select; consumers own selection state so user
 * overrides persist across the hook's re-fetch.
 *
 * Built ahead of the P5 consumers (BulkMountPanel + AdminCourseMounting) so
 * the import path is already stable when those call-sites swap.
 */
const SemesterSelect: React.FC<SemesterSelectProps> = ({
  value,
  onChange,
  semesters,
  filter,
  loading = false,
  disabled = false,
  allowNone = false,
  noneLabel = '— None —',
  label = 'Semester',
  helpHint = 'Pre-selected to the active semester for the chosen session.',
  className = '',
  id,
}) => {
  const reactId = React.useId();
  const selectId = id ?? `semester-select-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const filtered = useMemo(() => semesters.filter((s) => {
    if (filter?.academicSession && String(s.academicSession) !== String(filter.academicSession)) return false;
    if (filter?.semesterType && s.semesterType !== filter.semesterType) return false;
    return true;
  }), [semesters, filter?.academicSession, filter?.semesterType]);

  const isEmpty = !loading && filtered.length === 0;
  const isDisabled = disabled || loading || (isEmpty && !allowNone);

  return (
    <div className={className}>
      <label className="block text-xs font-bold text-slate-500 uppercase mb-1" htmlFor={selectId}>
        <span className="inline-flex items-center gap-1.5">
          {label}
          <HelpHint content={helpHint} />
        </span>
      </label>
      <select
        id={selectId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={isDisabled}
        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {loading && <option value="">Loading semesters…</option>}
        {allowNone && !loading && <option value="">{noneLabel}</option>}
        {isEmpty && !allowNone && <option value="">No semesters available</option>}
        {!loading && filtered.map((s) => (
          <option key={s.id} value={s.id}>{s.label} ({s.academicSessionLabel})</option>
        ))}
      </select>
    </div>
  );
};

export default SemesterSelect;
