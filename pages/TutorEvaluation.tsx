import React, { useState, useEffect } from 'react';
import {
  TutorAssessment, AssessmentConfig, CourseOffering
} from '../types';
import {
  subscribeToAssessmentRules, fetchAssessmentConfig,
  fetchMountedCourses, fetchStudentRegistrations,
  fetchStudentAssessments, submitTutorAssessment,
  fetchCourses, fetchStaffUsers,
} from '../services/firebaseService';
import { useAuth } from '../context/AuthContext';
import AssessmentModal from '../components/AssessmentModal';
import { useToast } from '../components/Toast';

interface CourseRow {
  mountId: string;
  courseCode: string;
  courseTitle: string;
  tutorId: string;
  tutorName: string;
}

const TutorEvaluation: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [isActive, setIsActive] = useState(false);
  const [config, setConfig] = useState<AssessmentConfig | null>(null);
  const [courseRows, setCourseRows] = useState<CourseRow[]>([]);
  const [submittedIds, setSubmittedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedRow, setSelectedRow] = useState<CourseRow | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const unsub = subscribeToAssessmentRules(setIsActive);
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user) return;
    loadData();
  }, [user]);

  const loadData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [cfg, mounted, registrations, assessments, courses, staffList] = await Promise.all([
        fetchAssessmentConfig(),
        fetchMountedCourses(),
        fetchStudentRegistrations(user.id),
        fetchStudentAssessments(user.id),
        fetchCourses(),
        fetchStaffUsers(),
      ]);

      setConfig(cfg);

      // Build the set of already-submitted mountIds
      const submitted = new Set(assessments.map(a => a.courseId));
      setSubmittedIds(submitted);

      // Find registered course mount IDs
      const registeredMountIds = new Set(
        registrations
          .filter(r => r.status === 'REGISTERED')
          .map(r => r.mountId || r.courseId)
      );

      const courseMap = new Map(courses.map(c => [c.id, c]));
      const staffMap = new Map(staffList.map(s => [s.id, s.name]));

      // Build course rows from mounted courses filtered to student's registrations
      const rows: CourseRow[] = [];
      for (const mount of mounted.raw) {
        const mountId = mount.mountId || mount.courseId;
        if (!registeredMountIds.has(mountId)) continue;
        const offering = courseMap.get(mount.courseId);
        if (!offering) continue;
        rows.push({
          mountId,
          courseCode: offering.course.code,
          courseTitle: offering.course.title,
          tutorId: mount.tutorId || '',
          tutorName: (mount.tutorName as string) || staffMap.get(mount.tutorId || '') || 'Unassigned',
        });
      }
      setCourseRows(rows);
    } catch (e) {
      console.error('Failed to load evaluation data:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleRateNow = (row: CourseRow) => {
    setSelectedRow(row);
    setModalOpen(true);
  };

  const handleSubmit = async (
    responses: Record<string, number | string>,
    questionComments: Record<string, string>,
    globalComment: string
  ) => {
    if (!selectedRow || !user) return;
    setSubmitting(true);
    try {
      const assessment: TutorAssessment = {
        id: `${user.id}_${selectedRow.mountId}`,
        studentId: user.id,
        courseId: selectedRow.mountId,
        tutorId: selectedRow.tutorId,
        semester: config?.semester || '1',
        year: new Date().getFullYear(),
        responses,
        questionComments,
        comments: globalComment,
        timestamp: new Date().toISOString(),
      };
      await submitTutorAssessment(assessment);
      setSubmittedIds(prev => new Set([...prev, selectedRow.mountId]));
      setModalOpen(false);
    } catch (e) {
      console.error('Failed to submit assessment:', e);
      showToast('Submission failed. Please try again.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
      <p className="text-slate-500 font-medium">Loading evaluations...</p>
    </div>
  );

  // ── Not Active ──────────────────────────────────────────────────────────────
  if (!isActive) {
    return (
      <div className="max-w-lg mx-auto mt-20 text-center space-y-4">
        <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto">
          <i className="fa-solid fa-lock text-2xl text-slate-400"></i>
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">Evaluations Not Open</h2>
        <p className="text-slate-500">
          Tutor evaluations are not currently open. Check back when your HOD activates the assessment period.
        </p>
      </div>
    );
  }

  // ── Active Evaluation Period ────────────────────────────────────────────────
  const submittedCount = courseRows.filter(r => submittedIds.has(r.mountId)).length;

  return (
    <div className="space-y-6 pb-20 max-w-3xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Rate My Tutors</h1>
        <p className="text-slate-500">
          Tutor Evaluation — Semester {config?.semester || '—'}
          {submittedCount > 0 && (
            <span className="ml-2 text-emerald-600 font-medium">
              · {submittedCount}/{courseRows.length} submitted
            </span>
          )}
        </p>
      </div>

      {/* Progress bar */}
      {courseRows.length > 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
          <div className="flex justify-between text-xs font-bold text-slate-500 mb-2">
            <span>Progress</span>
            <span>{submittedCount} / {courseRows.length}</span>
          </div>
          <div className="w-full bg-slate-100 dark:bg-slate-700 rounded-full h-2">
            <div
              className="bg-emerald-500 h-2 rounded-full transition-all"
              style={{ width: courseRows.length > 0 ? `${(submittedCount / courseRows.length) * 100}%` : '0%' }}
            />
          </div>
        </div>
      )}

      {courseRows.length === 0 ? (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-12 text-center">
          <i className="fa-solid fa-clipboard-list text-4xl text-slate-300 mb-4"></i>
          <h3 className="font-semibold text-slate-700 dark:text-slate-300 mb-1">No Evaluation Data</h3>
          <p className="text-slate-400 text-sm">No evaluation data available for this period.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {courseRows.map(row => {
            const submitted = submittedIds.has(row.mountId);
            return (
              <div key={row.mountId} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4 flex items-center justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-slate-900 dark:text-white">{row.courseCode} — {row.courseTitle}</p>
                  <p className="text-sm text-slate-500 mt-0.5">
                    <i className="fa-solid fa-chalkboard-teacher mr-1.5"></i>{row.tutorName}
                  </p>
                </div>
                {submitted ? (
                  <span className="flex items-center gap-1.5 text-sm font-bold text-emerald-600 whitespace-nowrap">
                    <i className="fa-solid fa-circle-check"></i> Submitted
                  </span>
                ) : (
                  <button
                    onClick={() => handleRateNow(row)}
                    className="flex items-center gap-2 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium rounded-lg transition whitespace-nowrap"
                  >
                    <i className="fa-solid fa-star"></i>
                    Rate Now
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {submittedCount === courseRows.length && courseRows.length > 0 && (
        <div className="bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 rounded-xl p-4 text-center">
          <i className="fa-solid fa-trophy text-emerald-600 text-2xl mb-2"></i>
          <p className="font-bold text-emerald-800 dark:text-emerald-300">All evaluations submitted!</p>
          <p className="text-emerald-600 dark:text-emerald-400 text-sm">Thank you for your feedback.</p>
        </div>
      )}

      {selectedRow && config && (
        <AssessmentModal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          onSubmit={handleSubmit}
          courseName={`${selectedRow.courseCode} — ${selectedRow.courseTitle}`}
          tutorName={selectedRow.tutorName}
          questions={config.questions || []}
        />
      )}
    </div>
  );
};

export default TutorEvaluation;
