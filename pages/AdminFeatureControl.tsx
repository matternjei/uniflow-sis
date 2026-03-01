import React, { useState } from 'react';
import { useFeatures } from '../context/FeatureContext';
import { SystemFeatureFlags, UserRole } from '../types';
import { checkDatabaseHealth, performDatabaseWriteTest } from '../services/firebaseService';
import { checkBackendHealth } from '../services/apiService';
import { generateAssistantResponse } from '../services/geminiService';
import { useToast } from '../components/Toast';

const AdminFeatureControl: React.FC = () => {
  const { flags, setFlag } = useFeatures();
  const { showToast } = useToast();
  const [processingKey, setProcessingKey] = useState<string | null>(null);

  // Diagnostic State
  const [diagnostics, setDiagnostics] = useState<{
      isRunning: boolean;
      db: { status: string; latency?: number; error?: string };
      api: { status: string; latency?: number; error?: string };
      ai: { status: string; error?: string };
      writeTest: { status: 'IDLE' | 'RUNNING' | 'SUCCESS' | 'FAILED'; error?: string; code?: string };
  }>({
      isRunning: false,
      db: { status: 'UNKNOWN' },
      api: { status: 'UNKNOWN' },
      ai: { status: 'UNKNOWN' },
      writeTest: { status: 'IDLE' }
  });

  const handleToggle = async (key: keyof SystemFeatureFlags, currentValue: boolean) => {
    setProcessingKey(key);
    try {
      await setFlag(key, !currentValue);
    } catch (error) {
      showToast("Failed to update feature state.", 'error');
    } finally {
      setProcessingKey(null);
    }
  };

  const checkAiHealth = async () => {
      setDiagnostics(prev => ({ ...prev, ai: { status: 'CHECKING' } }));
      try {
          const response = await generateAssistantResponse('ping', '');
          if (typeof response === 'string') {
              setDiagnostics(prev => ({ ...prev, ai: { status: 'ONLINE' } }));
          } else {
              setDiagnostics(prev => ({ ...prev, ai: { status: 'OFFLINE', error: 'Unexpected response from AI engine.' } }));
          }
      } catch (e: unknown) {
          setDiagnostics(prev => ({ ...prev, ai: { status: 'OFFLINE', error: e instanceof Error ? e.message : 'AI engine unavailable.' } }));
      }
  };

  const runDiagnostics = async () => {
      setDiagnostics(prev => ({ ...prev, isRunning: true }));

      const [dbRes, apiRes] = await Promise.all([
          checkDatabaseHealth(),
          checkBackendHealth()
      ]);

      setDiagnostics(prev => ({
          ...prev,
          isRunning: false,
          db: { status: dbRes.status, latency: dbRes.latency, error: dbRes.error },
          api: { status: apiRes.status, latency: apiRes.latency },
      }));

      // Run AI check separately so the CHECKING state is visible
      checkAiHealth();
  };

  const handleWriteTest = async () => {
      setDiagnostics(prev => ({ ...prev, writeTest: { status: 'RUNNING' } }));
      const result = await performDatabaseWriteTest();
      
      if (result.success) {
          setDiagnostics(prev => ({ ...prev, writeTest: { status: 'SUCCESS' } }));
      } else {
          setDiagnostics(prev => ({ 
              ...prev, 
              writeTest: { 
                  status: 'FAILED', 
                  error: result.message, 
                  code: result.errorCode 
              } 
          }));
      }
  };

  const ToggleSwitch = ({ flagKey, label, description }: { flagKey: keyof SystemFeatureFlags, label: string, description: string }) => {
    const isEnabled = flags[flagKey];
    const isProcessing = processingKey === flagKey;

    return (
      <div className="flex items-center justify-between p-4 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm transition-all hover:shadow-md">
        <div className="flex-1 pr-4">
          <div className="flex items-center gap-2 mb-1">
            <h4 className="font-bold text-slate-900 dark:text-white">{label}</h4>
            {isEnabled ? (
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${flagKey === 'maintenance_mode' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                {flagKey === 'maintenance_mode' ? 'Active' : 'Enabled'}
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold uppercase">
                Disabled
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">{description}</p>
        </div>
        
        <label className="relative inline-flex items-center cursor-pointer">
          <input 
            type="checkbox" 
            className="sr-only peer" 
            checked={isEnabled}
            disabled={isProcessing}
            onChange={() => handleToggle(flagKey, isEnabled)}
          />
          <div className={`w-14 h-7 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[4px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-6 after:w-6 after:transition-all ${flagKey === 'maintenance_mode' ? 'peer-checked:bg-red-600' : 'peer-checked:bg-emerald-500'}`}></div>
          {isProcessing && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <i className="fa-solid fa-circle-notch fa-spin text-xs text-brand-600"></i>
            </div>
          )}
        </label>
      </div>
    );
  };

  const getStatusColor = (status: string) => {
      switch(status) {
          case 'ONLINE': return 'text-emerald-500';
          case 'RESTRICTED': return 'text-amber-500';
          case 'OFFLINE': return 'text-red-500';
          default: return 'text-slate-400';
      }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-20">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Feature Control</h1>
          <p className="text-slate-500">Real-time module management and cloud health.</p>
        </div>
        <div className={`px-4 py-2 rounded-lg border flex items-center gap-2 ${flags.maintenance_mode ? 'bg-red-50 border-red-200 text-red-700 animate-pulse' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}`}>
          <i className={`fa-solid ${flags.maintenance_mode ? 'fa-shield-virus' : 'fa-circle-check'}`}></i>
          <span className="text-sm font-bold uppercase">{flags.maintenance_mode ? 'Maintenance Active' : 'System Online'}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8">
        {/* Connectivity Diagnostics */}
        <section>
          <div className="flex items-center justify-between mb-4">
             <div className="flex items-center gap-2">
                <i className="fa-solid fa-heart-pulse text-slate-400"></i>
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Connectivity Diagnostics</h3>
             </div>
             <div className="flex gap-2">
                <button 
                    onClick={handleWriteTest}
                    disabled={diagnostics.writeTest.status === 'RUNNING'}
                    className={`text-[10px] font-bold uppercase px-3 py-1 rounded-full transition border ${
                        diagnostics.writeTest.status === 'SUCCESS' ? 'bg-emerald-50 text-emerald-600 border-emerald-200' :
                        diagnostics.writeTest.status === 'FAILED' ? 'bg-red-50 text-red-600 border-red-200' :
                        'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                >
                    {diagnostics.writeTest.status === 'RUNNING' ? <i className="fa-solid fa-spinner fa-spin mr-1"></i> : <i className="fa-solid fa-pencil mr-1"></i>}
                    {diagnostics.writeTest.status === 'SUCCESS' ? 'Write Test Passed' : 
                     diagnostics.writeTest.status === 'FAILED' ? 'Write Test Failed' : 'Test Write Access'}
                </button>
                <button 
                    onClick={runDiagnostics}
                    disabled={diagnostics.isRunning}
                    className="text-[10px] font-bold uppercase px-3 py-1 bg-brand-50 text-brand-600 rounded-full hover:bg-brand-100 transition disabled:opacity-50"
                >
                    {diagnostics.isRunning ? <i className="fa-solid fa-spinner fa-spin mr-1"></i> : <i className="fa-solid fa-rotate mr-1"></i>}
                    Run Heartbeat Test
                </button>
             </div>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col gap-2">
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-bold text-slate-500">Cloud Firestore</span>
                    <i className={`fa-solid fa-circle text-[8px] ${getStatusColor(diagnostics.db.status)}`}></i>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className={`text-lg font-bold ${getStatusColor(diagnostics.db.status)}`}>{diagnostics.db.status}</span>
                    {diagnostics.db.latency && <span className="text-[10px] text-slate-400 font-mono">{diagnostics.db.latency}ms</span>}
                  </div>
                  {diagnostics.db.error && <p className="text-[10px] text-red-500 font-medium italic">{diagnostics.db.error}</p>}
              </div>

              <div className="bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col gap-2">
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-bold text-slate-500">Core API</span>
                    <i className={`fa-solid fa-circle text-[8px] ${getStatusColor(diagnostics.api.status)}`}></i>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className={`text-lg font-bold ${getStatusColor(diagnostics.api.status)}`}>{diagnostics.api.status}</span>
                    {diagnostics.api.latency && <span className="text-[10px] text-slate-400 font-mono">{diagnostics.api.latency}ms</span>}
                  </div>
              </div>

              <div className="bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col gap-2">
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-bold text-slate-500">AI Engine</span>
                    <i className={`fa-solid fa-circle text-[8px] ${diagnostics.ai.status === 'CHECKING' ? 'text-slate-300' : getStatusColor(diagnostics.ai.status)}`}></i>
                  </div>
                  <div className="flex items-baseline gap-2">
                    {diagnostics.ai.status === 'CHECKING' ? (
                        <>
                            <i className="fa-solid fa-spinner fa-spin text-slate-400 text-sm"></i>
                            <span className="text-lg font-bold text-slate-400">Checking...</span>
                        </>
                    ) : (
                        <span className={`text-lg font-bold ${getStatusColor(diagnostics.ai.status)}`}>
                            {diagnostics.ai.status === 'ONLINE' ? 'Connected' :
                             diagnostics.ai.status === 'OFFLINE' ? 'Unavailable' :
                             diagnostics.ai.status}
                        </span>
                    )}
                  </div>
                  {diagnostics.ai.error && (
                      <p className="text-[10px] text-red-500 font-medium italic">{diagnostics.ai.error}</p>
                  )}
                  {diagnostics.ai.status !== 'CHECKING' && diagnostics.ai.status !== 'ONLINE' && (
                      <button
                          onClick={checkAiHealth}
                          className="text-[10px] font-bold uppercase px-2 py-1 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600 transition self-start"
                      >
                          <i className="fa-solid fa-rotate-right mr-1"></i>Retry
                      </button>
                  )}
              </div>
          </div>
        </section>

        {/* Global Controls */}
        <section>
          <div className="flex items-center gap-2 mb-4">
            <i className="fa-solid fa-hammer text-slate-400"></i>
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Global Constraints</h3>
          </div>
          <ToggleSwitch 
            flagKey="maintenance_mode" 
            label="Maintenance Mode" 
            description="Global lock that prevents all non-admin users from accessing the system." 
          />
        </section>

        {/* Student Portal */}
        <section>
          <div className="flex items-center gap-2 mb-4">
            <i className="fa-solid fa-user-graduate text-slate-400"></i>
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Student Portal Modules</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ToggleSwitch
              flagKey="student_course_registration"
              label="Course Registration"
              description="Allow students to register for new courses during active windows."
            />
            <ToggleSwitch
              flagKey="student_results_viewing"
              label="Result Checking"
              description="Allow students to view their published semester grades."
            />
            <ToggleSwitch
              flagKey="student_lecturer_assessment"
              label="Lecturer Assessment"
              description="Enable the student assessment gate before viewing results."
            />
          </div>
        </section>

        {/* Staff Modules */}
        <section>
          <div className="flex items-center gap-2 mb-4">
            <i className="fa-solid fa-chalkboard-user text-slate-400"></i>
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Staff Modules</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ToggleSwitch
              flagKey="staff_result_entry"
              label="Result Entry"
              description="Allow tutors and staff to submit and update student results."
            />
            <ToggleSwitch
              flagKey="staff_course_mounting"
              label="Course Mounting"
              description="Allow HODs to mount courses for new semesters."
            />
          </div>
        </section>
      </div>

      <div className="bg-amber-50 dark:bg-amber-900/10 border-l-4 border-amber-500 p-4 rounded-r-xl">
        <div className="flex gap-3">
          <i className="fa-solid fa-shield-halved text-amber-600 mt-1"></i>
          <div>
            <h4 className="font-bold text-amber-900 dark:text-amber-400 text-sm">Administrator Override</h4>
            <p className="text-xs text-amber-800 dark:text-amber-500 mt-1">
              Note: Users with the <strong>ADMIN</strong> role are exempt from these flags.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminFeatureControl;