import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';
import { Link, Navigate } from 'react-router-dom';
import AdminAssessmentConfig from '../components/AdminAssessmentConfig';
import AdminSystemMaintenance from '../components/AdminSystemMaintenance';
import { fetchDebarmentThreshold, saveDebarmentThreshold } from '../services/dataService';
import { PageHeader, Card, Badge, Button, HelpHint } from '../components/ui';
import AcademicYearsCard from '../components/admin/AcademicYearsCard';
import { useActiveSession } from '../hooks/useActiveSession';
import type { AcademicSession } from '../types';

type AcademicSetupTab = 'ASSESSMENT' | 'ATTENDANCE' | 'ACADEMIC_YEARS' | 'MAINTENANCE';

function tabFromHash(): AcademicSetupTab {
  if (typeof window === 'undefined') return 'ASSESSMENT';
  switch (window.location.hash.replace('#', '').toLowerCase()) {
    case 'attendance':
      return 'ATTENDANCE';
    case 'academic-years':
    case 'years':
    case 'semesters':
      return 'ACADEMIC_YEARS';
    case 'maintenance':
      return 'MAINTENANCE';
    default:
      return 'ASSESSMENT';
  }
}

const TAB_HASH: Record<AcademicSetupTab, string> = {
  ASSESSMENT: '#assessment',
  ATTENDANCE: '#attendance',
  ACADEMIC_YEARS: '#academic-years',
  MAINTENANCE: '#maintenance',
};

const AcademicSetup: React.FC = () => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<AcademicSetupTab>(() => tabFromHash());

  // Attendance debarment threshold
  const [threshold, setThreshold] = useState<number>(21);
  const [thresholdInput, setThresholdInput] = useState<string>('21');
  const [thresholdSaving, setThresholdSaving] = useState(false);
  const [thresholdSaved, setThresholdSaved] = useState(false);

  const {
    sessions: hookSessions,
    loading: hookLoading,
    refetch: refetchActiveSession,
  } = useActiveSession();

  useEffect(() => {
    const loadThreshold = async () => {
      const t = await fetchDebarmentThreshold();
      setThreshold(t);
      setThresholdInput(String(t));
    };
    loadThreshold();
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const tab = tabFromHash();
      setActiveTab(tab);
      if (window.location.hash.toLowerCase() === '#semesters') {
        window.history.replaceState(null, '', TAB_HASH[tab]);
      }
    };
    onHashChange();
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleTabChange = (tab: AcademicSetupTab) => {
    setActiveTab(tab);
    window.history.replaceState(null, '', TAB_HASH[tab]);
  };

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

  const handleAcademicYearCreated = async (_newSession: AcademicSession) => {
    await refetchActiveSession();
  };

  // Security Check
  if (user?.role !== UserRole.HOD && user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  const isAdmin = user?.role === UserRole.ADMIN;
  const tabVariant = (t: AcademicSetupTab, danger = false) => {
    if (activeTab !== t) return 'ghost';
    return danger ? 'danger' : 'primary';
  };

  const tabCls = (t: AcademicSetupTab, danger = false) => {
    const active = activeTab === t;
    const base = 'px-4 py-2.5 text-sm font-bold rounded-2xl border';
    if (active && danger) return `${base} border-red-700`;
    if (active) return `${base} border-brand-700`;
    return `${base} border-transparent text-slate-500 hover:text-brand-800 hover:bg-brand-50 dark:text-slate-400 dark:hover:bg-slate-800`;
  };

  return (
    <div className="space-y-5 pb-20">
      <PageHeader
        title="Academic Setup"
        subtitle="Manage assessment rules, attendance thresholds, academic years, and system maintenance."
        icon="fa-solid fa-gear"
      />

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 rounded-[24px] border border-[#bec9c5]/70 bg-white/90 p-1.5 shadow-soft dark:border-slate-700 dark:bg-slate-800">
        <Button
          variant={tabVariant('ASSESSMENT')}
          onClick={() => handleTabChange('ASSESSMENT')}
          icon="fa-solid fa-clipboard-question"
          className={tabCls('ASSESSMENT')}
          aria-current={activeTab === 'ASSESSMENT' ? 'page' : undefined}
        >
          Assessments
        </Button>
        <Button
          variant={tabVariant('ATTENDANCE')}
          onClick={() => handleTabChange('ATTENDANCE')}
          icon="fa-solid fa-clipboard-user"
          className={tabCls('ATTENDANCE')}
          aria-current={activeTab === 'ATTENDANCE' ? 'page' : undefined}
        >
          Attendance
        </Button>
        <Button
          variant={tabVariant('ACADEMIC_YEARS')}
          onClick={() => handleTabChange('ACADEMIC_YEARS')}
          icon="fa-solid fa-calendar-days"
          className={tabCls('ACADEMIC_YEARS')}
          aria-current={activeTab === 'ACADEMIC_YEARS' ? 'page' : undefined}
        >
          Academic Years
        </Button>
        {isAdmin && (
          <Button
            variant={tabVariant('MAINTENANCE', true)}
            onClick={() => handleTabChange('MAINTENANCE')}
            icon="fa-solid fa-screwdriver-wrench"
            className={tabCls('MAINTENANCE', true)}
            aria-current={activeTab === 'MAINTENANCE' ? 'page' : undefined}
          >
            Maintenance
          </Button>
        )}
      </div>

      <Card padding="md" variant="panel" className="overflow-hidden">
        {activeTab === 'ASSESSMENT' ? <AdminAssessmentConfig /> :
         activeTab === 'ATTENDANCE' ? (
          <div className="max-w-xl">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1 inline-flex items-center gap-2">
              Absence Debarment Threshold
              <HelpHint content="Students who accumulate this many absences in a course are automatically marked DEBARRED when the debarment check runs from the Attendance Summary tab. Debarred students cannot have results entered." />
            </h2>
            <p className="text-sm text-slate-500 mb-6">
              Auto-debar trigger for the Attendance Summary tab.
            </p>

            <div className="flex items-end gap-4">
              <div className="flex-1">
                <label className="block text-xs font-bold text-slate-500 uppercase mb-2">
                  <span className="inline-flex items-center gap-1.5">
                    Maximum Absences Before Debarment
                    <HelpHint content={`Warning badge shows at ${Math.floor((parseInt(thresholdInput, 10) || 21) * 0.75)} absences (75% of this threshold) to flag students approaching the cap.`} />
                  </span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1" max="365"
                    value={thresholdInput}
                    onChange={e => setThresholdInput(e.target.value)}
                    className="w-28 px-4 py-2.5 text-xl font-bold text-center border-2 border-[#bec9c5] dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 focus:border-brand-600 focus:outline-none"
                  />
                  <span className="text-slate-500 font-medium">days absent</span>
                </div>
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
              <HelpHint content="Updates the debarment cap. Existing debarred students are not retroactively unmarked." />
              {thresholdSaved && (
                <Badge variant="success"><i className="fa-solid fa-check-circle mr-1"></i> Saved successfully</Badge>
              )}
            </div>

            <div className="mt-8 p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-2xl">
              <h3 className="text-sm font-bold text-amber-800 dark:text-amber-300 mb-2"><i className="fa-solid fa-circle-info mr-2"></i>How Debarment Works</h3>
              <ul className="text-xs text-amber-700 dark:text-amber-400 space-y-1.5 list-disc pl-4">
                <li>Debarment is triggered manually from the Attendance &gt; Summary tab by HOD/Admin.</li>
                <li>Students exceeding the threshold get their registration status set to <strong>DEBARRED</strong>.</li>
                <li>Debarred students are locked from having results entered in the Results Entry sheet.</li>
                <li>Changing this threshold does not retroactively undebarr students.</li>
              </ul>
            </div>
          </div>
         ) : activeTab === 'ACADEMIC_YEARS' ? (
          <div className="max-w-3xl space-y-6">
            <AcademicYearsCard
              sessions={hookSessions}
              loading={hookLoading}
              isAdmin={isAdmin}
              onCreated={handleAcademicYearCreated}
            />

            <section className="rounded-[24px] border border-[#bec9c5]/70 bg-[#f1f8f7] p-5 dark:border-slate-700 dark:bg-slate-800/50">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                    Semester setup is in Course Manager
                    <HelpHint content="Course Manager owns semester creation, registration scheduling, course mounting, tutor assignment, and registration gates." />
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Create academic years here, then continue period setup in Course Manager.
                  </p>
                </div>
                <Link
                  to="/course-manager#period"
                  className="inline-flex min-h-[36px] items-center justify-center gap-2 rounded-xl border border-transparent bg-brand-700 px-4 py-2 text-sm font-medium text-white shadow-sm shadow-brand-700/20 transition-all duration-200 ease-in-out hover:-translate-y-0.5 hover:bg-brand-800 hover:shadow-md hover:shadow-brand-700/25 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-1"
                >
                  <i className="fa-solid fa-arrow-right" />
                  Open Course Manager
                </Link>
              </div>
            </section>
          </div>
         ) : (activeTab === 'MAINTENANCE' && isAdmin ? <AdminSystemMaintenance /> : null)}
      </Card>
    </div>
  );
};

export default AcademicSetup;
