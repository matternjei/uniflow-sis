
import React, { useState, useEffect } from 'react';
import { AcademicResult, UserRole, AuditAction, ResultStatus } from '../types';
import { useAuth } from '../context/AuthContext';
import { Navigate } from 'react-router-dom';
import { fetchReturnedResultsForTutor, resubmitResult } from '../services/firebaseService';
import { logAudit } from '../services/auditService';
import { useToast } from '../components/Toast';

const ReturnedResults: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [results, setResults] = useState<AcademicResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [resubmittingId, setResubmittingId] = useState<string | null>(null);

  if (user?.role !== UserRole.TUTOR && user?.role !== UserRole.HOD && user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  useEffect(() => {
    const load = async () => {
      if (!user?.id) return;
      setLoading(true);
      try {
        const data = await fetchReturnedResultsForTutor(user.id);
        setResults(data);
      } catch (err) {
        console.error('Failed to load returned results:', err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [user?.id]);

  const handleResubmit = async (resultId: string) => {
    setResubmittingId(resultId);
    try {
      await resubmitResult(resultId);
      logAudit(user?.id || 'unknown', AuditAction.RESULT_UPLOAD, 'results', resultId,
          { status: 'RETURNED' }, { status: 'SUBMITTED (resubmitted)' }).catch(console.error);
      setResults(prev => prev.filter(r => r.id !== resultId));
    } catch (err) {
      console.error('Failed to resubmit:', err);
      showToast('Failed to resubmit. Please try again.', 'error');
    } finally {
      setResubmittingId(null);
    }
  };

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] animate-fade-in">
      <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
      <p className="text-slate-500 font-medium">Loading returned results...</p>
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Returned Results</h1>
        <p className="text-slate-500">Results returned for correction. Review feedback and resubmit.</p>
      </div>

      {results.length === 0 ? (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-16 text-center">
          <i className="fa-solid fa-circle-check text-5xl text-emerald-400 mb-4"></i>
          <h2 className="text-lg font-bold text-slate-700 dark:text-white mb-1">All Clear</h2>
          <p className="text-slate-500">You have no results awaiting resubmission.</p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-700 bg-amber-50 dark:bg-amber-900/20 flex items-center gap-3">
            <i className="fa-solid fa-triangle-exclamation text-amber-500 text-xl"></i>
            <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">
              {results.length} result{results.length > 1 ? 's' : ''} returned for correction
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-700">
            {results.map(result => (
              <div key={result.id} className="p-5 flex flex-col md:flex-row md:items-center gap-4">
                <div className="flex-1 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-slate-900 dark:text-white">{result.studentName}</span>
                    <span className="text-xs font-mono text-slate-500">{result.studentId}</span>
                    <span className="px-2 py-0.5 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded text-xs font-bold">
                      {result.courseCode}
                    </span>
                  </div>
                  <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/30 rounded-lg text-sm text-red-700 dark:text-red-300 flex gap-2 items-start">
                    <i className="fa-solid fa-comment-dots mt-0.5 shrink-0"></i>
                    <p>
                      <strong>
                        {result.returnedByTier === 'EXAMS'
                          ? 'Exams Office Feedback'
                          : 'Department Feedback'}:
                      </strong>{' '}
                      {result.returnReason || 'No reason provided.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wide ${
                      result.status === ResultStatus.EXAMS_RETURNED
                        ? 'bg-indigo-100 text-indigo-700'
                        : result.status === ResultStatus.DEPT_RETURNED
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-slate-100 text-slate-600'
                    }`}>
                      {result.status === ResultStatus.EXAMS_RETURNED ? 'Returned by Exams Office'
                        : result.status === ResultStatus.DEPT_RETURNED ? 'Returned by Department'
                        : 'Returned'}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => handleResubmit(result.id)}
                  disabled={resubmittingId === result.id}
                  className="shrink-0 px-5 py-2.5 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-medium text-sm transition-all flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {resubmittingId === result.id
                    ? <><i className="fa-solid fa-spinner fa-spin"></i> Submitting...</>
                    : <><i className="fa-solid fa-paper-plane"></i> Resubmit</>
                  }
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default ReturnedResults;
