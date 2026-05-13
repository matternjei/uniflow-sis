import React, { useState } from 'react';
import { useFeatures } from '../context/FeatureContext';
import { SystemFeatureFlags } from '../types';
import { checkDatabaseHealth, performDatabaseWriteTest } from '../services/dataService';
import { checkBackendHealth } from '../services/apiService';
import { generateAssistantResponse } from '../services/geminiService';
import { useToast } from '../components/Toast';
import { PageHeader, Card, Badge, Button } from '../components/ui';

const FLAG_LABELS: Partial<Record<keyof SystemFeatureFlags, string>> = {
  maintenance_mode: 'Maintenance Mode',
  student_course_registration: 'Course Registration',
  student_results_viewing: 'Result Checking',
  student_lecturer_assessment: 'Lecturer Assessment',
  clinical_skills_logbook: 'Clinical Skills Tracking',
  staff_result_entry: 'Result Entry',
  staff_course_mounting: 'Course Mounting',
};

const AdminFeatureControl: React.FC = () => {
  const { flags, setFlag, lastUpdated, refreshFlags } = useFeatures();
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
    const nextValue = !currentValue;
    const label = FLAG_LABELS[key] ?? String(key);
    setProcessingKey(key);
    try {
      await setFlag(key, nextValue);
      showToast(`${label} ${nextValue ? 'enabled' : 'disabled'}. Changes propagate to users within seconds.`, 'success');
    } catch (error) {
      showToast(`Failed to update ${label}. Please retry.`, 'error');
    } finally {
      setProcessingKey(null);
    }
  };

  const handleManualRefresh = async () => {
    try {
      await refreshFlags();
      showToast('Feature state refreshed from server.', 'info');
    } catch {
      showToast('Refresh failed. Check connectivity.', 'error');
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

    const enabledVariant = flagKey === 'maintenance_mode' ? 'danger' : 'success';
    const enabledLabel = flagKey === 'maintenance_mode' ? 'Active' : 'Enabled';

    return (
      <Card hover padding="sm" variant="panel" className={`flex items-center justify-between transition-opacity ${isProcessing ? 'opacity-80' : ''}`}>
        <div className="flex-1 pr-4">
          <div className="flex items-center gap-2 mb-1">
            <h4 className="font-bold text-slate-900 dark:text-white">{label}</h4>
            {isProcessing ? (
              <Badge variant="warning" size="sm">
                <i className="fa-solid fa-circle-notch fa-spin mr-1"></i>
                Updating…
              </Badge>
            ) : isEnabled ? (
              <Badge variant={enabledVariant} size="sm">{enabledLabel}</Badge>
            ) : (
              <Badge variant="neutral" size="sm">Disabled</Badge>
            )}
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">{description}</p>
        </div>

        <label className={`relative inline-flex items-center ${isProcessing ? 'cursor-wait' : 'cursor-pointer'}`}>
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
      </Card>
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
    <div className="mx-auto max-w-5xl space-y-5 pb-20">
      <PageHeader
        title="Feature Control"
        subtitle="Control modules, maintenance mode, and system health."
        icon="fa-solid fa-sliders"
        actions={
          <div className="flex items-center gap-3">
            {lastUpdated && (
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest hidden sm:inline">
                Synced {lastUpdated.toLocaleTimeString()}
              </span>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={handleManualRefresh}
              icon="fa-solid fa-rotate"
              className="text-[10px] font-bold uppercase"
            >
              Refresh
            </Button>
            <Badge variant={flags.maintenance_mode ? 'danger' : 'success'} dot size="md" className={flags.maintenance_mode ? 'animate-pulse' : ''}>
              {flags.maintenance_mode ? 'Maintenance Active' : 'System Online'}
            </Badge>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-5">
        {/* Connectivity Diagnostics */}
        <section>
          <div className="flex items-center justify-between mb-4">
             <div className="flex items-center gap-2">
                <i className="fa-solid fa-heart-pulse text-slate-400"></i>
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Connectivity Diagnostics</h3>
             </div>
             <div className="flex gap-2">
                <Button
                    variant="outline"
                    size="sm"
                    onClick={handleWriteTest}
                    disabled={diagnostics.writeTest.status === 'RUNNING'}
                    loading={diagnostics.writeTest.status === 'RUNNING'}
                    icon="fa-solid fa-pencil"
                    className={`text-[10px] font-bold uppercase rounded-full ${
                        diagnostics.writeTest.status === 'SUCCESS' ? 'bg-emerald-50 text-emerald-600 border-emerald-200' :
                        diagnostics.writeTest.status === 'FAILED' ? 'bg-red-50 text-red-600 border-red-200' :
                        ''
                    }`}
                >
                    {diagnostics.writeTest.status === 'SUCCESS' ? 'Write Test Passed' :
                     diagnostics.writeTest.status === 'FAILED' ? 'Write Test Failed' : 'Test Write Access'}
                </Button>
                <Button
                    variant="primary"
                    size="sm"
                    onClick={runDiagnostics}
                    loading={diagnostics.isRunning}
                    icon="fa-solid fa-rotate"
                    className="text-[10px] font-bold uppercase rounded-full bg-brand-50 text-brand-600 hover:bg-brand-100"
                >
                    Run Heartbeat Test
                </Button>
             </div>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Card padding="sm" variant="subtle" className="flex flex-col gap-2">
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-bold text-slate-500">Cloud Firestore</span>
                    <i className={`fa-solid fa-circle text-[8px] ${getStatusColor(diagnostics.db.status)}`}></i>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className={`text-lg font-bold ${getStatusColor(diagnostics.db.status)}`}>{diagnostics.db.status}</span>
                    {diagnostics.db.latency && <span className="text-[10px] text-slate-400 font-mono">{diagnostics.db.latency}ms</span>}
                  </div>
                  {diagnostics.db.error && <p className="text-[10px] text-red-500 font-medium italic">{diagnostics.db.error}</p>}
              </Card>

              <Card padding="sm" variant="subtle" className="flex flex-col gap-2">
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-bold text-slate-500">Core API</span>
                    <i className={`fa-solid fa-circle text-[8px] ${getStatusColor(diagnostics.api.status)}`}></i>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className={`text-lg font-bold ${getStatusColor(diagnostics.api.status)}`}>{diagnostics.api.status}</span>
                    {diagnostics.api.latency && <span className="text-[10px] text-slate-400 font-mono">{diagnostics.api.latency}ms</span>}
                  </div>
              </Card>

              <Card padding="sm" variant="subtle" className="flex flex-col gap-2">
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
                      <Button
                          variant="ghost"
                          size="sm"
                          onClick={checkAiHealth}
                          icon="fa-solid fa-rotate-right"
                          className="text-[10px] font-bold uppercase self-start"
                      >
                          Retry
                      </Button>
                  )}
              </Card>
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
            <ToggleSwitch
              flagKey="clinical_skills_logbook"
              label="Clinical Skills Tracking"
              description="Show student skills logbook and skills-progress pages inside the Clinical Portal."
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
