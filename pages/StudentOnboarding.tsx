import { useInstitution } from '../services/api/institutionService';
import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { getOnboardingStatus, completeOnboardingStep } from '../services/api';

const STEPS = [
  { key: 'password_changed', label: 'Change Password', icon: 'fa-solid fa-key', description: 'Set a secure password for your account.' },
  { key: 'profile_verified', label: 'Verify Profile', icon: 'fa-solid fa-user-check', description: 'Confirm your personal details are correct.' },
  { key: 'documents_uploaded', label: 'Upload Documents', icon: 'fa-solid fa-file-arrow-up', description: 'Upload your photo ID and admission letter.' },
  { key: 'enrollment_confirmed', label: 'Confirm Enrollment', icon: 'fa-solid fa-circle-check', description: 'Review and confirm your course enrollment.' },
] as const;

type StepKey = typeof STEPS[number]['key'];

interface ChecklistData {
  id: number;
  password_changed: boolean;
  profile_verified: boolean;
  documents_uploaded: boolean;
  enrollment_confirmed: boolean;
  completed_at: string | null;
  [key: string]: unknown;
}

const StudentOnboarding: React.FC = () => {
  const branding = useInstitution();
  const { user } = useAuth();
  const [checklist, setChecklist] = useState<ChecklistData | null>(null);
  const [loading, setLoading] = useState(true);
  const [completing, setCompleting] = useState<string | null>(null);

  useEffect(() => {
    loadChecklist();
  }, []);

  const loadChecklist = async () => {
    try {
      const data = await getOnboardingStatus();
      const results = (data as any)?.results || data;
      const list = Array.isArray(results) ? results[0] : results;
      if (list) setChecklist(list as ChecklistData);
    } catch (e) {
      console.error('Failed to load onboarding status', e);
    } finally {
      setLoading(false);
    }
  };

  const handleComplete = async (step: StepKey) => {
    if (!checklist) return;
    setCompleting(step);
    try {
      const updated = await completeOnboardingStep(checklist.id, step);
      setChecklist(updated as ChecklistData);
    } catch (e) {
      console.error('Failed to complete step', e);
    } finally {
      setCompleting(null);
    }
  };

  const currentStep = STEPS.findIndex(s => !checklist?.[s.key]);
  const completedCount = STEPS.filter(s => checklist?.[s.key]).length;

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <i className="fa-solid fa-spinner fa-spin text-3xl text-brand-500" />
      </div>
    );
  }

  if (!checklist) {
    return (
      <div className="max-w-2xl mx-auto mt-12 text-center">
        <i className="fa-solid fa-circle-check text-5xl text-green-500 mb-4" />
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white">All Set!</h2>
        <p className="text-slate-600 dark:text-slate-400 mt-2">Your onboarding is complete. Welcome to {branding.signoffName}!</p>
      </div>
    );
  }

  if (checklist.completed_at) {
    return (
      <div className="max-w-2xl mx-auto mt-12 text-center">
        <i className="fa-solid fa-circle-check text-5xl text-green-500 mb-4" />
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Onboarding Complete</h2>
        <p className="text-slate-600 dark:text-slate-400 mt-2">You've completed all onboarding steps. You can now access all features.</p>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto animate-page-in">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Welcome, {user?.name || 'Student'}!</h1>
        <p className="text-slate-600 dark:text-slate-400 mt-1">Complete the following steps to activate your account.</p>
      </div>

      {/* Progress bar */}
      <div className="mb-8">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Progress</span>
          <span className="text-sm font-semibold text-brand-600">{completedCount}/{STEPS.length}</span>
        </div>
        <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-3">
          <div
            className="bg-gradient-to-r from-brand-500 to-brand-600 h-3 rounded-full transition-all duration-500"
            style={{ width: `${(completedCount / STEPS.length) * 100}%` }}
          />
        </div>
      </div>

      {/* Steps */}
      <div className="space-y-4">
        {STEPS.map((step, idx) => {
          const done = !!checklist[step.key];
          const isCurrent = idx === currentStep;
          const isLocked = idx > currentStep;

          return (
            <div
              key={step.key}
              className={`ui-surface p-5 flex items-center gap-4 transition-all ${
                isCurrent ? 'ring-2 ring-brand-500 shadow-soft' : ''
              } ${isLocked ? 'opacity-50' : ''}`}
            >
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${
                done ? 'bg-green-100 dark:bg-green-900/30 text-green-600' :
                isCurrent ? 'bg-brand-100 dark:bg-brand-900/30 text-brand-600' :
                'bg-slate-100 dark:bg-slate-700 text-slate-400'
              }`}>
                <i className={done ? 'fa-solid fa-check text-xl' : `${step.icon} text-xl`} />
              </div>

              <div className="flex-1">
                <h3 className={`font-semibold ${done ? 'text-green-700 dark:text-green-400' : 'text-slate-900 dark:text-white'}`}>
                  {step.label}
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">{step.description}</p>
              </div>

              {done && (
                <span className="text-xs font-medium px-3 py-1 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded-full">
                  Done
                </span>
              )}
              {isCurrent && !done && (
                <button
                  onClick={() => handleComplete(step.key)}
                  disabled={!!completing}
                  className="px-4 py-2 text-sm font-medium text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:opacity-50 transition-colors"
                >
                  {completing === step.key ? (
                    <i className="fa-solid fa-spinner fa-spin" />
                  ) : 'Complete'}
                </button>
              )}
              {isLocked && (
                <i className="fa-solid fa-lock text-slate-300 dark:text-slate-600" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default StudentOnboarding;
