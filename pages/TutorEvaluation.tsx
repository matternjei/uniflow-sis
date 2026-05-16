import React, { useState, useEffect } from 'react';
import {
  TutorAssessment, AssessmentConfig, CourseOffering
} from '../types';
import {
    fetchAssessmentConfig,
    fetchMountedCourses,
    fetchStudentRegistrations,
    fetchStudentAssessments,
    submitTutorAssessment,
    fetchCourses,
    fetchStaffUsers,
    subscribeToAssessmentRules,
    fetchAcademicConfig,
} from '../services/dataService';
import { useAuth } from '../context/AuthContext';
import AssessmentModal from '../components/AssessmentModal';
import { useToast } from '../components/Toast';
import { PageHeader, Badge, Button, PageLoader, EmptyState, Card } from '../components/ui';

interface CourseRow {
  mountId: string;
  courseCode: string;
  courseTitle: string;
  tutorId: string;
  tutorName: string;
}

const academicYearStart = (value?: string | number | null) => String(value || '').split('/')[0];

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
      const [cfg, activeAcademicConfig, mounted, registrations, assessments, courses, staffList] = await Promise.all([
        fetchAssessmentConfig(),
        fetchAcademicConfig(),
        fetchMountedCourses(),
        fetchStudentRegistrations(user.id),
        fetchStudentAssessments(user.id),
        fetchCourses(),
        fetchStaffUsers(),
      ]);

      setConfig(cfg);

      // Build the set of already-submitted mountIds (normalize to string for comparison)
      const submitted = new Set(assessments.map(a => String(a.courseId)));
      setSubmittedIds(submitted);

      // Find registered course mount IDs (normalize to string — offering PK shape)
      const registeredMountIds = new Set(
        registrations
          .filter(r => {
            const status = (r as any).status || (r as any).registrationStatus;
            return !status || status === 'REGISTERED' || status === 'PAID';
          })
          .map(r => String(r.mountId || r.courseId))
      );

      const courseMap = new Map<string, CourseOffering>();
      for (const course of courses) {
        courseMap.set(String(course.id), course);
        courseMap.set(String(course.course.code), course);
      }
      const staffMap = new Map(staffList.map(s => [s.id, s.name]));

      // Build course rows from mounted courses filtered to student's registrations.
      // mountId is always the CourseOffering PK (set by fetchMountedCourses in
      // services/dataService.ts). We never fall back to course code here because
      // the backend gate matcher uses str(offering.id) and mixing shapes leaves
      // students locked out after submitting.
      const rows: CourseRow[] = [];
      for (const mount of mounted.raw) {
        const mountId = String(mount.mountId || '');
        if (!mountId || !registeredMountIds.has(mountId)) continue;
        if (
          academicYearStart(mount.academicYear) !== academicYearStart(activeAcademicConfig?.academicYear) ||
          String(mount.semester) !== String(activeAcademicConfig?.semester)
        ) continue;
        const offering = courseMap.get(String(mount.courseId)) || courseMap.get(String(mount.courseCode || ''));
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
        courseId: String(selectedRow.mountId),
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

  if (loading) return <PageLoader />;

  // ── Not Active ──────────────────────────────────────────────────────────────
  if (!isActive) {
    return (
      <EmptyState
        icon={<i className="fa-solid fa-lock text-2xl text-slate-400"></i>}
        title="Evaluations Not Open"
        description="Tutor evaluations are not currently open. Check back when your HOD activates the assessment period."
        className="max-w-lg mx-auto mt-20"
      />
    );
  }

  // ── Active Evaluation Period ────────────────────────────────────────────────
  const submittedCount = courseRows.filter(r => submittedIds.has(r.mountId)).length;

  return (
    <div className="space-y-6 pb-20 max-w-3xl mx-auto">
      <PageHeader
        title="Rate My Tutors"
        subtitle={
          <>
            Tutor Evaluation — Semester {config?.semester || '—'}
            {submittedCount > 0 && (
              <span className="ml-2 text-emerald-600 font-medium">
                · {submittedCount}/{courseRows.length} submitted
              </span>
            )}
          </>
        }
      />

      {/* Progress bar */}
      {courseRows.length > 0 && (
        <Card padding="sm">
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
        </Card>
      )}

      {courseRows.length === 0 ? (
        <EmptyState
          icon={<i className="fa-solid fa-clipboard-list text-4xl text-slate-300"></i>}
          title="No Evaluation Data"
          description="No evaluation data available for this period."
        />
      ) : (
        <div className="space-y-3">
          {courseRows.map(row => {
            const submitted = submittedIds.has(row.mountId);
            return (
              <Card key={row.mountId} padding="sm" className="flex items-center justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-slate-900 dark:text-white">{row.courseCode} — {row.courseTitle}</p>
                  <p className="text-sm text-slate-500 mt-0.5">
                    <i className="fa-solid fa-chalkboard-teacher mr-1.5"></i>{row.tutorName}
                  </p>
                </div>
                {submitted ? (
                  <Badge variant="success">
                    <i className="fa-solid fa-circle-check mr-1"></i> Submitted
                  </Badge>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<i className="fa-solid fa-star"></i>}
                    onClick={() => handleRateNow(row)}
                    className="whitespace-nowrap"
                  >
                    Rate Now
                  </Button>
                )}
              </Card>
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
