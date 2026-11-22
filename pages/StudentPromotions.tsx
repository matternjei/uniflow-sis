import InitialsAvatar from '../components/ui/InitialsAvatar';
import React, { useState, useEffect, useMemo } from 'react';
import { Student, AcademicStanding, UserRole, AcademicSession, PromotionCardStatus } from '../types';
import { useAuth } from '../context/AuthContext';
import { Navigate } from 'react-router-dom';
import { PageHeader, Badge, Button, Card, Modal, EmptyState, ConfirmDialog } from '../components/ui';
import BatchPromotionPanel from '../components/admin/BatchPromotionPanel';
import {
    demoteStudent,
    fetchAcademicSessions,
    fetchStudents,
    getPromotionCardStatus,
    updateStudentAcademicStanding,
    promoteStudent,
    graduateStudent,
    bulkGraduateEligibleStudents,
    checkPromotionEligibility,
    checkGraduationEligibility,
    getClearanceRecord,
    EligibilityResult
} from '../services/dataService';
import type { BulkGraduationResponse } from '../services/dataService';
import { useToast } from '../components/Toast';
import { canAccessRoleOrPermission } from '../utils/accessControl';

// Extended interface for UI logic
interface StudentWithSuggestion extends Student {
  suggestedStanding: AcademicStanding;
}

type FilterCategory = 'ALL' | 'DEMOTED' | 'WITHDRAWN' | 'DEFERRED' | 'FIRST_CLASS' | 'SECOND_UPPER' | 'SECOND_LOWER' | 'THIRD_CLASS' | 'PASS' | 'FAIL_GPA';

const StudentPromotions: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [students, setStudents] = useState<StudentWithSuggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterCategory>('ALL');
  const [eligibilityModal, setEligibilityModal] = useState<{ studentId: string; studentName: string; type: 'promote' | 'graduate'; result: EligibilityResult } | null>(null);
  const [eligibilityStudentPk, setEligibilityStudentPk] = useState<number | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<AcademicSession[]>([]);
  const [statusSessionId, setStatusSessionId] = useState('');
  const [cardStatuses, setCardStatuses] = useState<PromotionCardStatus[]>([]);
  const [statusLoading, setStatusLoading] = useState(false);
  const [expandedChecks, setExpandedChecks] = useState<Record<string, boolean>>({});
  const [bulkGraduationPreview, setBulkGraduationPreview] = useState<BulkGraduationResponse | null>(null);
  const [bulkGraduationLoading, setBulkGraduationLoading] = useState(false);
  const [bulkGraduationConfirming, setBulkGraduationConfirming] = useState(false);
  const [bulkSectionsOpen, setBulkSectionsOpen] = useState({ eligible: true, skipped: false });

  // ConfirmDialog state
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<{title: string; message: string; variant: 'danger' | 'warning' | 'info'} | null>(null);
  
  // Security Check
  if (!canAccessRoleOrPermission(user, [UserRole.ADMIN, UserRole.HOD], ['students.promote', 'students.graduate', 'students.demote', 'students.update_standing'])) {
    return <Navigate to="/" replace />;
  }
  const canPromoteStudents = canAccessRoleOrPermission(user, [UserRole.ADMIN, UserRole.HOD], ['students.promote']);
  const canGraduateStudents = canAccessRoleOrPermission(user, [UserRole.ADMIN, UserRole.HOD], ['students.graduate']);
  const canDemoteStudents = canAccessRoleOrPermission(user, [UserRole.ADMIN], ['students.demote']);
  const canUpdateStanding = canAccessRoleOrPermission(user, [UserRole.ADMIN, UserRole.HOD], ['students.update_standing']);

  const isAlumniRecord = (student: Student) =>
    student.status === 'Alumni' || student.academicStanding === AcademicStanding.GRADUATED;

  // --- LOGIC FROM PDF RULES ---
  const calculateSuggestedStanding = (student: Student): AcademicStanding => {
    if (isAlumniRecord(student)) return AcademicStanding.GRADUATED;
    if (student.isDeferred) return AcademicStanding.DEFERRED;
    if (student.attendanceDaysMissed >= 21) return AcademicStanding.BARRED_EXAM;
    if (student.cgpa <= 1.0 || student.failedCoursesCount > 3) return AcademicStanding.WITHDRAWN;
    // Second repeat triggers withdrawal (repeatCount tracks prior repeats)
    if ((student.repeatCount ?? 0) >= 1 && (student.cgpa < 1.5 || student.failedCoursesCount === 3)) return AcademicStanding.WITHDRAWN;
    if (student.cgpa < 1.5 || student.failedCoursesCount === 3) return AcademicStanding.REPEAT;
    return AcademicStanding.GOOD_STANDING;
  };

  const getDegreeClassification = (cgpa: number) => {
    if (cgpa >= 3.6) return 'FIRST_CLASS';
    if (cgpa >= 3.0) return 'SECOND_UPPER';
    if (cgpa >= 2.5) return 'SECOND_LOWER';
    if (cgpa >= 2.0) return 'THIRD_CLASS';
    if (cgpa >= 1.0) return 'PASS';
    return 'FAIL_GPA';
  };

  const loadStudents = async () => {
      setLoading(true);
      try {
          const [fetchedStudents, fetchedSessions] = await Promise.all([
              fetchStudents(),
              fetchAcademicSessions(),
          ]);
          let processedStudents: StudentWithSuggestion[];
          processedStudents = fetchedStudents.map((u: any) => {
              const studentData = {
                  ...u,
                  studentId: u.studentId || u.id,
                  gpa: u.gpa || 0.0,
                  cgpa: u.cgpa || 0.0,
                  creditsEarned: u.creditsEarned || 0,
                  status: u.status || 'Active',
                  academicStanding: u.academicStanding || AcademicStanding.GOOD_STANDING,
                  attendanceDaysMissed: u.attendanceDaysMissed || 0,
                  failedCoursesCount: u.failedCoursesCount || 0,
                  isDeferred: !!u.isDeferred
              } as Student;
              return { ...studentData, suggestedStanding: calculateSuggestedStanding(studentData) };
          });
          setStudents(processedStudents);
          setSessions(fetchedSessions);
          if (!statusSessionId && fetchedSessions[0]?.id) {
              setStatusSessionId(String(fetchedSessions[0].id));
          }
      } catch (error) {
          console.error('Failed to load students:', error);
      } finally {
          setLoading(false);
      }
  };

  useEffect(() => {
    loadStudents();
  }, []);

  const refreshCardStatuses = async (sessionId = statusSessionId) => {
      if (!sessionId) return;
      setStatusLoading(true);
      try {
          const response = await getPromotionCardStatus(sessionId);
          setCardStatuses(response.students);
      } catch (error) {
          console.error('Failed to load promotion card status:', error);
          showToast(error instanceof Error ? error.message : 'Failed to load card status.', 'error');
      } finally {
          setStatusLoading(false);
      }
  };

  useEffect(() => {
      refreshCardStatuses(statusSessionId);
  }, [statusSessionId]);

  const cardStatusByStudentId = useMemo(() => {
      return new Map(cardStatuses.map((status) => [status.studentId, status]));
  }, [cardStatuses]);

  const handleAction = (studentId: string, newStatus: AcademicStanding, reason: string) => {
    setPendingAction(() => async () => {
      setSavingId(studentId);
      try {
        await updateStudentAcademicStanding(studentId, newStatus);
        setStudents(prev => prev.map(s => s.id === studentId ? {
            ...s,
            academicStanding: newStatus,
            isDeferred: newStatus === AcademicStanding.DEFERRED ? true : (newStatus === AcademicStanding.GOOD_STANDING ? false : s.isDeferred)
        } : s));
        await refreshCardStatuses();
      } catch (err) {
        console.error('Failed to update standing:', err);
        showToast('Failed to save. Please try again.', 'error');
      } finally {
        setSavingId(null);
      }
    });
    setConfirmConfig({ title: 'Change Academic Standing', message: `Change status to ${newStatus}? Reason: ${reason}`, variant: 'warning' });
  };

  const handleRejoin = (studentId: string) => {
    setPendingAction(() => async () => {
      setSavingId(studentId);
      try {
          await updateStudentAcademicStanding(studentId, AcademicStanding.GOOD_STANDING);
          setStudents(prev => prev.map(s => s.id === studentId ? {
              ...s,
              academicStanding: AcademicStanding.GOOD_STANDING,
              isDeferred: false,
              status: 'Active' as const
          } : s));
          await refreshCardStatuses();
      } catch (err) {
          console.error('Failed to restore standing:', err);
          showToast('Failed to save. Please try again.', 'error');
      } finally {
          setSavingId(null);
      }
    });
    setConfirmConfig({ title: 'Restore Standing', message: 'Student reported later? Restore to Good Standing?', variant: 'info' });
  };

  const handleCheckEligibility = async (student: StudentWithSuggestion, type: 'promote' | 'graduate') => {
      const cardStatus = cardStatusByStudentId.get(student.studentId);
      setCheckingId(student.id);
      try {
          const result = type === 'promote'
              ? await checkPromotionEligibility(student.id, student, statusSessionId)
              : await checkGraduationEligibility(student.id, student);
          setEligibilityStudentPk(cardStatus?.studentPk ?? null);
          setEligibilityModal({ studentId: student.id, studentName: student.name, type, result });
      } catch (err: unknown) {
          showToast(err instanceof Error ? err.message : 'Failed to check eligibility.', 'error');
      } finally {
          setCheckingId(null);
      }
  };

  const handleConfirmAction = async () => {
      if (!eligibilityModal) return;
      if (!eligibilityModal.result.eligible) return;
      setSavingId(eligibilityModal.studentId);
      try {
          if (eligibilityModal.type === 'promote') {
              await promoteStudent(eligibilityModal.studentId, statusSessionId);
              setStudents(prev => prev.map(s => s.id === eligibilityModal.studentId
                  ? { ...s, level: (s.level ?? 100) + 100 }
                  : s));
          } else {
              // P5-T1: Clearance gate — student must be fully cleared before graduating
              const clearance = await getClearanceRecord(eligibilityModal.studentId);
              if (!clearance) {
                  showToast('Clearance has not been initiated for this student. Please initiate clearance first.', 'warning');
                  setSavingId(null);
                  return;
              }
              if (!clearance.isFullyCleared) {
                  const blocked = clearance.items
                      .filter(i => i.status !== 'CLEARED')
                      .map(i => i.office)
                      .join(', ');
                  showToast(`Student has outstanding clearance items: ${blocked}. Resolve before graduation.`, 'warning');
                  setSavingId(null);
                  return;
              }
              await graduateStudent(String(eligibilityStudentPk ?? eligibilityModal.studentId));
              setStudents(prev => prev.map(s => s.id === eligibilityModal.studentId
                  ? { ...s, status: 'Alumni', academicStanding: AcademicStanding.GRADUATED }
                  : s));
          }
          setEligibilityModal(null);
          setEligibilityStudentPk(null);
          await refreshCardStatuses();
      } catch (err: unknown) {
          showToast(err instanceof Error ? err.message : 'Action failed. Please try again.', 'error');
      } finally {
          setSavingId(null);
      }
  };

  const handleBulkGraduationPreview = async () => {
      if (!statusSessionId) {
          showToast('Select an academic session before running bulk graduation.', 'warning');
          return;
      }
      setBulkGraduationPreview(null);
      setBulkGraduationLoading(true);
      setBulkSectionsOpen({ eligible: true, skipped: false });
      try {
          const preview = await bulkGraduateEligibleStudents({
              academicSessionId: statusSessionId,
              dryRun: true,
          });
          setBulkGraduationPreview(preview);
      } catch (err: unknown) {
          showToast(err instanceof Error ? err.message : 'Failed to check graduation eligibility.', 'error');
      } finally {
          setBulkGraduationLoading(false);
      }
  };

  const handleBulkGraduationConfirm = async () => {
      if (!bulkGraduationPreview || !statusSessionId || bulkGraduationPreview.eligibleCount === 0) return;
      setBulkGraduationConfirming(true);
      try {
          const result = await bulkGraduateEligibleStudents({
              academicSessionId: statusSessionId,
              dryRun: false,
              previewStudentIds: bulkGraduationPreview.eligible.map((student) => student.studentPk),
          });
          const delta = Math.max(0, result.previewEligibleCount - result.graduatedCount);
          showToast(
              delta > 0
                  ? `Graduated ${result.graduatedCount} student(s). ${delta} student(s) were skipped after rechecking eligibility.`
                  : `Graduated ${result.graduatedCount} student(s).`,
              delta > 0 ? 'info' : 'success',
          );
          setBulkGraduationPreview(null);
          await Promise.all([loadStudents(), refreshCardStatuses()]);
      } catch (err: unknown) {
          showToast(err instanceof Error ? err.message : 'Graduation failed. No students were graduated. Please try again.', 'error');
      } finally {
          setBulkGraduationConfirming(false);
      }
  };

  const handleDemoteYear = (student: StudentWithSuggestion) => {
    const status = cardStatusByStudentId.get(student.studentId);
    setPendingAction(() => async () => {
      setSavingId(student.id);
      try {
        await demoteStudent(student.studentId);
        setStudents(prev => prev.map(s => s.id === student.id ? {
            ...s,
            level: Math.max(100, (s.level ?? 100) - 100),
        } : s));
        await refreshCardStatuses();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to demote student.', 'error');
      } finally {
        setSavingId(null);
      }
    });
    setConfirmConfig({
      title: 'Demote Programme Year',
      message: status?.actions.demoteYearLabel || 'Demote this student to the previous programme year?',
      variant: 'warning',
    });
  };

  // --- FILTER LOGIC ---
  const getFilteredStudents = () => {
    let result = students.filter(s => !isAlumniRecord(s));

    // 1. Apply Category Filter
    if (activeFilter !== 'ALL') {
        result = result.filter(s => {
            switch (activeFilter) {
                case 'DEMOTED': return s.academicStanding === AcademicStanding.REPEAT;
                case 'WITHDRAWN': return s.academicStanding === AcademicStanding.WITHDRAWN;
                case 'DEFERRED': return s.academicStanding === AcademicStanding.DEFERRED;
                case 'FIRST_CLASS': return getDegreeClassification(s.cgpa) === 'FIRST_CLASS';
                case 'SECOND_UPPER': return getDegreeClassification(s.cgpa) === 'SECOND_UPPER';
                case 'SECOND_LOWER': return getDegreeClassification(s.cgpa) === 'SECOND_LOWER';
                case 'THIRD_CLASS': return getDegreeClassification(s.cgpa) === 'THIRD_CLASS';
                case 'PASS': return getDegreeClassification(s.cgpa) === 'PASS';
                case 'FAIL_GPA': return s.cgpa < 1.0; 
                default: return true;
            }
        });
    }

    // 2. Apply Search
    if (searchTerm) {
        const lowerTerm = searchTerm.toLowerCase();
        result = result.filter(s => 
            s.name.toLowerCase().includes(lowerTerm) || 
            s.studentId.toLowerCase().includes(lowerTerm)
        );
    }

    return result;
  };

  const filteredStudents = getFilteredStudents();

  // --- STATISTICS FOR BADGES ---
  const promotionStudents = students.filter(s => !isAlumniRecord(s));
  const counts = {
      demoted: promotionStudents.filter(s => s.academicStanding === AcademicStanding.REPEAT).length,
      withdrawn: promotionStudents.filter(s => s.academicStanding === AcademicStanding.WITHDRAWN).length,
      deferred: promotionStudents.filter(s => s.academicStanding === AcademicStanding.DEFERRED).length,
      firstClass: promotionStudents.filter(s => getDegreeClassification(s.cgpa) === 'FIRST_CLASS').length,
      secondUpper: promotionStudents.filter(s => getDegreeClassification(s.cgpa) === 'SECOND_UPPER').length,
      secondLower: promotionStudents.filter(s => getDegreeClassification(s.cgpa) === 'SECOND_LOWER').length,
      thirdClass: promotionStudents.filter(s => getDegreeClassification(s.cgpa) === 'THIRD_CLASS').length,
  };

  const getStatusBadgeVariant = (status: AcademicStanding): 'success' | 'warning' | 'danger' | 'info' | 'neutral' => {
    switch (status) {
        case AcademicStanding.GOOD_STANDING: return 'success';
        case AcademicStanding.REPEAT: return 'warning';
        case AcademicStanding.WITHDRAWN: return 'danger';
        case AcademicStanding.BARRED_EXAM: return 'warning';
        case AcademicStanding.DEFERRED: return 'info';
        case AcademicStanding.GRADUATED: return 'success';
        default: return 'neutral';
    }
  };

  const FilterButton = ({ label, count, category, colorClass }: { label: string, count: number, category: FilterCategory, colorClass: string }) => (
      <button
          onClick={() => setActiveFilter(activeFilter === category ? 'ALL' : category)}
          className={`flex flex-col items-center justify-center p-3 rounded-xl border transition-all min-w-[100px] ${
              activeFilter === category 
              ? `bg-white dark:bg-slate-700 border-current shadow-md ring-1 ring-offset-1 ${colorClass.replace('bg-', 'text-').replace('text-', 'ring-')}`
              : 'bg-white dark:bg-slate-800 border-slate-100 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
          }`}
      >
          <span className={`text-2xl font-bold ${activeFilter === category ? colorClass.split(' ')[1] : 'text-slate-900 dark:text-white'}`}>
              {count}
          </span>
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">
              {label}
          </span>
      </button>
  );

  const BulkGraduationTable = ({
      rows,
      showReason = false,
  }: {
      rows: BulkGraduationResponse['eligible'];
      showReason?: boolean;
  }) => (
      <div className="max-h-72 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
          <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-xs uppercase text-slate-500">
                  <tr>
                      <th className="px-3 py-2 font-semibold">Student ID</th>
                      <th className="px-3 py-2 font-semibold">Name</th>
                      <th className="px-3 py-2 font-semibold">Programme</th>
                      {showReason && <th className="px-3 py-2 font-semibold">Reason</th>}
                  </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.length === 0 ? (
                      <tr>
                          <td className="px-3 py-4 text-slate-500" colSpan={showReason ? 4 : 3}>No students in this group.</td>
                      </tr>
                  ) : rows.map((row) => (
                      <tr key={`${row.studentPk}-${row.studentId}`}>
                          <td className="px-3 py-2 font-medium text-slate-900 dark:text-white">{row.studentId}</td>
                          <td className="px-3 py-2 text-slate-700 dark:text-slate-200">{row.name}</td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{row.programme || '-'}</td>
                          {showReason && <td className="px-3 py-2 text-amber-700 dark:text-amber-300">{row.reason || '-'}</td>}
                      </tr>
                  ))}
              </tbody>
          </table>
      </div>
  );

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] animate-fade-in">
      <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
      <p className="text-slate-500 font-medium">Loading student records...</p>
    </div>
  );

  return (
    <div className="space-y-6">

      {/* ELIGIBILITY MODAL */}
      <Modal
        isOpen={!!eligibilityModal}
        onClose={() => setEligibilityModal(null)}
        title={eligibilityModal ? (eligibilityModal.type === 'graduate' ? 'Graduation Check' : 'Promotion Check') : ''}
        size="md"
        footer={eligibilityModal ? (
          <>
            <Button variant="secondary" onClick={() => setEligibilityModal(null)}>Cancel</Button>
            <Button
              variant={eligibilityModal.type === 'graduate' ? 'primary' : 'primary'}
              onClick={handleConfirmAction}
              disabled={!eligibilityModal.result.eligible || savingId === eligibilityModal.studentId}
              loading={savingId === eligibilityModal.studentId}
              icon={eligibilityModal.result.eligible
                ? `fa-solid ${eligibilityModal.type === 'graduate' ? 'fa-graduation-cap' : 'fa-arrow-up'}`
                : 'fa-solid fa-lock'}
              className={eligibilityModal.type === 'graduate' ? 'bg-emerald-600 hover:bg-emerald-700' : ''}
            >
              {savingId === eligibilityModal.studentId
                ? 'Processing...'
                : eligibilityModal.result.eligible
                  ? `Confirm ${eligibilityModal.type === 'graduate' ? 'Graduation' : 'Promotion'}`
                  : 'Not Eligible'}
            </Button>
          </>
        ) : undefined}
      >
        {eligibilityModal && (
          <>
            <p className="text-sm text-slate-500 mb-4">{eligibilityModal.studentName}</p>
            <div className="space-y-2">
              {(eligibilityModal.result.checks ?? []).map((check, i) => (
                <div key={i} className={`flex items-start gap-3 p-2.5 rounded-lg text-sm ${check.passed ? 'bg-emerald-50 dark:bg-emerald-900/20' : 'bg-red-50 dark:bg-red-900/20'}`}>
                  <i className={`fa-solid mt-0.5 shrink-0 ${check.passed ? 'fa-circle-check text-emerald-600' : 'fa-circle-xmark text-red-500'}`}></i>
                  <div>
                    <p className={`font-semibold ${check.passed ? 'text-emerald-800 dark:text-emerald-300' : 'text-red-700 dark:text-red-400'}`}>{check.label}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{check.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Modal>

      <Modal
        isOpen={bulkGraduationLoading || !!bulkGraduationPreview}
        onClose={() => {
          if (!bulkGraduationConfirming) setBulkGraduationPreview(null);
        }}
        title="Bulk Graduation Preview"
        size="full"
        footer={bulkGraduationPreview ? (
          <>
            <Button variant="secondary" onClick={() => setBulkGraduationPreview(null)} disabled={bulkGraduationConfirming}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleBulkGraduationConfirm}
              disabled={bulkGraduationPreview.eligibleCount === 0 || bulkGraduationConfirming}
              loading={bulkGraduationConfirming}
              icon="fa-solid fa-graduation-cap"
              className="bg-emerald-600 hover:bg-emerald-700"
            >
              {bulkGraduationConfirming ? 'Graduating students...' : `Confirm Graduation (${bulkGraduationPreview.eligibleCount})`}
            </Button>
          </>
        ) : undefined}
      >
        {bulkGraduationLoading && !bulkGraduationPreview ? (
          <div className="flex items-center gap-3 py-10 text-slate-600 dark:text-slate-300">
            <div className="w-8 h-8 border-4 border-emerald-100 border-t-emerald-600 rounded-full animate-spin"></div>
            <span className="font-medium">Checking graduation eligibility...</span>
          </div>
        ) : bulkGraduationPreview ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/20 p-4">
                <p className="text-xs font-bold uppercase text-emerald-700 dark:text-emerald-300">Eligible</p>
                <p className="mt-1 text-3xl font-bold text-emerald-800 dark:text-emerald-200">{bulkGraduationPreview.eligibleCount}</p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/20 p-4">
                <p className="text-xs font-bold uppercase text-amber-700 dark:text-amber-300">Skipped</p>
                <p className="mt-1 text-3xl font-bold text-amber-800 dark:text-amber-200">{bulkGraduationPreview.skippedCount}</p>
              </div>
            </div>

            {bulkGraduationPreview.eligibleCount === 0 && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/50 p-3 text-sm text-slate-600 dark:text-slate-300">
                No students are eligible for graduation in this session.
              </div>
            )}

            <div className="space-y-3">
              <section className="rounded-lg border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setBulkSectionsOpen((prev) => ({ ...prev, eligible: !prev.eligible }))}
                  className="flex w-full items-center justify-between px-4 py-3 text-left font-semibold text-slate-800 dark:text-slate-100"
                >
                  <span>Eligible Students ({bulkGraduationPreview.eligibleCount})</span>
                  <i className={`fa-solid fa-chevron-${bulkSectionsOpen.eligible ? 'up' : 'down'} text-slate-400`}></i>
                </button>
                {bulkSectionsOpen.eligible && (
                  <div className="px-4 pb-4">
                    <BulkGraduationTable rows={bulkGraduationPreview.eligible} />
                  </div>
                )}
              </section>

              <section className="rounded-lg border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setBulkSectionsOpen((prev) => ({ ...prev, skipped: !prev.skipped }))}
                  className="flex w-full items-center justify-between px-4 py-3 text-left font-semibold text-slate-800 dark:text-slate-100"
                >
                  <span>Skipped Students ({bulkGraduationPreview.skippedCount})</span>
                  <i className={`fa-solid fa-chevron-${bulkSectionsOpen.skipped ? 'up' : 'down'} text-slate-400`}></i>
                </button>
                {bulkSectionsOpen.skipped && (
                  <div className="px-4 pb-4">
                    <BulkGraduationTable rows={bulkGraduationPreview.skipped} showReason />
                  </div>
                )}
              </section>
            </div>
          </div>
        ) : null}
      </Modal>

      <PageHeader
        title="Promotions & Demotions"
        subtitle="Manage academic standing and view degree classifications."
        icon="fa-solid fa-ranking-star"
        actions={
          <Button variant="outline" icon="fa-solid fa-print" onClick={() => window.print()}>
            Print List
          </Button>
        }
      />

      {canPromoteStudents && (
        <BatchPromotionPanel sessionId={statusSessionId} onSessionChange={setStatusSessionId} />
      )}

      {canGraduateStudents && (
        <Card padding="md" className="border-l-4 border-emerald-500">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Bulk Graduation</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Preview all eligible students in the selected session, then graduate them in one confirmed action.
              </p>
            </div>
            <Button
              variant="primary"
              icon="fa-solid fa-graduation-cap"
              onClick={handleBulkGraduationPreview}
              disabled={!statusSessionId || bulkGraduationLoading}
              loading={bulkGraduationLoading}
              className="bg-emerald-600 hover:bg-emerald-700"
            >
              Graduate All Eligible
            </Button>
          </div>
        </Card>
      )}

      {statusLoading && (
        <Card padding="sm">
          <p className="text-sm text-slate-500">Refreshing individual promotion status...</p>
        </Card>
      )}

      {/* SMART FILTER DASHBOARD */}
      <div className="space-y-2">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider ml-1">Quick Populate Lists</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
            <FilterButton label="Demoted" count={counts.demoted} category="DEMOTED" colorClass="bg-amber-100 text-amber-600" />
            <FilterButton label="Withdrawn" count={counts.withdrawn} category="WITHDRAWN" colorClass="bg-red-100 text-red-600" />
            <FilterButton label="Deferred" count={counts.deferred} category="DEFERRED" colorClass="bg-blue-100 text-blue-600" />
            
            <div className="hidden lg:block w-px bg-slate-200 dark:bg-slate-700 mx-2"></div>
            
            <FilterButton label="1st Class" count={counts.firstClass} category="FIRST_CLASS" colorClass="bg-emerald-100 text-emerald-600" />
            <FilterButton label="2nd Upper" count={counts.secondUpper} category="SECOND_UPPER" colorClass="bg-teal-100 text-teal-600" />
            <FilterButton label="2nd Lower" count={counts.secondLower} category="SECOND_LOWER" colorClass="bg-cyan-100 text-cyan-600" />
            <FilterButton label="3rd Class" count={counts.thirdClass} category="THIRD_CLASS" colorClass="bg-indigo-100 text-indigo-600" />
          </div>
      </div>

      {/* SEARCH AND RESULTS */}
      <Card padding="sm">
         <div className="flex items-center gap-4">
            <div className="relative flex-1">
                <i className="fa-solid fa-magnifying-glass absolute left-3 top-3 text-slate-400"></i>
                <input
                type="text"
                placeholder="Search within this list..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
            </div>
            {activeFilter !== 'ALL' && (
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setActiveFilter('ALL')}
                >
                    Clear Filter
                </Button>
            )}
         </div>
      </Card>

      <div className="grid grid-cols-1 gap-6">
         {filteredStudents.length === 0 ? (
             <Card>
               <EmptyState
                 icon="fa-solid fa-users-slash"
                 title="No Students Found"
                 description="No students found matching the selected criteria."
               />
             </Card>
         ) : (
            filteredStudents.map((student) => {
                const suggested = student.suggestedStanding;
                const isMatch = suggested === student.academicStanding;
                const degreeClass = getDegreeClassification(student.cgpa);
                const cardStatus = cardStatusByStudentId.get(student.studentId);
                const statusChecks = cardStatus?.checks ?? [];
                const topBlockers = cardStatus?.blockers?.slice(0, 3) ?? [];
                
                return (
                    <Card key={student.id} padding="none" className="overflow-hidden flex flex-col md:flex-row">
                        {/* Student Info */}
                        <div className="p-6 flex-1 border-b md:border-b-0 md:border-r border-slate-100 dark:border-slate-700">
                            <div className="flex items-start justify-between">
                                <div className="flex items-center gap-4">
                                    <InitialsAvatar src={student.avatarUrl} name={student.name} className="w-16 h-16 rounded-full bg-slate-200 object-cover" />
                                    <div>
                                        <h3 className="text-lg font-bold text-slate-900 dark:text-white">{student.name}</h3>
                                        <p className="text-sm text-slate-500">{student.studentId} • {student.department || 'Nursing'}</p>
                                        <div className="mt-2 flex gap-2 flex-wrap">
                                            <Badge variant={getStatusBadgeVariant(student.academicStanding)}>
                                                {student.academicStanding.replace('_', ' ')}
                                            </Badge>
                                            <Badge variant="neutral">
                                                {degreeClass.replace('_', ' ')}
                                            </Badge>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            
                            {/* Metrics */}
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-6">
                                <div className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
                                    <p className="text-xs text-slate-500 uppercase font-bold">CGPA</p>
                                    <p className={`text-xl font-bold ${student.cgpa < 1.5 ? 'text-red-500' : 'text-slate-900 dark:text-white'}`}>
                                        {student.cgpa.toFixed(2)}
                                    </p>
                                </div>
                                <div className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
                                    <p className="text-xs text-slate-500 uppercase font-bold">Absence</p>
                                    <p className={`text-xl font-bold ${student.attendanceDaysMissed >= 21 ? 'text-red-500' : 'text-slate-900 dark:text-white'}`}>
                                        {student.attendanceDaysMissed} <span className="text-xs font-normal text-slate-400">Days</span>
                                    </p>
                                </div>
                                <div className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
                                    <p className="text-xs text-slate-500 uppercase font-bold">Failed Courses</p>
                                    <p className={`text-xl font-bold ${student.failedCoursesCount >= 3 ? 'text-red-500' : 'text-slate-900 dark:text-white'}`}>
                                        {student.failedCoursesCount}
                                    </p>
                                </div>
                                <div className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg">
                                    <p className="text-xs text-slate-500 uppercase font-bold">Programme Year</p>
                                    <p className="text-xl font-bold text-slate-900 dark:text-white">
                                        {cardStatus?.currentYear ?? Math.max(1, Math.round((student.level ?? 100) / 100))}
                                        <span className="text-xs font-normal text-slate-400">
                                            /{cardStatus?.programmeDurationYears ?? '-'}
                                        </span>
                                    </p>
                                </div>
                            </div>

                            <div className="mt-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 p-3">
                                <div className="flex items-start justify-between gap-3">
                                    <div>
                                        <p className="text-xs text-slate-500 uppercase font-bold">Current Status</p>
                                        <p className="font-semibold text-slate-900 dark:text-white">
                                            {cardStatus?.statusLabel ?? 'Status unavailable'}
                                        </p>
                                    </div>
                                    {cardStatus && (
                                        <Badge variant={cardStatus.actions.canPromote || cardStatus.actions.canGraduate ? 'success' : 'warning'}>
                                            {cardStatus.primaryAction.replace(/_/g, ' ')}
                                        </Badge>
                                    )}
                                </div>
                                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                                    {cardStatus?.reason ?? 'Select an evaluation session to load current eligibility.'}
                                </p>
                                {topBlockers.length > 0 && (
                                    <ul className="mt-2 space-y-1 text-xs text-red-600 dark:text-red-300">
                                        {topBlockers.map((blocker) => (
                                            <li key={blocker} className="flex gap-2">
                                                <i className="fa-solid fa-circle-exclamation mt-0.5"></i>
                                                <span>{blocker}</span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                                {cardStatus?.carryForwardCourseCodes?.length ? (
                                    <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                                        Carry-forward: {cardStatus.carryForwardCourseCodes.join(', ')}
                                    </p>
                                ) : null}
                                {statusChecks.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => setExpandedChecks((prev) => ({ ...prev, [student.studentId]: !prev[student.studentId] }))}
                                        className="mt-3 text-xs font-semibold text-brand-700 dark:text-brand-300"
                                    >
                                        {expandedChecks[student.studentId] ? 'Hide details' : 'View details'}
                                    </button>
                                )}
                                {expandedChecks[student.studentId] && (
                                    <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2">
                                        {statusChecks.map((check) => (
                                            <div key={`${check.code}-${check.label}`} className={`rounded-md p-2 text-xs border ${check.passed ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/20' : 'border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/20'}`}>
                                                <div className={`font-semibold ${check.passed ? 'text-emerald-800 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}`}>
                                                    <i className={`fa-solid ${check.passed ? 'fa-circle-check' : 'fa-circle-xmark'} mr-1`}></i>
                                                    {check.label}
                                                </div>
                                                <p className="mt-1 text-slate-600 dark:text-slate-300">{check.detail}</p>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Actions Panel */}
                        <div className="p-6 w-full md:w-80 bg-slate-50 dark:bg-slate-900/30 flex flex-col justify-center space-y-3">
                            <h4 className="text-sm font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wide mb-2">Actions</h4>
                            
                            {/* Status Mismatch Alert */}
                            {!isMatch && (
                                <div className="mb-2 p-3 bg-white dark:bg-slate-800 border-l-4 border-amber-500 rounded shadow-sm text-xs">
                                    <p className="font-bold text-amber-600">Rule Triggered:</p>
                                    {suggested === AcademicStanding.BARRED_EXAM && "Missed 21+ days. Bar from exams."}
                                    {suggested === AcademicStanding.REPEAT && "CGPA < 1.5 or 3 fails. Repeat/Demote."}
                                    {suggested === AcademicStanding.WITHDRAWN && "CGPA <= 1.0 or >3 fails. Withdraw."}
                                    
                                    {canUpdateStanding && <Button
                                        variant="outline"
                                        size="sm"
                                        fullWidth
                                        onClick={() => handleAction(student.id, suggested, 'Auto-detected rule violation')}
                                        disabled={savingId === student.id}
                                        className="mt-2 bg-amber-100 text-amber-700 hover:bg-amber-200 border-amber-200"
                                    >
                                        Apply {suggested.replace('_', ' ')}
                                    </Button>}
                                </div>
                            )}

                            {cardStatus && !cardStatus.actions.canPromote && !cardStatus.actions.canGraduate && (
                                <div className="rounded-md border border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/20 p-3 text-xs text-amber-800 dark:text-amber-200">
                                    {cardStatus.primaryAction === 'GRADUATE' && cardStatus.actions.graduateReason
                                        ? cardStatus.actions.graduateReason
                                        : cardStatus.primaryAction === 'PROMOTE' && cardStatus.actions.promoteReason
                                          ? cardStatus.actions.promoteReason
                                          : cardStatus.reason}
                                </div>
                            )}

                            {canGraduateStudents && cardStatus?.actions.canGraduate ? (
                                <Button
                                    variant="primary"
                                    fullWidth
                                    onClick={() => handleCheckEligibility(student, 'graduate')}
                                    disabled={savingId === student.id || checkingId === student.id}
                                    loading={checkingId === student.id}
                                    icon="fa-solid fa-graduation-cap"
                                    className="bg-emerald-600 hover:bg-emerald-700"
                                >
                                    {checkingId === student.id ? 'Checking...' : cardStatus.actions.graduateLabel}
                                </Button>
                            ) : cardStatus?.actions.canPromote ? (
                                canPromoteStudents ? <Button
                                    variant="primary"
                                    fullWidth
                                    onClick={() => handleCheckEligibility(student, 'promote')}
                                    disabled={savingId === student.id || checkingId === student.id}
                                    loading={checkingId === student.id}
                                    icon="fa-solid fa-arrow-up"
                                >
                                    {checkingId === student.id ? 'Checking...' : cardStatus.actions.promoteLabel}
                                </Button> : (
                                    <Button
                                        variant="secondary"
                                        fullWidth
                                        disabled
                                        icon="fa-solid fa-lock"
                                    >
                                        Promotion unavailable
                                    </Button>
                                )
                            ) : (
                                <Button
                                    variant="secondary"
                                    fullWidth
                                    disabled
                                    icon="fa-solid fa-lock"
                                    title={cardStatus?.actions.promoteReason || cardStatus?.actions.graduateReason || cardStatus?.reason}
                                >
                                    {cardStatus?.primaryAction === 'BLOCKED' ? 'Promotion Unavailable' : cardStatus?.statusLabel ?? 'Status Unavailable'}
                                </Button>
                            )}

                            {canUpdateStanding && <div className="grid grid-cols-2 gap-2">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleAction(student.id, AcademicStanding.REPEAT, 'Set Repeat')}
                                    disabled={savingId === student.id || cardStatus?.actions.canSetRepeat === false}
                                    loading={savingId === student.id}
                                >
                                    Set Repeat
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleAction(student.id, AcademicStanding.WITHDRAWN, 'Manual Withdrawal')}
                                    disabled={savingId === student.id}
                                    className="text-red-600 hover:text-red-700"
                                >
                                    Withdraw
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleAction(student.id, AcademicStanding.DEFERRED, 'Student Request')}
                                    disabled={savingId === student.id}
                                    className="text-blue-600 hover:text-blue-700"
                                >
                                    Defer
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleRejoin(student.id)}
                                    disabled={savingId === student.id}
                                    className="text-emerald-600 hover:text-emerald-700"
                                >
                                    Rejoin
                                </Button>
                            </div>}
                            {canDemoteStudents && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    fullWidth
                                    onClick={() => handleDemoteYear(student)}
                                    disabled={savingId === student.id || cardStatus?.actions.canDemoteYear === false}
                                    title={cardStatus?.actions.demoteYearReason}
                                >
                                    {cardStatus?.actions.demoteYearLabel ?? 'Demote Year'}
                                </Button>
                            )}
                            {cardStatus?.actions.canDemoteYear === false && canDemoteStudents && (
                                <p className="text-xs text-slate-500">{cardStatus.actions.demoteYearReason}</p>
                            )}
                        </div>
                    </Card>
                );
            })
         )}
      </div>
      <ConfirmDialog
        isOpen={!!confirmConfig}
        onConfirm={() => { pendingAction?.(); setPendingAction(null); setConfirmConfig(null); }}
        onCancel={() => { setPendingAction(null); setConfirmConfig(null); }}
        title={confirmConfig?.title || ''}
        message={confirmConfig?.message || ''}
        variant={confirmConfig?.variant || 'warning'}
        confirmLabel="Confirm"
      />
    </div>
  );
};

export default StudentPromotions;
