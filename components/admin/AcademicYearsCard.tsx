/**
 * P2a — Academic Years management card.
 *
 * Sits above the "Manage Semesters" card on the Semesters tab. Academic
 * years are a prerequisite setup item (not one of the five workflow steps),
 * so this card is deliberately kept out of SetupStepper.
 *
 * Admin: full form (Start Year + Advanced label override + Create button).
 * HOD : list-only — no form.
 *
 * Backend writes happen via the AcademicSessionViewSet's create action
 * (admin-only at the API layer; this UI just hides the form for HODs).
 */
import React, { useMemo, useState } from 'react';
import type { AcademicSession } from '../../types';
import { Card, Badge, Button, Input, HelpHint, EmptyState } from '../ui';
import { createAcademicSession } from '../../services/api';

interface AcademicYearsCardProps {
  sessions: AcademicSession[];
  loading: boolean;
  isAdmin: boolean;
  onCreated?: (newSession: AcademicSession) => void;
}

const FIELD_LABELS: Record<string, string> = {
  start_year: 'Start year',
  label: 'Label',
};

/** Parse DRF validation errors that come through as `Error.message =
 * JSON.stringify({ field: ["msg", ...] })` into "Field: msg". */
function formatApiError(err: unknown): string {
  if (!(err instanceof Error)) return 'Failed to create academic year.';
  try {
    const parsed = JSON.parse(err.message);
    if (parsed && typeof parsed === 'object') {
      for (const [field, msgs] of Object.entries(parsed)) {
        if (Array.isArray(msgs) && msgs.length > 0) {
          const friendly = FIELD_LABELS[field] ?? field;
          return `${friendly}: ${String(msgs[0])}`;
        }
      }
    }
  } catch {
    /* not JSON — fall through */
  }
  return err.message;
}

function deriveYearLabel(startYear: number): string {
  return `${startYear}/${startYear + 1}`;
}

const AcademicYearsCard: React.FC<AcademicYearsCardProps> = ({
  sessions,
  loading,
  isAdmin,
  onCreated,
}) => {
  const [startYearInput, setStartYearInput] = useState<string>('');
  const [labelOverride, setLabelOverride] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const startYearNum = useMemo(() => {
    const n = parseInt(startYearInput, 10);
    return Number.isFinite(n) && n >= 2000 && n <= 2100 ? n : null;
  }, [startYearInput]);

  const derivedLabel = startYearNum !== null ? deriveYearLabel(startYearNum) : '';
  const finalLabel = labelOverride !== null && labelOverride.trim() !== ''
    ? labelOverride.trim()
    : derivedLabel;

  const canSubmit = startYearNum !== null && finalLabel.length > 0 && !saving;

  const handleCreate = async () => {
    if (!canSubmit || startYearNum === null) return;
    setSaving(true);
    setError(null);
    try {
      const created = await createAcademicSession({
        startYear: startYearNum,
        label: finalLabel,
      });
      // Clear the form so the operator sees the new row land in the list.
      setStartYearInput('');
      setLabelOverride(null);
      setAdvancedOpen(false);
      onCreated?.(created);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const sortedSessions = useMemo(
    () => [...sessions].sort((a, b) => b.startYear - a.startYear),
    [sessions],
  );

  return (
    <Card padding="md">
      <header className="mb-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
          Academic Years
          <HelpHint content="An academic year (a.k.a. AcademicSession) is the calendar period (e.g. 2025/2026) that contains its semesters. Create the year first; then add Sem 1 / Sem 2 (plus their resits) via the Manage Semesters card below." />
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          Prerequisite setup. Create the academic year before adding its semesters.
        </p>
      </header>

      {isAdmin ? (
        <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-5 border border-slate-200 dark:border-slate-700 space-y-4">
          <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wide">
            New Academic Year
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <Input
              label="Start Year"
              type="number"
              min="2000"
              max="2100"
              value={startYearInput}
              onChange={(e) => {
                setStartYearInput(e.target.value);
                // Drop any stale label override the moment the year changes —
                // the operator almost always wants the auto-derived label.
                setLabelOverride(null);
              }}
              placeholder="e.g. 2025"
              helperText={
                derivedLabel
                  ? `Label will be "${derivedLabel}". Open Advanced to override.`
                  : 'Four-digit year between 2000 and 2100.'
              }
            />
          </div>

          <details
            open={advancedOpen}
            onToggle={(e) => setAdvancedOpen((e.target as HTMLDetailsElement).open)}
            className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
          >
            <summary className="cursor-pointer px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 select-none">
              <span className="inline-flex items-center gap-2">
                <i
                  className="fa-solid fa-chevron-right text-xs transition-transform"
                  style={{ transform: advancedOpen ? 'rotate(90deg)' : 'none' }}
                  aria-hidden="true"
                />
                Advanced (label override)
                <HelpHint content="Override the auto-derived label if your institution uses a different convention. Otherwise leave alone — the auto-derived label matches how every existing year is recorded." />
              </span>
            </summary>
            <div className="px-4 py-3">
              <Input
                label="Label"
                value={labelOverride ?? derivedLabel}
                onChange={(e) => setLabelOverride(e.target.value)}
                placeholder='e.g. "2025/2026"'
                helperText='Must be unique. Examples: "2025/2026", "2025 (PILOT)".'
                disabled={startYearNum === null}
              />
            </div>
          </details>

          {error && (
            <p className="text-sm text-red-600 dark:text-red-400" role="alert">
              <i className="fa-solid fa-triangle-exclamation mr-1" aria-hidden="true" />
              {error}
            </p>
          )}

          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              onClick={handleCreate}
              loading={saving}
              disabled={!canSubmit}
              icon="fa-solid fa-plus"
            >
              Create Academic Year
            </Button>
            <HelpHint content="Adds a new AcademicSession row. Start year and label must both be unique. After creation the year is auto-selected in the Manage Semesters card below." />
          </div>
        </div>
      ) : (
        <p className="text-sm text-slate-500 italic">
          Only admins can create academic years. Contact an administrator if a year is missing.
        </p>
      )}

      {/* Existing years list */}
      <div className="mt-6">
        <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-3">
          Existing Academic Years
        </h3>
        {loading && sessions.length === 0 ? (
          <p className="text-sm text-slate-400">
            <i className="fa-solid fa-spinner fa-spin mr-2" aria-hidden="true" />
            Loading academic years…
          </p>
        ) : sortedSessions.length === 0 ? (
          <EmptyState
            icon="fa-solid fa-calendar-xmark"
            title="No academic years yet"
            description={
              isAdmin
                ? 'Create your first year using the form above. Semesters cannot be added until at least one year exists.'
                : 'An admin needs to create at least one academic year before semesters can be added.'
            }
          />
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
            {sortedSessions.map((s) => (
              <li
                key={s.id}
                className="flex items-center justify-between px-4 py-2.5 bg-white dark:bg-slate-900"
              >
                <div>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {s.label}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Start year {s.startYear}
                  </p>
                </div>
                <Badge variant="neutral" size="sm">id {s.id}</Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
};

export default AcademicYearsCard;
