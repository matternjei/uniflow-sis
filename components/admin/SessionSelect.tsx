import React from 'react';
import type { AcademicSession } from '../../types';
import { HelpHint } from '../ui';

interface SessionSelectProps {
  value: string;
  onChange: (id: string) => void;
  sessions: AcademicSession[];
  loading?: boolean;
  disabled?: boolean;
  label?: string;
  helpHint?: string;
  className?: string;
  id?: string;
}

/**
 * P4 — controlled <select> over `AcademicSession.label` rows.
 *
 * The component is intentionally dumb: it does not fetch, and it does not
 * pre-select. Consumers (typically via `useActiveSession`) own the selected
 * id state so a user override survives the hook's re-fetch.
 */
const SessionSelect: React.FC<SessionSelectProps> = ({
  value,
  onChange,
  sessions,
  loading = false,
  disabled = false,
  label = 'Academic Session',
  helpHint = 'Pre-selected to the currently active session. Switch to a different session to operate on historical or future data.',
  className = '',
  id,
}) => {
  const reactId = React.useId();
  const selectId = id ?? `session-select-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const isEmpty = !loading && sessions.length === 0;
  const isDisabled = disabled || loading || isEmpty;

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
        {loading && <option value="">Loading sessions…</option>}
        {isEmpty && <option value="">No sessions available</option>}
        {!loading && sessions.map((s) => (
          <option key={s.id} value={s.id}>{s.label}</option>
        ))}
      </select>
    </div>
  );
};

export default SessionSelect;
