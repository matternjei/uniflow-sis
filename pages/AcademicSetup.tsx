import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, Semester, CreateSemesterPayload } from '../types';
import { Navigate } from 'react-router-dom';
import AdminAssessmentConfig from '../components/AdminAssessmentConfig';
import AdminSystemMaintenance from '../components/AdminSystemMaintenance';
import { fetchDebarmentThreshold, saveDebarmentThreshold } from '../services/dataService';
import { fetchSemesters, createSemester } from '../services/api';
import { PageHeader, Card, Badge, Button, Input } from '../components/ui';

const AcademicSetup: React.FC = () => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'ASSESSMENT' | 'ATTENDANCE' | 'SEMESTERS' | 'MAINTENANCE'>('ASSESSMENT');

  // Attendance debarment threshold
  const [threshold, setThreshold] = useState<number>(21);
  const [thresholdInput, setThresholdInput] = useState<string>('21');
  const [thresholdSaving, setThresholdSaving] = useState(false);
  const [thresholdSaved, setThresholdSaved] = useState(false);

  // Semesters
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [semLoading, setSemLoading] = useState(false);
  const [semSaving, setSemSaving] = useState(false);
  const [semError, setSemError] = useState<string | null>(null);
  const [semForm, setSemForm] = useState<CreateSemesterPayload>({
    academicSession: '',
    label: '',
    semesterType: 'REGULAR',
    sequence: 1,
    semesterNumber: 1,
    parentSemester: null,
  });

  useEffect(() => {
    const loadThreshold = async () => {
      const t = await fetchDebarmentThreshold();
      setThreshold(t);
      setThresholdInput(String(t));
    };
    loadThreshold();
  }, []);

  useEffect(() => {
    if (activeTab !== 'SEMESTERS') return;
    setSemLoading(true);
    fetchSemesters()
      .then(setSemesters)
      .catch(() => setSemError('Failed to load semesters.'))
      .finally(() => setSemLoading(false));
  }, [activeTab]);

  const handleSaveThreshold = async () => {
    const val = parseInt(thresholdInput, 10);
    if (isNaN(val) || val < 1 || val > 365) return;
    setThresholdSaving(true);
    try {
      await saveDebarmentThreshold(val);
      setThreshold(val);
      setThresholdSaved(true);
      setTimeout(() => setThresholdSaved(false), 3000);
    } catch (e) {
      console.error('Failed to save threshold:', e);
    } finally {
      setThresholdSaving(false);
    }
  };

  const handleCreateSemester = async () => {
    if (!semForm.academicSession || !semForm.label) {
      setSemError('Session ID and Label are required.');
      return;
    }
    setSemSaving(true);
    setSemError(null);
    try {
      const created = await createSemester(semForm);
      setSemesters(prev => [...prev, created].sort((a, b) => a.sequence - b.sequence));
      setSemForm({ academicSession: '', label: '', semesterType: 'REGULAR', sequence: 1, semesterNumber: 1, parentSemester: null });
    } catch (e: any) {
      setSemError(e?.message || 'Failed to create semester.');
    } finally {
      setSemSaving(false);
    }
  };

  // Security Check
  if (user?.role !== UserRole.HOD && user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  const isAdmin = user?.role === UserRole.ADMIN;

  const tabCls = (t: string, danger = false) => {
    const active = activeTab === t;
    const base = 'px-6 py-3 text-sm font-bold uppercase tracking-wide rounded-none border-b-2';
    if (active && danger) return `${base} border-red-600 text-red-700 dark:text-red-400 dark:border-red-500`;
    if (active) return `${base} border-brand-600 text-brand-700 dark:text-brand-400 dark:border-brand-500`;
    return `${base} border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400`;
  };

  return (
    <div className="space-y-6 pb-20">
      <PageHeader
        title="Academic Setup"
        subtitle="Configure system parameters and manage academic cycles."
        icon="fa-solid fa-gear"
      />

      {/* Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-700 overflow-x-auto">
        <Button variant="ghost" onClick={() => setActiveTab('ASSESSMENT')} icon="fa-solid fa-clipboard-question" className={tabCls('ASSESSMENT')}>
          Assessments
        </Button>
        <Button variant="ghost" onClick={() => setActiveTab('ATTENDANCE')} icon="fa-solid fa-clipboard-user" className={tabCls('ATTENDANCE')}>
          Attendance
        </Button>
        <Button variant="ghost" onClick={() => setActiveTab('SEMESTERS')} icon="fa-solid fa-calendar-days" className={tabCls('SEMESTERS')}>
          Semesters
        </Button>
        {isAdmin && (
          <Button variant="ghost" onClick={() => setActiveTab('MAINTENANCE')} icon="fa-solid fa-screwdriver-wrench" className={tabCls('MAINTENANCE', true)}>
            Maintenance
          </Button>
        )}
      </div>

      <Card padding="md">
        {activeTab === 'ASSESSMENT' ? <AdminAssessmentConfig /> :
         activeTab === 'ATTENDANCE' ? (
          <div className="max-w-xl">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Absence Debarment Threshold</h2>
            <p className="text-sm text-slate-500 mb-6">
              Students who accumulate this many absences in a course will be automatically marked as <Badge variant="danger" size="sm">DEBARRED</Badge> when the debarment check is run from the Attendance Summary tab.
            </p>

            <div className="flex items-end gap-4">
              <div className="flex-1">
                <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Maximum Absences Before Debarment</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1" max="365"
                    value={thresholdInput}
                    onChange={e => setThresholdInput(e.target.value)}
                    className="w-28 px-4 py-2.5 text-xl font-bold text-center border-2 border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 focus:border-brand-500 focus:outline-none"
                  />
                  <span className="text-slate-500 font-medium">days absent</span>
                </div>
                <p className="text-xs text-slate-400 mt-2">Warning badge shows at {Math.floor((parseInt(thresholdInput, 10) || 21) * 0.75)} absences (75% of threshold)</p>
              </div>
            </div>

            <div className="mt-6 flex items-center gap-4">
              <Button
                variant="primary"
                onClick={handleSaveThreshold}
                disabled={thresholdSaving || parseInt(thresholdInput, 10) === threshold}
                loading={thresholdSaving}
                icon="fa-solid fa-floppy-disk"
              >
                Save Threshold
              </Button>
              {thresholdSaved && (
                <Badge variant="success"><i className="fa-solid fa-check-circle mr-1"></i> Saved successfully</Badge>
              )}
            </div>

            <div className="mt-8 p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg">
              <h3 className="text-sm font-bold text-amber-800 dark:text-amber-300 mb-2"><i className="fa-solid fa-circle-info mr-2"></i>How Debarment Works</h3>
              <ul className="text-xs text-amber-700 dark:text-amber-400 space-y-1.5 list-disc pl-4">
                <li>Debarment is triggered manually from the Attendance &gt; Summary tab by HOD/Admin.</li>
                <li>Students exceeding the threshold get their registration status set to <strong>DEBARRED</strong>.</li>
                <li>Debarred students are locked from having results entered in the Results Entry sheet.</li>
                <li>Changing this threshold does not retroactively undebarr students.</li>
              </ul>
            </div>
          </div>
         ) : activeTab === 'SEMESTERS' ? (
          <div className="space-y-8 max-w-2xl">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Manage Semesters</h2>
              <p className="text-sm text-slate-500 mb-6">
                Create REGULAR and RESIT semesters for each academic session. The sequence number controls transcript ordering (lower = earlier).
              </p>

              {/* Create form */}
              <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-5 border border-slate-200 dark:border-slate-700 space-y-4">
                <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wide">New Semester</h3>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Session ID</label>
                    <Input
                      value={semForm.academicSession}
                      onChange={e => setSemForm(f => ({ ...f, academicSession: e.target.value }))}
                      placeholder="e.g. 1 (session pk)"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Label</label>
                    <Input
                      value={semForm.label}
                      onChange={e => setSemForm(f => ({ ...f, label: e.target.value }))}
                      placeholder="e.g. FIRST SEMESTER"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Type</label>
                    <div className="flex gap-6">
                      {(['REGULAR', 'RESIT'] as const).map(t => (
                        <label key={t} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="semesterType"
                            value={t}
                            checked={semForm.semesterType === t}
                            onChange={() => setSemForm(f => ({ ...f, semesterType: t }))}
                            className="accent-brand-600"
                          />
                          <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{t}</span>
                          {t === 'RESIT' && <Badge variant="warning" size="sm">RESIT</Badge>}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Sequence</label>
                    <Input
                      type="number" min="0"
                      value={String(semForm.sequence)}
                      onChange={e => setSemForm(f => ({ ...f, sequence: parseInt(e.target.value, 10) || 0 }))}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Semester No.</label>
                    <Input
                      type="number" min="1"
                      value={String(semForm.semesterNumber)}
                      onChange={e => setSemForm(f => ({ ...f, semesterNumber: parseInt(e.target.value, 10) || 1 }))}
                    />
                  </div>
                </div>

                {semForm.semesterType === 'RESIT' && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                        Parent Semester <span className="font-normal text-slate-400">(optional — context only)</span>
                      </label>
                      <select
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                        value={semForm.parentSemester ?? ''}
                        onChange={e => setSemForm(f => ({ ...f, parentSemester: e.target.value || null }))}
                      >
                        <option value="">— None —</option>
                        {semesters
                          .filter(s => s.semesterType === 'REGULAR')
                          .map(s => (
                            <option key={s.id} value={s.id}>{s.label} ({s.academicSessionLabel})</option>
                          ))
                        }
                      </select>
                    </div>
                    <div className="p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-lg text-xs text-amber-700 dark:text-amber-400">
                      <i className="fa-solid fa-triangle-exclamation mr-1"></i>
                      RESIT semesters only allow students with a published failing grade (E) to register courses.
                    </div>
                  </div>
                )}

                {semError && <p className="text-sm text-red-600 dark:text-red-400">{semError}</p>}

                <Button variant="primary" onClick={handleCreateSemester} loading={semSaving} icon="fa-solid fa-plus">
                  Create Semester
                </Button>
              </div>
            </div>

            {/* Existing semesters list */}
            <div>
              <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wide mb-3">Existing Semesters</h3>
              {semLoading ? (
                <div className="text-center py-8 text-slate-400"><i className="fa-solid fa-spinner fa-spin mr-2"></i>Loading…</div>
              ) : semesters.length === 0 ? (
                <p className="text-sm text-slate-400 italic">No semesters created yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                  {semesters.map(s => (
                    <div key={s.id} className="flex items-center justify-between px-4 py-3 bg-white dark:bg-slate-900">
                      <div>
                        <p className="text-sm font-bold text-slate-800 dark:text-slate-100">{s.label}</p>
                        <p className="text-xs text-slate-400">{s.academicSessionLabel} · Seq {s.sequence}</p>
                      </div>
                      <Badge variant={s.semesterType === 'RESIT' ? 'warning' : 'neutral'} size="sm">
                        {s.semesterType}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
         ) : (activeTab === 'MAINTENANCE' && isAdmin ? <AdminSystemMaintenance /> : null)}
      </Card>
    </div>
  );
};

export default AcademicSetup;
