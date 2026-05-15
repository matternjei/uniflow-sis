import React, { useState } from 'react';
import { adminClearCollection, adminFullReset } from '../services/dataService';
import { useToast } from './Toast';

type ActionType = 'CLEAR_REGISTRATIONS' | 'RESET_ASSESSMENTS' | 'FULL_RESET' | null;

const AdminSystemMaintenance: React.FC = () => {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [pendingAction, setPendingAction] = useState<ActionType>(null);

  const handleActionRequest = (action: ActionType) => {
      setPendingAction(action);
      setShowConfirmModal(true);
  };

  const executeAction = async () => {
      if (!pendingAction) return;

      setShowConfirmModal(false);
      setLoading(true);

      try {
          if (pendingAction === 'CLEAR_REGISTRATIONS') {
              showToast('Clearing registration data...', 'loading');
              const count = await adminClearCollection('registrations');
              showToast(`Success! Deleted ${count} registration records.`, 'success');
          } else if (pendingAction === 'RESET_ASSESSMENTS') {
              showToast('Resetting assessments...', 'loading');
              const count = await adminClearCollection('tutor_assessments');
              showToast(`Success! Deleted ${count} assessment records.`, 'success');
          } else if (pendingAction === 'FULL_RESET') {
              showToast('Executing full system reset...', 'loading');
              const summary = await adminFullReset();
              showToast(
                  `Full reset complete. ${summary.total} records affected.\n` +
                  `Academic setup: -${summary.academicSetup}\n` +
                  `Offerings: -${summary.offerings}\n` +
                  `Registrations: -${summary.registrations}\n` +
                  `Results: -${summary.results}\n` +
                  `Students reset: ${summary.studentsReset}`,
                  'success'
              );
          }
      } catch (e: unknown) {
          console.error('Maintenance Error:', e);
          showToast(`Operation failed: ${e instanceof Error ? e.message : 'Unknown error'}`, 'error');
      } finally {
          setLoading(false);
          setPendingAction(null);
      }
  };

  const getModalContent = () => {
      switch (pendingAction) {
          case 'CLEAR_REGISTRATIONS':
              return {
                  title: 'Clear All Registrations?',
                  body: 'This will delete all student course registrations. Students will need to register for courses again.',
                  confirmText: 'Yes, Clear Registrations',
              };
          case 'RESET_ASSESSMENTS':
              return {
                  title: 'Reset Tutor Assessments?',
                  body: 'This will delete all submitted tutor assessments. The Results Gate will lock again for all students until they re-evaluate.',
                  confirmText: 'Yes, Reset Assessments',
              };
          case 'FULL_RESET':
              return {
                  title: 'Full Testing Reset',
                  body: 'This permanently wipes academic setup, course offerings, registrations, attendance, payments and bills, results, clearance and graduation, service requests, holds, schedules, assessment setup, audit logs, and progression history.\n\nUsers, Courses, and System Configurations will NOT be affected.',
                  confirmText: 'CONFIRM FULL RESET',
              };
          default:
              return { title: '', body: '', confirmText: '' };
      }
  };

  const modalContent = getModalContent();

  return (
    <div className="space-y-6 relative">
      {showConfirmModal && (
          <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 animate-fade-in">
              <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowConfirmModal(false)} />
              <div className={`relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md shadow-2xl p-6 border-t-4 animate-zoom-in ${
                  pendingAction === 'FULL_RESET' ? 'border-red-600' : 'border-slate-300'
              }`}>
                  <div className="text-center mb-6">
                      <div className={`w-16 h-16 rounded-full mx-auto flex items-center justify-center mb-4 ${
                          pendingAction === 'FULL_RESET' ? 'bg-red-100 text-red-600' : 'bg-slate-100 text-slate-600'
                      }`}>
                          <i className={`fa-solid ${pendingAction === 'FULL_RESET' ? 'fa-radiation' : 'fa-triangle-exclamation'} text-3xl`} />
                      </div>
                      <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">{modalContent.title}</h3>
                      <p className="text-slate-600 dark:text-slate-300 text-sm whitespace-pre-line leading-relaxed">
                          {modalContent.body}
                      </p>
                  </div>

                  <div className="flex gap-3">
                      <button
                          onClick={() => setShowConfirmModal(false)}
                          className="flex-1 py-3 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg font-bold hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                      >
                          Cancel
                      </button>
                      <button
                          onClick={executeAction}
                          className={`flex-1 py-3 text-white rounded-lg font-bold shadow-lg transition flex items-center justify-center gap-2 ${
                              pendingAction === 'FULL_RESET'
                              ? 'bg-red-600 hover:bg-red-700 shadow-red-500/30'
                              : pendingAction === 'RESET_ASSESSMENTS'
                              ? 'bg-purple-600 hover:bg-purple-700 shadow-purple-500/30'
                              : 'bg-blue-600 hover:bg-blue-700 shadow-blue-500/30'
                          }`}
                      >
                          {modalContent.confirmText}
                      </button>
                  </div>
              </div>
          </div>
      )}

      <div className="bg-red-50 dark:bg-red-900/20 border-l-4 border-red-500 p-4 rounded-r-xl">
        <div className="flex items-start gap-4">
          <div className="text-red-500 mt-1"><i className="fa-solid fa-triangle-exclamation text-xl" /></div>
          <div>
            <h3 className="font-bold text-red-800 dark:text-red-400">System Danger Zone</h3>
            <p className="text-sm text-red-700 dark:text-red-300 mt-1">
              These actions permanently delete data to facilitate testing. They cannot be undone.
              Users, Courses, and System Configurations will <strong>NOT</strong> be affected.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-slate-800 p-6 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col hover:border-blue-300 transition-colors">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center">
              <i className="fa-solid fa-file-signature" />
            </div>
            <h4 className="font-bold text-slate-900 dark:text-white">Registrations</h4>
          </div>
          <p className="text-sm text-slate-500 mb-6 flex-1">
            Wipes the <code>registrations</code> collection. Students will need to register for courses again.
          </p>
          <button
            onClick={() => handleActionRequest('CLEAR_REGISTRATIONS')}
            disabled={loading}
            className="w-full py-2.5 bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-bold rounded-lg hover:bg-blue-50 hover:text-blue-600 hover:border-blue-300 dark:hover:bg-blue-900/30 dark:hover:text-blue-300 dark:hover:border-blue-800 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            Clear Registrations
          </button>
        </div>

        <div className="bg-white dark:bg-slate-800 p-6 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col hover:border-purple-300 transition-colors">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center">
              <i className="fa-solid fa-star-half-stroke" />
            </div>
            <h4 className="font-bold text-slate-900 dark:text-white">Assessments</h4>
          </div>
          <p className="text-sm text-slate-500 mb-6 flex-1">
            Wipes the <code>tutor_assessments</code> collection. Re-locks the Results Gate for all students.
          </p>
          <button
            onClick={() => handleActionRequest('RESET_ASSESSMENTS')}
            disabled={loading}
            className="w-full py-2.5 bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-bold rounded-lg hover:bg-purple-50 hover:text-purple-600 hover:border-purple-300 dark:hover:bg-purple-900/30 dark:hover:text-purple-300 dark:hover:border-purple-800 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            Reset Assessments
          </button>
        </div>

        <div className="bg-white dark:bg-slate-800 p-6 rounded-xl border border-red-200 dark:border-red-900 shadow-sm flex flex-col hover:shadow-md transition-shadow">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-full bg-red-100 text-red-600 flex items-center justify-center">
              <i className="fa-solid fa-bomb" />
            </div>
            <h4 className="font-bold text-slate-900 dark:text-white">Testing Reset</h4>
          </div>
          <p className="text-sm text-slate-500 mb-6 flex-1">
            Wipes academic setup, offerings, attendance, payments/bills, results, clearance/graduation, requests, holds, schedules, assessment setup, audit logs, and progression history.
          </p>
          <button
            onClick={() => handleActionRequest('FULL_RESET')}
            disabled={loading}
            className="w-full py-2.5 bg-red-600 text-white font-bold rounded-lg hover:bg-red-700 transition shadow-lg shadow-red-500/30 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {loading && pendingAction === 'FULL_RESET' ? <i className="fa-solid fa-spinner fa-spin" /> : 'Execute Full Reset'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AdminSystemMaintenance;
