
import React, { useState, useEffect } from 'react';
import { AcademicResult, UserRole, AuditAction, ResultStatus } from '../types';
import { useAuth } from '../context/AuthContext';
import { Navigate } from 'react-router-dom';
import { fetchReturnedResultsForTutor, resubmitResult } from '../services/firebaseService';
import { logAudit } from '../services/auditService';
import { useToast } from '../components/Toast';
import { PageHeader, Badge, Button, PageLoader, EmptyState, Card } from '../components/ui';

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

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Returned Results"
        subtitle="Results returned for correction. Review feedback and resubmit."
      />

      {results.length === 0 ? (
        <EmptyState
          icon={<i className="fa-solid fa-circle-check text-5xl text-emerald-400"></i>}
          title="All Clear"
          description="You have no results awaiting resubmission."
        />
      ) : (
        <Card padding="none">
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
                    <Badge variant="neutral">{result.courseCode}</Badge>
                  </div>
                  <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/30 rounded-lg text-sm text-red-700 dark:text-red-300 flex gap-2 items-start">
                    <i className="fa-solid fa-comment-dots mt-0.5 shrink-0"></i>
                    <p>
                      <strong>
                        Department Feedback:
                      </strong>{' '}
                      {result.returnReason || 'No reason provided.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        result.status === ResultStatus.DEPT_RETURNED ? 'warning'
                        : 'neutral'
                      }
                    >
                      {result.status === ResultStatus.DEPT_RETURNED ? 'Returned by Department'
                        : 'Returned'}
                    </Badge>
                  </div>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  loading={resubmittingId === result.id}
                  disabled={resubmittingId === result.id}
                  icon={<i className="fa-solid fa-paper-plane"></i>}
                  onClick={() => handleResubmit(result.id)}
                  className="shrink-0"
                >
                  {resubmittingId === result.id ? 'Submitting...' : 'Resubmit'}
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};

export default ReturnedResults;
