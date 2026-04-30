import React, { useEffect, useState } from 'react';
import { Card, Badge, Button } from '../ui';
import { fetchLatestAcademicConfig, saveSessionConfig } from '../../services/dataService';
import { recalcGpa } from '../../services/api/automationService';
import type { AcademicConfig } from '../../types';
import { useToast } from '../Toast';

type Phase = 'A' | 'B' | 'C';
type RowStatus = 'planned' | 'shipped';

interface AutomationRow {
  id: string;
  phase: Phase;
  title: string;
  blurb: string;
  status: RowStatus;
  toggle?: 'autoPublish' | 'recalcGpa';
}

const ROWS: AutomationRow[] = [
  { id: 'A1', phase: 'A', title: 'Promote All Eligible Students',     blurb: 'Audited bulk promotion via /promotion/bulk-promote-all/. Surfaces per-student skip reasons.', status: 'shipped' },
  { id: 'A2', phase: 'A', title: 'Auto-Place Debarment Holds',         blurb: 'POST /automation/apply-debarment/. Preview + commit lives on the Holds Management page.', status: 'shipped' },
  { id: 'A3', phase: 'A', title: 'Generate Trail Registrations',       blurb: 'POST /automation/generate-trails/. Card lives in the Course Mounting page.',     status: 'shipped' },
  { id: 'B1', phase: 'B', title: 'Scheduled Registration Open / Close', blurb: 'Pickers in Academic Setup → Semesters. Schedule the periodic task in Django admin.', status: 'shipped' },
  { id: 'B2', phase: 'B', title: 'Auto-Initiate Clearance for Graduates', blurb: 'POST /automation/bulk-clearance/. Button lives on Clearance Management.',           status: 'shipped' },
  { id: 'B3', phase: 'B', title: 'Clone Previous Semester Setup',      blurb: 'POST /mounting/clone-semester/. Card lives in the Course Mounting page.',          status: 'shipped' },
  { id: 'B4', phase: 'B', title: 'Auto-Publish on Final Approval',     blurb: 'When enabled, principal-approve also publishes immediately (one click instead of two).', status: 'shipped', toggle: 'autoPublish' },
  { id: 'C1', phase: 'C', title: 'Scheduled Fee Reminders',            blurb: 'Celery task wraps `manage.py fee_reminders`. Schedule via Django admin → Periodic Tasks.', status: 'shipped' },
  { id: 'C2', phase: 'C', title: 'Daily Hold Expiry',                  blurb: 'Celery task wraps `manage.py expire_holds`. Schedule via Django admin → Periodic Tasks.', status: 'shipped' },
  { id: 'C3', phase: 'C', title: 'Manual GPA Recalculation',           blurb: 'POST /automation/recalc-gpa/ for a given semester_id (and optional student list).', status: 'shipped', toggle: 'recalcGpa' },
];

const PHASE_LABEL: Record<Phase, string> = {
  A: 'High impact',
  B: 'Medium impact',
  C: 'Operational hygiene',
};

const PHASE_VARIANT: Record<Phase, 'success' | 'warning' | 'info'> = {
  A: 'success',
  B: 'warning',
  C: 'info',
};

const AutomationSettings: React.FC = () => {
  const { showToast } = useToast();
  const [config, setConfig] = useState<AcademicConfig | null>(null);
  const [savingToggle, setSavingToggle] = useState<string | null>(null);
  // PR 8 / C3 — manual GPA recalc form
  const [recalcSemId, setRecalcSemId] = useState('');
  const [recalcBusy, setRecalcBusy] = useState(false);

  useEffect(() => {
    fetchLatestAcademicConfig()
      .then((c) => setConfig(c as AcademicConfig))
      .catch(() => setConfig(null));
  }, []);

  const handleAutoPublishToggle = async (next: boolean) => {
    if (!config?.academicYear || !config.semester) {
      showToast('No active academic config — toggle a semester open first.', 'error');
      return;
    }
    setSavingToggle('autoPublish');
    try {
      await saveSessionConfig(config.academicYear, config.semester, {
        autoPublishOnFinalApproval: next,
      });
      const fresh = await fetchLatestAcademicConfig();
      setConfig(fresh as AcademicConfig);
      showToast(`Auto-publish ${next ? 'enabled' : 'disabled'}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save toggle.', 'error');
    } finally {
      setSavingToggle(null);
    }
  };

  return (
    <Card padding="lg">
      <div className="flex items-center gap-2 mb-2">
        <i className="fa-solid fa-robot text-brand-500" />
        <h3 className="text-lg font-bold text-slate-900 dark:text-white">Automation Settings</h3>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">
        Opt-in automations that reduce repetitive ADMIN/HOD work. Each row links to the page that hosts its
        preview / confirm UI. Toggles below take effect immediately for the active academic config.
      </p>

      <ul className="divide-y divide-slate-200 dark:divide-slate-700">
        {ROWS.map((row) => (
          <li key={row.id} className="py-3 flex items-start gap-3">
            <span className="font-mono text-[10px] font-bold text-slate-400 mt-1 w-8">{row.id}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">{row.title}</span>
                <Badge size="sm" variant={PHASE_VARIANT[row.phase]}>{PHASE_LABEL[row.phase]}</Badge>
                <Badge size="sm" variant={row.status === 'shipped' ? 'success' : 'default'}>
                  {row.status === 'shipped' ? 'Shipped' : 'Planned'}
                </Badge>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{row.blurb}</p>
              {row.toggle === 'autoPublish' && (
                <div className="mt-2 flex items-center gap-3">
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={!!config?.autoPublishOnFinalApproval}
                      onChange={(e) => handleAutoPublishToggle(e.target.checked)}
                      disabled={!config?.academicYear || savingToggle === 'autoPublish'}
                      className="accent-brand-600"
                    />
                    Enable for {config?.academicYear ?? 'active config'} S{config?.semester ?? '?'}
                  </label>
                  {savingToggle === 'autoPublish' && (
                    <span className="text-[10px] text-slate-400">Saving…</span>
                  )}
                </div>
              )}
              {row.toggle === 'recalcGpa' && (
                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  <input
                    type="text"
                    value={recalcSemId}
                    onChange={(e) => setRecalcSemId(e.target.value)}
                    placeholder="semester_id (e.g. 2024_2025_1)"
                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                  />
                  <Button
                    variant="secondary"
                    disabled={!recalcSemId.trim() || recalcBusy}
                    onClick={async () => {
                      setRecalcBusy(true);
                      try {
                        const r = await recalcGpa({ semesterId: recalcSemId.trim() });
                        showToast(`Recalculated GPA for ${r.recalculatedCount} student(s).`, 'success');
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : 'Recalc failed.', 'error');
                      } finally {
                        setRecalcBusy(false);
                      }
                    }}
                  >
                    {recalcBusy ? 'Recalculating…' : 'Recalculate GPA'}
                  </Button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>

      <p className="text-[10px] text-slate-400 italic mt-4">
        Each row ships with its own preview/confirm UI on the relevant page. Rows marked Planned are inert.
      </p>
    </Card>
  );
};

export default AutomationSettings;
