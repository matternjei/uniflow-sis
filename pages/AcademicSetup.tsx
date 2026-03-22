import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';
import { Navigate } from 'react-router-dom';
import AdminAssessmentConfig from '../components/AdminAssessmentConfig';
import AdminCourseMounting from '../components/AdminCourseMounting';
import AdminSystemMaintenance from '../components/AdminSystemMaintenance';
import { fetchDebarmentThreshold } from '../services/firebaseService';
import { doc, setDoc } from 'firebase/firestore';
import { db, authReady } from '../firebaseConfig';
import { PageHeader, Card, Badge, Button, Input } from '../components/ui';

const AcademicSetup: React.FC = () => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'COURSES' | 'ASSESSMENT' | 'ATTENDANCE' | 'MAINTENANCE'>('COURSES');

  // Attendance debarment threshold
  const [threshold, setThreshold] = useState<number>(21);
  const [thresholdInput, setThresholdInput] = useState<string>('21');
  const [thresholdSaving, setThresholdSaving] = useState(false);
  const [thresholdSaved, setThresholdSaved] = useState(false);

  useEffect(() => {
    const loadThreshold = async () => {
      const t = await fetchDebarmentThreshold();
      setThreshold(t);
      setThresholdInput(String(t));
    };
    loadThreshold();
  }, []);

  const handleSaveThreshold = async () => {
    const val = parseInt(thresholdInput, 10);
    if (isNaN(val) || val < 1 || val > 365) return;
    setThresholdSaving(true);
    try {
      await authReady;
      await setDoc(doc(db, 'system_settings', 'academic_config'), { absenceDebarmentThreshold: val }, { merge: true });
      setThreshold(val);
      setThresholdSaved(true);
      setTimeout(() => setThresholdSaved(false), 3000);
    } catch (e) {
      console.error('Failed to save threshold:', e);
    } finally {
      setThresholdSaving(false);
    }
  };

  // Security Check
  if (user?.role !== UserRole.HOD && user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="space-y-6 pb-20">
      <PageHeader
        title="Academic Setup"
        subtitle="Configure system parameters and manage academic cycles."
        icon="fa-solid fa-gear"
      />

      {/* Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-700 overflow-x-auto">
          <Button
              variant="ghost"
              onClick={() => setActiveTab('COURSES')}
              icon="fa-solid fa-book-open"
              className={`px-6 py-3 text-sm font-bold uppercase tracking-wide rounded-none border-b-2 whitespace-nowrap ${
                  activeTab === 'COURSES'
                  ? 'border-brand-600 text-brand-700 dark:text-brand-400 dark:border-brand-500'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400'
              }`}
          >
              Courses
          </Button>
          <Button
              variant="ghost"
              onClick={() => setActiveTab('ASSESSMENT')}
              icon="fa-solid fa-clipboard-question"
              className={`px-6 py-3 text-sm font-bold uppercase tracking-wide rounded-none border-b-2 ${
                  activeTab === 'ASSESSMENT'
                  ? 'border-brand-600 text-brand-700 dark:text-brand-400 dark:border-brand-500'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400'
              }`}
          >
              Assessments
          </Button>
          <Button
              variant="ghost"
              onClick={() => setActiveTab('ATTENDANCE')}
              icon="fa-solid fa-clipboard-user"
              className={`px-6 py-3 text-sm font-bold uppercase tracking-wide rounded-none border-b-2 ${
                  activeTab === 'ATTENDANCE'
                  ? 'border-brand-600 text-brand-700 dark:text-brand-400 dark:border-brand-500'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400'
              }`}
          >
              Attendance
          </Button>
          <Button
              variant="ghost"
              onClick={() => setActiveTab('MAINTENANCE')}
              icon="fa-solid fa-screwdriver-wrench"
              className={`px-6 py-3 text-sm font-bold uppercase tracking-wide rounded-none border-b-2 ${
                  activeTab === 'MAINTENANCE'
                  ? 'border-red-600 text-red-700 dark:text-red-400 dark:border-red-500'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400'
              }`}
          >
              Maintenance
          </Button>
      </div>

      <Card padding="md">
          {activeTab === 'COURSES' ? <AdminCourseMounting /> :
           activeTab === 'ASSESSMENT' ? <AdminAssessmentConfig /> :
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
           ) : <AdminSystemMaintenance />}
      </Card>
    </div>
  );
};

export default AcademicSetup;