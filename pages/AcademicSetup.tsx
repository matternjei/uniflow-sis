import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';
import { Navigate } from 'react-router-dom';
import AdminAssessmentConfig from '../components/AdminAssessmentConfig';
import AdminSystemMaintenance from '../components/AdminSystemMaintenance';
import { fetchDebarmentThreshold } from '../services/firebaseService';
import { doc, setDoc } from 'firebase/firestore';
import { db, authReady } from '../firebaseConfig';

const AcademicSetup: React.FC = () => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'ASSESSMENT' | 'ATTENDANCE' | 'MAINTENANCE'>('ASSESSMENT');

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
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Academic Setup</h1>
          <p className="text-slate-500">Configure system parameters and manage academic cycles.</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-700">
          <button
              onClick={() => setActiveTab('ASSESSMENT')}
              className={`px-6 py-3 text-sm font-bold uppercase tracking-wide transition-all border-b-2 ${
                  activeTab === 'ASSESSMENT'
                  ? 'border-brand-600 text-brand-700 dark:text-brand-400 dark:border-brand-500'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400'
              }`}
          >
              <i className="fa-solid fa-clipboard-question mr-2"></i> Assessments
          </button>
          <button
              onClick={() => setActiveTab('ATTENDANCE')}
              className={`px-6 py-3 text-sm font-bold uppercase tracking-wide transition-all border-b-2 ${
                  activeTab === 'ATTENDANCE'
                  ? 'border-brand-600 text-brand-700 dark:text-brand-400 dark:border-brand-500'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400'
              }`}
          >
              <i className="fa-solid fa-clipboard-user mr-2"></i> Attendance
          </button>
          <button
              onClick={() => setActiveTab('MAINTENANCE')}
              className={`px-6 py-3 text-sm font-bold uppercase tracking-wide transition-all border-b-2 ${
                  activeTab === 'MAINTENANCE'
                  ? 'border-red-600 text-red-700 dark:text-red-400 dark:border-red-500'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400'
              }`}
          >
              <i className="fa-solid fa-screwdriver-wrench mr-2"></i> Maintenance
          </button>
      </div>

      <div className="bg-white dark:bg-slate-800 p-6 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700">
          {activeTab === 'ASSESSMENT' ? <AdminAssessmentConfig /> :
           activeTab === 'ATTENDANCE' ? (
              <div className="max-w-xl">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Absence Debarment Threshold</h2>
                  <p className="text-sm text-slate-500 mb-6">
                      Students who accumulate this many absences in a course will be automatically marked as <span className="font-bold text-red-600">DEBARRED</span> when the debarment check is run from the Attendance Summary tab.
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
                      <button
                          onClick={handleSaveThreshold}
                          disabled={thresholdSaving || parseInt(thresholdInput, 10) === threshold}
                          className="px-6 py-2.5 bg-brand-600 text-white rounded-lg font-bold hover:bg-brand-700 transition disabled:opacity-50 flex items-center gap-2"
                      >
                          {thresholdSaving ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-floppy-disk"></i>}
                          Save Threshold
                      </button>
                      {thresholdSaved && (
                          <span className="flex items-center gap-2 text-emerald-600 text-sm font-medium">
                              <i className="fa-solid fa-check-circle"></i> Saved successfully
                          </span>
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
      </div>
    </div>
  );
};

export default AcademicSetup;