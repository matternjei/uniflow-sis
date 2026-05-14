import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import UnsavedChangesModal from '../components/UnsavedChangesModal';
import { useAuth } from '../context/AuthContext';
import { UserRole, ResultStatus, AcademicResult, Student, CourseOffering, RegistrationType, AcademicStanding, AuditAction, RegistrationStatus, AssessmentComponent, CourseConfig } from '../types';
import { logAudit } from '../services/auditService';
import {
    fetchStudents,
    fetchCourseResults,
    bulkUploadResults,
    getAssessmentComponents,
    saveAssessmentComponents,
    fetchActiveCoursesForEntry,
    fetchCourseConfig,
    saveCourseConfig,
    fetchCourseRegistrations,
    updateStudentGPA,
    SystemIntegrity,
    clearReturnReasonForResults,
    calculateOsceTotal,
    validateComponentWeights,
    DEFAULT_ASSESSMENT_COMPONENTS,
} from '../services/dataService';
import { generateSignedTemplate, parseSecureCSV } from '../services/csvService';
import { useLocation } from 'react-router-dom';
import { useToast } from '../components/Toast';
import { PageHeader, Badge, Button, Card, Modal, EmptyState, ConfirmDialog } from '../components/ui';
import { canEditAssessmentMaxScores, releaseDialogCopy } from '../utils/workflowGuards';

interface EnrolledStudentMetadata {
    studentId: string;
    student?: number;
    studentName?: string;
    studentIdNumber?: string;
    registrationType: RegistrationType;
    registrationStatus: RegistrationStatus;
}

const ResultsEntry: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const { showToast } = useToast();
  const csvInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Data State
  const [courseList, setCourseList] = useState<CourseOffering[]>([]);
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [enrolledStudentData, setEnrolledStudentData] = useState<EnrolledStudentMetadata[]>([]);
  const [results, setResults] = useState<AcademicResult[]>([]);
  // UI States
  const [selectedBulkCourseId, setSelectedBulkCourseId] = useState<string>('');
  const selectedCourseObjRef = useRef<CourseOffering | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  
  // Validation UI State
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [showErrorModal, setShowErrorModal] = useState(false);
  
  // Searchable Select State
  const [courseSearchTerm, setCourseSearchTerm] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  // Confirm Dialog State
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<{title: string; message: string; variant: 'danger' | 'warning' | 'info'} | null>(null);

  // OSCE Import State
  const [osceImporting, setOsceImporting] = useState(false);
  const [oscePreview, setOscePreview] = useState<{ studentId: string; studentName: string; osceTotal: number | null }[]>([]);
  const [showOsceModal, setShowOsceModal] = useState(false);

  // Assessment Components (P3-T1)
  const [assessmentComponents, setAssessmentComponents] = useState<AssessmentComponent[]>(DEFAULT_ASSESSMENT_COMPONENTS);
  const [showScoringConfig, setShowScoringConfig] = useState(false);
  const [editingComponents, setEditingComponents] = useState<AssessmentComponent[]>(DEFAULT_ASSESSMENT_COMPONENTS);
  const [compConfigSaving, setCompConfigSaving] = useState(false);
  const [compWeightError, setCompWeightError] = useState<string | null>(null);

  // Unsaved changes tracking
  const [isDirty, setIsDirty] = useState(false);
  const originalResultsRef = useRef<string>('');

  // Configuration for Max Scores
  const [courseConfig, setCourseConfig] = useState({
      quizMax: 15,
      midsemMax: 25,
      examMax: 60
  });
  
  // Weights
  const WEIGHT_QUIZ = 15;
  const WEIGHT_MIDSEM = 25;
  const WEIGHT_EXAM = 60;

  const isTutor = user?.role === UserRole.TUTOR;
  const isHODOrAdmin = user?.role === UserRole.HOD || user?.role === UserRole.ADMIN;
  const canEditMaxScores = canEditAssessmentMaxScores(user?.role);

  // Vacation Practicum courses use a single exam score (100% weight, no quiz/midsem)
  const selectedCourseObj = courseList.find(c => c.id === selectedBulkCourseId);
  const isVacationPracticum = selectedCourseObj?.course.code.startsWith('VP ') ?? false;
  const isSelectedResitCourse = selectedCourseObj?.semesterType === 'RESIT';
  const usesSingleScore = isVacationPracticum || isSelectedResitCourse;
  const isResitAttempt = (registrationType?: RegistrationType) =>
      registrationType === RegistrationType.TRAIL || registrationType === RegistrationType.RESIT;

  // --- ACADEMIC YEAR HELPER ---
  const getAcademicYearLabel = (course: CourseOffering) => {
      return `${course.year}/${course.year + 1}`;
  };

  // --- ERROR HELPER ---
  const getErrorMessage = (error: any, context?: 'course-load' | 'save'): string => {
      if (!error) return "An unknown error occurred.";
      if (error.code === 'permission-denied') {
          if (context === 'course-load') return "You don't have permission to access these results. This course may not be assigned to you.";
          return "You don't have permission to perform this action. This course may not be assigned to you.";
      }
      if (error.code === 'unavailable') return "Network unavailable. Please check your internet connection.";
      if (error instanceof Error) return error.message;
      return "An unexpected error occurred. Please try again.";
  };

  // --- 1. INITIAL DATA LOADING ---
  useEffect(() => {
     const initData = async () => {
         setLoading(true);
         try {
             if (user) {
                 // Load courses FIRST — critical for the dropdown UI.
                 // Students and reg counts load afterwards (with timeouts)
                 // so hanging Firestore queries (e.g. App Check throttle) don't block the UI.
                 const activeCourses = await fetchActiveCoursesForEntry(user.role, user.id, { resultEntry: true });
                 setCourseList(activeCourses);
                 setLoading(false); // Unlock UI as soon as courses are available

                 const preSelectedId = location.state?.courseId;
                 if (preSelectedId) {
                     const matched = activeCourses.find(c => c.id === preSelectedId);
                     if (matched) handleCourseSelect(matched);
                 }

                 // Load students (with timeout so hanging queries don't block UI)
                 try {
                     const students = await Promise.race([
                         fetchStudents(),
                         new Promise<Student[]>((_, reject) => setTimeout(() => reject(new Error('fetchStudents timed out')), 15_000)),
                     ]);
                     setAllStudents(students);
                 } catch (err) {
                     console.warn('Students load failed:', err);
                 }
             }
         } catch (error) {
             console.error("Initialization Failed:", error);
             showToast(getErrorMessage(error), 'error');
         } finally {
             setLoading(false);
         }
     };

     if (user) initData();
  }, [user, location.state]);

  // Click Outside to close dropdown
  useEffect(() => {
      const handleClickOutside = (event: MouseEvent) => {
          if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node) && 
              searchInputRef.current && !searchInputRef.current.contains(event.target as Node)) {
              setIsDropdownOpen(false);
          }
      };
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // --- 2. LOAD DATA ON COURSE CHANGE ---
  useEffect(() => {
      let cancelled = false;
      const loadCourseData = async () => {
          if (!selectedBulkCourseId) return;

          setLoading(true);
          try {
              const selectedCourse = selectedCourseObjRef.current;
              if (selectedCourse && selectedCourse.id === selectedBulkCourseId) {
                  const [config, courseResults, regData, comps] = await Promise.all([
                      fetchCourseConfig(selectedBulkCourseId),
                      fetchCourseResults(
                          selectedCourse.course.code,
                          `${selectedCourse.year}_${selectedCourse.year + 1}_${selectedCourse.semester}`,
                      ),
                      fetchCourseRegistrations(selectedBulkCourseId),
                      getAssessmentComponents(selectedBulkCourseId)
                  ]);

                  // Always set data — the cancelled flag only gates toasts/loading.
                  // fetchCourseConfig now returns a fully-shaped {quizMax,midsemMax,examMax}
                  // (or null), so the shape is honest and no cast is needed.
                  if (config) setCourseConfig(config);
                  else setCourseConfig({ quizMax: 15, midsemMax: 25, examMax: 60 });

                  const resolvedComps = comps.components?.length > 0 ? comps.components : DEFAULT_ASSESSMENT_COMPONENTS;
                  setAssessmentComponents(resolvedComps);
                  setEditingComponents(resolvedComps);

                  // Map results with names from regData
                  const hydratedResults = (courseResults || []).map(r => {
                      const rAny = r as any;
                      const reg = regData.find(reg => reg.studentId === r.studentId || String(reg.student) === String(rAny.student) || reg.studentId === rAny.studentIdNumber);
                      return {
                          ...r,
                          studentName: reg?.studentName || r.studentName,
                          studentId: r.studentId || rAny.studentIdNumber || String(rAny.student),
                          studentIdNumber: rAny.studentIdNumber || r.studentId, // Index No
                          studentMetadata: reg ? { name: reg.studentName, id: reg.studentId } : undefined
                      };
                  });

                  setResults(hydratedResults as unknown as AcademicResult[]);
                  originalResultsRef.current = JSON.stringify(hydratedResults);
                  setIsDirty(false);
                  setEnrolledStudentData(regData as unknown as EnrolledStudentMetadata[]);

                  if (!cancelled && regData.length === 0) {
                      showToast("No students found for this course.", 'error');
                  }
              }
          } catch (error) {
              if (!cancelled) showToast(getErrorMessage(error, 'course-load'), 'error');
          } finally {
              if (!cancelled) setLoading(false);
          }
      };
      loadCourseData();
      return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBulkCourseId]);

  // --- UNSAVED CHANGES WARNING ---
  const { isBlocked, confirmLeave, cancelLeave } = useUnsavedChanges(isDirty);

  // --- COMBOBOX HELPERS ---
  const handleCourseSelect = (course: CourseOffering) => {
      selectedCourseObjRef.current = course;
      setSelectedBulkCourseId(course.id);
      setCourseSearchTerm(`${course.course.code} - ${course.course.title}`);
      setIsDropdownOpen(false);
      setSelectedFile(null);
  };

  const filteredCourses = courseList.filter(c => {
      const search = courseSearchTerm.toLowerCase();
      const originalMatch = c.course.code.toLowerCase().includes(search) || c.course.title.toLowerCase().includes(search);
      // Expansion: Also match against the combined "CODE - Title" string to prevent "no active matches" when selected
      const fullName = `${c.course.code} - ${c.course.title}`.toLowerCase();
      const fullNameMatch = fullName.includes(search);
      return originalMatch || fullNameMatch;
  });

  const enrolledStudents = useMemo(() => {
      if (!selectedBulkCourseId) return [];
      // Expansion: Only include students who have officially registered for the course.
      // Dropped or unfinished registrations should not appear for result entry.
      // We also include DEBARRED students so they are visible but locked.
      // Status 'PAID' is considered valid equivalent to 'REGISTERED' when fee setup is active.
      return enrolledStudentData
          .filter(reg => reg.registrationStatus === 'REGISTERED' || (reg.registrationStatus as string) === 'PAID' || reg.registrationStatus === 'DEBARRED')
          .map(reg => {
              // Note: reg.student is the PK (integer), reg.studentIdNumber is the student identifier string (e.g. NTC...)
              const student = allStudents.find(s => 
                  String(s.id) === String(reg.student) || 
                  s.studentId === reg.studentIdNumber ||
                  s.studentId === reg.studentId // fallback for legacy compatibility
              );
              return student ? { ...student, registrationType: reg.registrationType, registrationStatus: reg.registrationStatus } : {
                  id: String(reg.student || reg.studentId || ''),
                  studentId: reg.studentIdNumber || reg.studentId || String(reg.student || ''),
                  name: reg.studentName || `Student ${reg.studentIdNumber || reg.studentId || reg.student} (Profile Missing)`,
                  email: 'N/A',
                  registrationType: reg.registrationType,
                  registrationStatus: reg.registrationStatus,
                  gpa: 0, cgpa: 0, creditsEarned: 0, status: 'Active' as const,
                  academicStanding: AcademicStanding.GOOD_STANDING, attendanceDaysMissed: 0, failedCoursesCount: 0, isDeferred: false
              } as Student & { registrationType: RegistrationType; registrationStatus: RegistrationStatus };
          });
  }, [allStudents, enrolledStudentData, selectedBulkCourseId]);

  const calculateTotalAndGrade = (q: number = 0, m: number = 0, e: number = 0, cfg = courseConfig, vp = false, trail = false) => {
      let total: number;
      let qW = 0, mW = 0, eW = 0;
      if (trail) {
          total = Math.min(Math.round(Math.min(e, 100)), 50);
          eW = total;
      } else if (vp) {
          // VP: single score, 100% weight on exam field
          total = Math.round((e / (cfg.examMax || 100)) * 100);
          eW = total;
      } else {
          qW = (q / (cfg.quizMax || 100)) * WEIGHT_QUIZ;
          mW = (m / (cfg.midsemMax || 100)) * WEIGHT_MIDSEM;
          eW = (e / (cfg.examMax || 100)) * WEIGHT_EXAM;
          total = Math.round(qW + mW + eW);
      }
      let grade = 'F';
      if (total >= 80) grade = 'A';
      else if (total >= 75) grade = 'B+';
      else if (total >= 70) grade = 'B';
      else if (total >= 65) grade = 'C+';
      else if (total >= 60) grade = 'C';
      else if (total >= 55) grade = 'D+';
      else if (total >= 50) grade = 'D';
      else if (total >= 0) grade = 'E';
      return { total, grade, qWeighted: qW, mWeighted: mW, eWeighted: eW };
  };

  // --- ASSESSMENT COMPONENT HELPERS (P3-T1) ---
  const getScoreForComponent = (result: AcademicResult, componentId: string): number | undefined => {
    if (componentId === 'quiz') return result.quizScore;
    if (componentId === 'midsem') return result.midsemScore;
    if (componentId === 'exam') return result.examScore;
    return result.componentScores?.[componentId];
  };

  const calcComponentTotal = (
    result: AcademicResult,
    comps: AssessmentComponent[],
    trail = false,
    vp = false
  ): { total: number; grade: string } => {
    let total = 0;
    if (trail) {
      total = Math.min(Math.round(Math.min(result.examScore ?? result.score ?? 0, 100)), 50);
    } else if (vp) {
      total = Math.round(((result.examScore ?? 0) / (courseConfig.examMax || 100)) * 100);
    } else {
      for (const comp of comps) {
        const raw = getScoreForComponent(result, comp.id) ?? 0;
        total += (raw / (comp.maxScore || 100)) * comp.weight;
      }
      total = Math.round(total);
    }
    let grade = 'F';
    if (total >= 80) grade = 'A';
    else if (total >= 75) grade = 'B+';
    else if (total >= 70) grade = 'B';
    else if (total >= 65) grade = 'C+';
    else if (total >= 60) grade = 'C';
    else if (total >= 55) grade = 'D+';
    else if (total >= 50) grade = 'D';
    else if (total >= 0) grade = 'E';
    return { total, grade };
  };

  const handleSaveComponentConfig = async () => {
    const { valid, error } = validateComponentWeights(editingComponents);
    if (!valid) { setCompWeightError(error || 'Weights must sum to 100.'); return; }
    setCompWeightError(null);
    setCompConfigSaving(true);
    try {
      await saveAssessmentComponents(selectedBulkCourseId, editingComponents);
      setAssessmentComponents(editingComponents);
      setShowScoringConfig(false);
      showToast('Scoring configuration saved.', 'success');
    } catch (e) {
      showToast('Failed to save scoring configuration.', 'error');
    } finally {
      setCompConfigSaving(false);
    }
  };

  const handleManualEntry = (studentId: string, componentId: string, valueStr: string) => {
    const comp = assessmentComponents.find(c => c.id === componentId);
    const isExamOnly = comp?.isExamOnly ?? (componentId === 'exam');
    const isResitSingleScore = isSelectedResitCourse && componentId === 'exam';
    if (!selectedBulkCourseId || (isTutor && isExamOnly && !isResitSingleScore)) return;
      const course = courseList.find(c => c.id === selectedBulkCourseId);
      if (!course) return;

      const numVal = valueStr === '' ? undefined : parseFloat(valueStr);
      if (numVal !== undefined && (isNaN(numVal) || numVal < 0)) return;
      if (numVal !== undefined && isResitSingleScore && numVal > 100) {
          showToast('Resit score cannot exceed 100.', 'error');
          return;
      }
      if (numVal !== undefined && comp && !isResitSingleScore && numVal > comp.maxScore) {
          showToast(`${comp.label} score cannot exceed ${comp.maxScore}.`, 'error');
          return;
      }

      const entryIndex = results.findIndex(r => r.studentId === studentId && r.courseCode === course.course.code);
      const newResults = [...results];
      let entry: AcademicResult;

      if (entryIndex === -1) {
          const student = enrolledStudents.find(s => s.id === studentId || s.studentId === studentId);
          if (!student) return;
          entry = { id: `${studentId}_${course.course.code}`, studentName: student.name, studentId, courseCode: course.course.code, quizScore: 0, midsemScore: 0, examScore: 0, score: 0, grade: 'F', status: ResultStatus.DRAFT };
          newResults.push(entry);
      } else {
          entry = { ...newResults[entryIndex] };
          newResults[entryIndex] = entry;
      }

      if (componentId === 'quiz') entry.quizScore = numVal;
      else if (componentId === 'midsem') entry.midsemScore = numVal;
      else if (componentId === 'exam') entry.examScore = numVal;
      else {
          if (!entry.componentScores) entry.componentScores = {};
          if (numVal !== undefined) entry.componentScores[componentId] = numVal;
          else delete entry.componentScores![componentId];
      }

      const studentMeta = enrolledStudentData.find(r => r.studentId === studentId);
      const isTrail = isResitAttempt(studentMeta?.registrationType) || isSelectedResitCourse;
      const { total, grade } = calcComponentTotal(entry, assessmentComponents, isTrail, isVacationPracticum);
      entry.score = total; entry.grade = grade;
      setResults(newResults);
      setIsDirty(true);
  };

  const handleBatchSave = async (targetStatus: ResultStatus) => {
      const selectedCourse = courseList.find(c => c.id === selectedBulkCourseId);
      if (!selectedCourse) return;

      // Validate assessment component weights sum to 100
      if (!usesSingleScore) {
          const { valid, error } = validateComponentWeights(assessmentComponents);
          if (!valid) {
              showToast(error || 'Assessment component weights must sum to 100%.', 'error');
              return;
          }
      }

      // Determine which students are eligible for this status transition.
      // Save Draft:          only DRAFT rows (never touch SUBMITTED / APPROVED / PUBLISHED)
      // Submit for Approval: only DRAFT rows (tutors resubmitting returned results clear returnReason)
      // Approve Results:     only SUBMITTED rows (never touch PUBLISHED rows)
      const eligibleStudentIds = new Set(
          enrolledStudents
              .map(s => s.studentId || s.id)
              .filter(sId => {
                  const existing = results.find(r => r.studentId === sId && r.courseCode === selectedCourse.course.code);
                  const currentStatus = existing?.status ?? ResultStatus.DRAFT;
                  if (targetStatus === ResultStatus.DRAFT)     return currentStatus === ResultStatus.DRAFT || currentStatus === ResultStatus.DEPT_RETURNED || (isHODOrAdmin && currentStatus === ResultStatus.SUBMITTED);
                  if (targetStatus === ResultStatus.SUBMITTED) return currentStatus === ResultStatus.DRAFT || currentStatus === ResultStatus.DEPT_RETURNED || (isHODOrAdmin && currentStatus === ResultStatus.SUBMITTED);
                  if (targetStatus === ResultStatus.APPROVED)  return currentStatus === ResultStatus.SUBMITTED;
                  return false;
              })
      );

      if (eligibleStudentIds.size === 0) {
          showToast(
              targetStatus === ResultStatus.DRAFT
                  ? "No draft entries to save. All entries may already be submitted or approved."
                  : targetStatus === ResultStatus.SUBMITTED
                  ? "No results found to submit. Please ensure you have entered scores and they are in 'DRAFT' status."
                  : "No submitted results found to approve.",
              'info'
          );
          return;
      }

      for (const student of enrolledStudents) {
          const sId = student.studentId || student.id;
          if (!eligibleStudentIds.has(sId)) continue;
          const existing = results.find(r => r.studentId === sId && r.courseCode === selectedCourse.course.code);
          if (!existing) continue;
          const studentMeta = enrolledStudentData.find(r => r.studentId === sId);
          const isTrail = isResitAttempt(studentMeta?.registrationType) || isSelectedResitCourse;
          if (isTrail) {
              const rawScore = existing.examScore ?? existing.score;
              if (rawScore !== undefined && rawScore > 100) {
                  showToast(`${student.name} Resit Score cannot exceed 100.`, 'error');
                  return;
              }
              continue;
          }
          for (const comp of assessmentComponents) {
              const score = getScoreForComponent(existing, comp.id);
              if (score !== undefined && score > comp.maxScore) {
                  showToast(`${student.name} ${comp.label} score cannot exceed ${comp.maxScore}.`, 'error');
                  return;
              }
          }
      }

      const proceedWithSave = async () => {
      setIsSaving(true);
      const toastMsg = targetStatus === ResultStatus.DRAFT
          ? "Saving draft..."
          : targetStatus === ResultStatus.SUBMITTED
          ? "Releasing results..."
          : "Approving results...";
      
      console.log(`proceedWithSave: targetStatus=${targetStatus}, msg=${toastMsg}`);
      showToast(toastMsg, 'loading');

      try {
          const semesterId = `${selectedCourse.year}_${selectedCourse.year + 1}_${selectedCourse.semester}`.replace(/[\/\s]/g, '_');

          const batchResults: AcademicResult[] = enrolledStudents
              .filter(student => eligibleStudentIds.has(student.studentId || student.id))
              .map(student => {
                  const sId = student.studentId || student.id;
                  const existing = results.find(r => r.studentId === sId && r.courseCode === selectedCourse.course.code);
                  const base = existing ?? {
                      id: `${sId}_${selectedCourse.course.code}`,
                      studentName: student.name,
                      studentId: sId,
                      courseCode: selectedCourse.course.code,
                      quizScore: 0, midsemScore: 0, examScore: 0, score: 0, grade: 'E'
                  };
                  // Strip returnReason fields from the base before spreading to
                  // prevent stale return data from contaminating the new record object.
                  const { returnReason: _rr, returnedAt: _ra, returnedBy: _rb, ...cleanBase } = base as (typeof base & { returnReason?: string; returnedAt?: string; returnedBy?: string });

                  // Apply TRAIL cap: resit scores must not exceed 50 (grade D)
                  const studentMeta = enrolledStudentData.find(r => r.studentId === sId);
                  const regType = studentMeta?.registrationType ?? (isSelectedResitCourse ? RegistrationType.TRAIL : RegistrationType.REGULAR);
                  const isTrail = isResitAttempt(regType) || isSelectedResitCourse;
                  const { total: cappedScore, grade: cappedGrade } = calcComponentTotal(
                      cleanBase as AcademicResult, assessmentComponents, isTrail, isVacationPracticum
                  );

                  // When admin/HOD saves a SUBMITTED result as "draft", preserve its SUBMITTED status
                  const currentStatus = (cleanBase as AcademicResult).status ?? ResultStatus.DRAFT;
                  const effectiveStatus = (targetStatus === ResultStatus.DRAFT && currentStatus === ResultStatus.SUBMITTED && isHODOrAdmin)
                      ? ResultStatus.SUBMITTED
                      : targetStatus;

                  const updated: AcademicResult = {
                      ...cleanBase,
                      score: cappedScore,
                      grade: cappedGrade,
                      registrationType: regType,
                      status: effectiveStatus,
                      semesterId,
                      isCAPublished: effectiveStatus === ResultStatus.SUBMITTED
                          || effectiveStatus === ResultStatus.APPROVED
                          || effectiveStatus === ResultStatus.PUBLISHED,
                      // Store the max scores so Approvals can recalculate totals
                      // correctly without needing to fetch courseConfig separately.
                      quizScore: isTrail ? undefined : (cleanBase as AcademicResult).quizScore,
                      midsemScore: isTrail ? undefined : (cleanBase as AcademicResult).midsemScore,
                      examScore: isTrail
                          ? ((cleanBase as AcademicResult).examScore ?? (cleanBase as AcademicResult).score ?? 0)
                          : (cleanBase as AcademicResult).examScore,
                      quizMax: isTrail ? 100 : courseConfig.quizMax,
                      midsemMax: isTrail ? 100 : courseConfig.midsemMax,
                      examMax: isTrail ? 100 : courseConfig.examMax,
                  };
                  return updated;
              });

          await bulkUploadResults(batchResults);

          // Mirror the max-score config to AssessmentComponent so a fresh
          // course page-load (before any result rows exist) still shows the
          // configured maxes. Best-effort: rows already carry the maxes, so
          // a failure here is recoverable by saving again.
          if (selectedBulkCourseId && !isSelectedResitCourse) {
              try {
                  await saveCourseConfig(selectedBulkCourseId, {
                      quizMax: courseConfig.quizMax,
                      midsemMax: courseConfig.midsemMax,
                      examMax: courseConfig.examMax,
                  });
              } catch (err) {
                  console.error('saveCourseConfig (post-save) failed:', err);
                  showToast(
                      'Scores saved, but max-score config did not sync. Please save again to retry — existing scores are safe.',
                      'warning',
                  );
              }
          }

          // Audit log
          const auditAction = targetStatus === ResultStatus.SUBMITTED ? AuditAction.RESULT_UPLOAD
              : targetStatus === ResultStatus.APPROVED ? AuditAction.RESULT_APPROVED
              : AuditAction.RESULT_UPLOAD;
          logAudit(
              user?.id || 'unknown',
              auditAction,
              'results',
              selectedCourse.course.code,
              undefined,
              { status: targetStatus, count: batchResults.length, semesterId }
          ).catch(console.error);

          // When tutor resubmits, use updateDoc+deleteField to truly remove returnReason
          // from Firestore. bulkUploadResults uses merge:true which cannot delete existing
          // Firestore fields. The batchResults objects above already omit returnReason
          // (stripped from base), so the final setResults merge also cleans local state.
          if (targetStatus === ResultStatus.SUBMITTED) {
              const returnedResultIds = batchResults
                  .filter(r => {
                      const existing = results.find(e => e.id === r.id);
                      return !!existing?.returnReason;
                  })
                  .map(r => r.id);
              if (returnedResultIds.length > 0) {
                  await clearReturnReasonForResults(returnedResultIds);
              }
          }

          if (targetStatus === ResultStatus.PUBLISHED) {
              await Promise.all(Array.from(new Set(batchResults.map(r => r.studentId))).map(id => updateStudentGPA(id)));
          }

          setResults(prev => {
              const map = new Map(prev.map(r => [r.id, r]));
              batchResults.forEach(r => map.set(r.id, r));
              return Array.from(map.values());
          });
          setIsDirty(false);

          const successMsg = targetStatus === ResultStatus.DRAFT
              ? `Draft saved for ${batchResults.length} student(s).`
              : targetStatus === ResultStatus.SUBMITTED
              ? `${batchResults.length} result(s) released successfully.`
              : `${batchResults.length} result(s) approved. HOD can now publish.`;
          showToast(successMsg, 'success');
      } catch (error) {
          showToast(getErrorMessage(error), 'error');
      } finally {
          setIsSaving(false);
      }
      };

      if (targetStatus === ResultStatus.SUBMITTED) {
          const hasExamScores = Array.from(eligibleStudentIds).some(sId => {
              const existing = results.find(r => r.studentId === sId && r.courseCode === selectedCourse.course.code);
              return Number(existing?.examScore || 0) > 0;
          });
          setPendingAction(() => proceedWithSave);
          setConfirmConfig({
              title: hasExamScores ? 'Submit Final Results' : 'Release CA Results',
              message: releaseDialogCopy(eligibleStudentIds.size, hasExamScores),
              variant: 'warning',
          });
          return;
      }
      if (targetStatus === ResultStatus.APPROVED) {
          setPendingAction(() => proceedWithSave);
          setConfirmConfig({
              title: 'Approve Results',
              message: `Approve ${eligibleStudentIds.size} submitted result(s)? They will be ready to publish.`,
              variant: 'warning',
          });
          return;
      }

      proceedWithSave();
  };

  const handleMaxScoreChange = async (type: 'quizMax' | 'midsemMax' | 'examMax', value: string) => {
      const numVal = parseFloat(value);
      if (isNaN(numVal) || numVal <= 0) return; 
      
      const newConfig = { ...courseConfig, [type]: numVal };
      setCourseConfig(newConfig);

      // Also sync with assessmentComponents if they exist for P3-T1 calculation logic
      const compId = type === 'quizMax' ? 'quiz' : type === 'midsemMax' ? 'midsem' : 'exam';
      setAssessmentComponents(prev => prev.map(c => c.id === compId ? { ...c, maxScore: numVal } : c));
      
      if (selectedBulkCourseId) {
          saveCourseConfig(selectedBulkCourseId, newConfig).catch(err => {
              console.error('saveCourseConfig failed:', err);
              showToast(
                  'Max-score change not synced. Please click Save to retry — existing scores are safe.',
                  'warning',
              );
          });
          const course = courseList.find(c => c.id === selectedBulkCourseId);
          if (course) {
              setResults(prev => prev.map(r => {
                  if (r.courseCode === course.course.code) {
                      // Re-calculate using BOTH helpers to ensure consistency across UI columns
                      const isTrail = isSelectedResitCourse || isResitAttempt(r.registrationType);
                      const { total, grade } = calculateTotalAndGrade(r.quizScore, r.midsemScore, r.examScore, newConfig, isVacationPracticum, isTrail);
                      return { ...r, score: total, grade };
                  }
                  return r;
              }));
          }
      }
  };

  // --- ADDED FIX FOR MISSING handleDownloadTemplate ---
  /**
   * Generates and downloads a secure CSV template for the currently selected course.
   * This ensures tutors are uploading data that matches the system's current enrollment and configuration.
   */
  const handleDownloadTemplate = async () => {
    const selectedCourse = courseList.find(c => c.id === selectedBulkCourseId);
    if (!selectedCourse) return;

    await generateSignedTemplate(
      {
        id: selectedCourse.id,
        code: selectedCourse.course.code,
        title: selectedCourse.course.title
      },
      getAcademicYearLabel(selectedCourse),
      courseConfig,
      enrolledStudents,
      isTutor
    );
  };

  // --- IMPORT OSCE SCORE ---
  /**
   * Fetches OSCE totals for all enrolled students for the selected course mount,
   * then displays a preview modal before the user applies them as exam scores.
   */
  const handleImportOsceScore = async () => {
    if (!selectedBulkCourseId || enrolledStudents.length === 0) return;
    setOsceImporting(true);
    try {
      const previews = await Promise.all(
        enrolledStudents.map(async (s) => ({
          studentId: s.id,
          studentName: s.name,
          osceTotal: await calculateOsceTotal(s.id, selectedBulkCourseId),
        }))
      );
      setOscePreview(previews);
      setShowOsceModal(true);
    } catch (e) {
      console.error('Failed to import OSCE scores:', e);
      showToast('Failed to fetch OSCE scores. Please try again.', 'error');
    } finally {
      setOsceImporting(false);
    }
  };

  /**
   * Applies OSCE totals as exam scores into the results grid, recalculating
   * total and grade for each student. Only students with a non-null OSCE total
   * are updated; others are left untouched.
   */
  const handleApplyOsceScores = () => {
    const course = courseList.find(c => c.id === selectedBulkCourseId);
    if (!course) return;

    const newResults = [...results];
    let applied = 0;

    for (const row of oscePreview) {
      if (row.osceTotal === null) continue;

      // Map OSCE percentage (0–100) to the exam score range (0–examMax)
      const examMax = courseConfig.examMax || 100;
      const rawExamScore = Math.round((row.osceTotal / 100) * examMax * 100) / 100;

      const entryIndex = newResults.findIndex(
        r => r.studentId === row.studentId && r.courseCode === course.course.code
      );

      let entry: AcademicResult;
      if (entryIndex === -1) {
        const student = enrolledStudents.find(s => s.id === row.studentId || s.studentId === row.studentId);
        if (!student) continue;
        entry = {
          id: `${row.studentId}_${course.course.code}`,
          studentName: student.name,
          studentId: row.studentId,
          courseCode: course.course.code,
          quizScore: 0, midsemScore: 0, examScore: rawExamScore,
          score: 0, grade: 'F',
          status: ResultStatus.DRAFT,
        };
        newResults.push(entry);
      } else {
        entry = { ...newResults[entryIndex] };
        entry.examScore = rawExamScore;
        newResults[entryIndex] = entry;
      }

      const studentMeta = enrolledStudentData.find(r => r.studentId === row.studentId);
      const isTrail = isResitAttempt(studentMeta?.registrationType) || isSelectedResitCourse;
      const { total, grade } = calcComponentTotal(entry, assessmentComponents, isTrail, isVacationPracticum);
      entry.score = total;
      entry.grade = grade;
      applied++;
    }

    setResults(newResults);
    setShowOsceModal(false);
    showToast(`OSCE scores applied to ${applied} student${applied !== 1 ? 's' : ''}. Review and save.`, 'success');
  };

  const handleConfirmUpload = () => {
    if (!selectedFile || !selectedBulkCourseId) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
        setIsSaving(true);
        showToast("Processing file security check...", "loading");
        try {
            const text = event.target?.result as string;
            const selectedCourse = courseList.find(c => c.id === selectedBulkCourseId);
            if (!selectedCourse) throw new Error("Context Lost: Course Selection Invalid.");
            
            const parseResult = await parseSecureCSV(text, {
                courseId: selectedCourse.id, courseCode: selectedCourse.course.code, 
                academicYear: getAcademicYearLabel(selectedCourse), config: courseConfig, 
                validStudentIds: new Set(enrolledStudents.map(s => s.studentId || s.id)), 
                existingResults: results, isTutor
            });

            if (parseResult.errors.length > 0) {
                setUploadErrors(parseResult.errors);
                setShowErrorModal(true);
                showToast("CSV validation failed.", "error");
                return;
            }

            await bulkUploadResults(parseResult.data);
            setResults(prev => {
                const map = new Map(prev.map(r => [r.id, r]));
                parseResult.data.forEach(r => map.set(r.id, r));
                return Array.from(map.values());
            });
            setIsDirty(true);
            showToast(`Import successful. Verified ${parseResult.meta.matchCount} students.`, 'success');
            setSelectedFile(null);
        } catch (error: unknown) {
            showToast(error instanceof Error ? error.message : 'Import failed.', 'error');
        } finally {
            setIsSaving(false);
            if (csvInputRef.current) csvInputRef.current.value = '';
        }
    };
    reader.readAsText(selectedFile);
  };

  const tableData = useMemo(() => {
      if (!selectedBulkCourseId) return [];
      const code = courseList.find(c => c.id === selectedBulkCourseId)?.course.code;
      if (!code) return [];
      return enrolledStudents.map(student => {
          const sId = student.studentId || student.id;
          const result = results.find(r => r.studentId === sId && r.courseCode === code);
          const regType = student.registrationType ?? RegistrationType.REGULAR;
          const isTrail = isResitAttempt(regType) || isSelectedResitCourse;
          const isDebarred = student.registrationStatus === 'DEBARRED';
          // CA total = sum of weighted non-isExamOnly components
          const caComponents = assessmentComponents.filter(c => !c.isExamOnly);
          const resultOrEmpty = result || { id: `temp_${sId}`, studentName: student.name, studentId: sId, courseCode: code, score: 0, grade: '-', status: ResultStatus.DRAFT } as AcademicResult;
          const caTotal = caComponents.reduce((sum, comp) => {
              const raw = getScoreForComponent(resultOrEmpty, comp.id) ?? 0;
              return sum + (raw / (comp.maxScore || 100)) * comp.weight;
          }, 0).toFixed(1);
          return { student, registrationType: regType, isTrail, isDebarred, result: resultOrEmpty, caTotal };
      });
  }, [selectedBulkCourseId, enrolledStudents, results, courseConfig, assessmentComponents]);

  if (loading && allStudents.length === 0) return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] animate-fade-in">
          <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
          <p className="text-slate-500 font-medium">Synchronizing Cloud Records...</p>
      </div>
  );

  return (
      <div className="relative space-y-5 pb-20">
          {/* Configure Scoring Modal (P3-T1) */}
          <Modal
            isOpen={showScoringConfig}
            onClose={() => setShowScoringConfig(false)}
            title="Configure Scoring"
            size="lg"
            footer={
              <>
                <Button variant="secondary" onClick={() => setShowScoringConfig(false)}>Cancel</Button>
                <Button variant="primary" onClick={handleSaveComponentConfig} loading={compConfigSaving} icon="fa-solid fa-floppy-disk">Save Config</Button>
              </>
            }
          >
                <p className="text-xs text-slate-500 mb-4">Edit assessment components for this course. Weights must sum to 100.</p>
                <div className="space-y-3 mb-4">
                  {[...editingComponents].sort((a, b) => a.order - b.order).map((comp, idx) => (
                    <div key={comp.id} className="flex items-center gap-2 p-3 bg-[#f1f8f7] dark:bg-slate-800 rounded-2xl border border-[#bec9c5]/70 dark:border-slate-700">
                      <span className="text-xs text-slate-400 w-5 text-center">{idx + 1}</span>
                      <input
                        className="flex-1 px-2 py-1 text-sm border border-[#bec9c5] dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                        value={comp.label}
                        placeholder="Label"
                        onChange={e => setEditingComponents(prev => prev.map(c => c.id === comp.id ? { ...c, label: e.target.value } : c))}
                      />
                      <div className="flex items-center gap-1">
                        <input
                          type="number" min="0" max="100"
                          className="w-16 px-2 py-1 text-sm border border-[#bec9c5] dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-center"
                          value={comp.weight}
                          onChange={e => setEditingComponents(prev => prev.map(c => c.id === comp.id ? { ...c, weight: parseFloat(e.target.value) || 0 } : c))}
                        />
                        <span className="text-xs text-slate-400">%</span>
                      </div>
                      <label className="flex items-center gap-1 text-xs text-slate-500 cursor-pointer" title="Exam-only (tutors cannot enter)">
                        <input type="checkbox" checked={!!comp.isExamOnly} onChange={e => setEditingComponents(prev => prev.map(c => c.id === comp.id ? { ...c, isExamOnly: e.target.checked } : c))} className="w-3 h-3" />
                        Exam
                      </label>
                      {editingComponents.length > 1 && (
                        <button onClick={() => setEditingComponents(prev => prev.filter(c => c.id !== comp.id))} className="text-red-500 hover:text-red-700 text-sm"><i className="fa-solid fa-trash-can"></i></button>
                      )}
                    </div>
                  ))}
                  <button
                    onClick={() => {
                      const newId = `comp_${Date.now()}`;
                      setEditingComponents(prev => [...prev, { id: newId, label: 'New Component', weight: 0, maxScore: 100, isExamOnly: false, order: prev.length }]);
                    }}
                    className="w-full py-2 border-2 border-dashed border-[#bec9c5] dark:border-slate-600 rounded-2xl text-sm text-slate-500 hover:border-brand-400 hover:text-brand-600 transition"
                  >
                    <i className="fa-solid fa-plus mr-2"></i>Add Component
                  </button>
                </div>
                {/* Weight sum indicator */}
                <div className={`flex items-center justify-between p-3 rounded-lg mb-4 text-sm font-medium ${editingComponents.reduce((s, c) => s + (c.weight || 0), 0) === 100 ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400' : 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400'}`}>
                  <span>Total weight:</span>
                  <span className="font-bold">{editingComponents.reduce((s, c) => s + (c.weight || 0), 0)}% / 100%</span>
                </div>
                {compWeightError && <p className="text-xs text-red-600 mb-3">{compWeightError}</p>}
          </Modal>

          {/* VALIDATION MODAL */}
          {/* OSCE Import Preview Modal */}
          <Modal
            isOpen={showOsceModal}
            onClose={() => setShowOsceModal(false)}
            title="OSCE Scores Preview"
            size="lg"
            footer={
              <>
                <Button variant="secondary" onClick={() => setShowOsceModal(false)}>Cancel</Button>
                {oscePreview.some(r => r.osceTotal !== null) && (
                  <Button variant="primary" onClick={handleApplyOsceScores} icon="fa-solid fa-download" className="bg-purple-600 hover:bg-purple-700">Apply Scores</Button>
                )}
              </>
            }
          >
                <p className="text-xs text-slate-500 mb-4">Totals calculated across all OSCE stations for this course.</p>
                  {oscePreview.length === 0 ? (
                    <p className="text-slate-500 text-sm text-center py-6">No students found in this course.</p>
                  ) : (
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-slate-100 dark:border-slate-800">
                          <th className="text-left py-2 text-xs font-bold text-slate-500 uppercase">Student</th>
                          <th className="text-center py-2 text-xs font-bold text-slate-500 uppercase">OSCE Total (%)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {oscePreview.map(row => (
                          <tr key={row.studentId}>
                            <td className="py-2">
                              <p className="font-medium text-slate-900 dark:text-white">{row.studentName}</p>
                              <p className="text-xs text-slate-400">{row.studentId}</p>
                            </td>
                            <td className="py-2 text-center">
                              {row.osceTotal !== null ? (
                                <span className={`font-bold ${row.osceTotal >= 50 ? 'text-emerald-600' : 'text-red-600'}`}>
                                  {row.osceTotal}%
                                </span>
                              ) : (
                                <span className="text-slate-400 text-xs">No scores</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                {oscePreview.some(r => r.osceTotal !== null) && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-4">
                    Clicking <strong>Apply Scores</strong> will populate the exam score column with these OSCE totals. You can review and edit before saving.
                  </p>
                )}
          </Modal>

          <Modal
            isOpen={showErrorModal}
            onClose={() => setShowErrorModal(false)}
            title="Import Blocked: Errors Found"
            size="lg"
            footer={<Button variant="secondary" onClick={() => setShowErrorModal(false)} fullWidth>Close</Button>}
          >
                    <div className="bg-red-50 dark:bg-red-900/10 p-4 rounded-lg border border-red-100 dark:border-red-900/30">
                        <ul className="list-disc pl-4 space-y-2">
                            {uploadErrors.map((err, idx) => <li key={idx} className="text-xs font-medium text-red-700 dark:text-red-400 leading-snug">{err}</li>)}
                        </ul>
                    </div>
          </Modal>

          <PageHeader
            title="Results Entry"
            subtitle="Enter, import, and submit course results."
            icon="fa-solid fa-clipboard-list"
          />
          
          <Card padding="sm" variant="panel" className="relative z-20">
            <div className="flex flex-col items-start justify-between gap-4 lg:flex-row lg:items-center">
              <div className="w-full lg:w-1/3 relative">
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1 flex items-center gap-2">
                      Target Course
                      {selectedCourseObj?.semesterType === 'RESIT' && <Badge variant="warning" size="sm">RESIT SEMESTER</Badge>}
                  </label>
                  <div className="relative">
                      <div className="flex items-center w-full px-3 py-2.5 rounded-2xl border border-[#bec9c5] dark:border-slate-600 bg-[#f1f8f7] dark:bg-slate-900 focus-within:ring-2 focus-within:ring-brand-600/20" onClick={() => { searchInputRef.current?.focus(); setIsDropdownOpen(true); }}>
                          <i className="fa-solid fa-magnifying-glass text-slate-400 mr-2 text-sm"></i>
                          <input 
                            ref={searchInputRef} 
                            type="text" 
                            value={courseSearchTerm} 
                            onChange={(e) => { setCourseSearchTerm(e.target.value); setIsDropdownOpen(true); }} 
                            onFocus={(e) => { setIsDropdownOpen(true); e.target.select(); }}
                            className="w-full bg-transparent outline-none text-sm text-slate-900 dark:text-white" 
                            placeholder="Search course code..." 
                          />
                          {courseSearchTerm && (
                             <button 
                               onClick={(e) => { e.stopPropagation(); setCourseSearchTerm(''); setSelectedBulkCourseId(''); setIsDropdownOpen(true); }} 
                               className="p-1 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-full text-slate-400 hover:text-slate-600 transition-colors mx-1"
                               title="Clear selection"
                             >
                               <i className="fa-solid fa-circle-xmark text-xs"></i>
                             </button>
                           )}
                          <i className={`fa-solid fa-chevron-down text-slate-400 text-xs ml-1 transition-transform ${isDropdownOpen ? 'rotate-180' : ''}`}></i>
                      </div>
                      {isDropdownOpen && (
                          <div ref={dropdownRef} className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-[#bec9c5]/70 dark:border-slate-700 rounded-2xl shadow-soft-lg max-h-60 overflow-y-auto z-50">
                              {filteredCourses.length === 0 ? <div className="p-3 text-center text-sm text-slate-500">No active matches found.</div> : filteredCourses.map(c => (
                                  <button key={c.id} onClick={() => handleCourseSelect(c)} className={`w-full text-left px-4 py-3 text-sm hover:bg-brand-50 dark:hover:bg-slate-800 transition flex items-center justify-between group ${selectedBulkCourseId === c.id ? 'bg-brand-50 dark:bg-brand-900/20' : ''}`}>
                                      <div><span className="font-bold text-slate-900 dark:text-white block group-hover:text-brand-600">{c.course.code}</span><span className="text-xs text-slate-500">{c.course.title}</span></div>
                                      <div className="flex items-center gap-2 shrink-0">
                                          {c.semesterType === 'RESIT' && <Badge variant="warning" size="sm">RESIT</Badge>}
                                          {selectedBulkCourseId === c.id && <i className="fa-solid fa-check text-brand-600"></i>}
                                      </div>
                                  </button>
                              ))}
                          </div>
                      )}
                  </div>
              </div>
              
              <div className="flex items-center gap-2 w-full lg:w-auto flex-wrap">
                <input type="file" ref={csvInputRef} onChange={(e) => e.target.files?.[0] && setSelectedFile(e.target.files[0])} className="hidden" accept=".csv" />
                <Button variant="outline" onClick={() => selectedBulkCourseId && handleDownloadTemplate()} disabled={!selectedBulkCourseId} icon="fa-solid fa-download">Template</Button>
                {!selectedFile ? <Button variant="secondary" onClick={() => selectedBulkCourseId && csvInputRef.current?.click()} disabled={!selectedBulkCourseId} icon="fa-solid fa-upload">Import CSV</Button> :
                <Button variant="primary" onClick={handleConfirmUpload} loading={isSaving} icon="fa-solid fa-check" className="bg-emerald-600 hover:bg-emerald-700">Confirm {selectedFile.name}</Button>}
                <Button
                  variant="outline"
                  onClick={handleImportOsceScore}
                  disabled={!selectedBulkCourseId || osceImporting}
                  loading={osceImporting}
                  icon="fa-solid fa-stethoscope"
                  className="bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800 hover:bg-purple-200 dark:hover:bg-purple-900/50"
                  title="Fetch OSCE totals for students in this course"
                >
                  Import OSCE Score
                </Button>
                {isHODOrAdmin && selectedBulkCourseId && (
                  <Button
                    variant="outline"
                    onClick={() => { setEditingComponents(assessmentComponents); setCompWeightError(null); setShowScoringConfig(true); }}
                    icon="fa-solid fa-sliders"
                    className="bg-brand-50 dark:bg-brand-900/20 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-800 hover:bg-brand-100"
                    title="Configure assessment component weights for this course"
                  >
                    Configure Scoring
                  </Button>
                )}
              </div>
            </div>
          </Card>

          <Card padding="none" variant="panel" className="relative z-10 overflow-hidden">
               {tableData.length === 0 ? (
                   <EmptyState
                       icon="fa-solid fa-clipboard-list"
                       title={selectedBulkCourseId ? "No students are currently registered." : "Select a course to load the grade sheet."}
                   />
               ) : (
                   <div className="overflow-x-auto">
                       <table className="w-full text-left text-sm">
                           <thead className="bg-[#f1f8f7] dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                               <tr>
                                   <th className="px-4 py-4 min-w-[220px]">
                                       <span>Student Name / Index No.</span>
                                       <span className="block text-[10px] font-normal text-slate-400 mt-0.5">{enrolledStudents.length} enrolled</span>
                                   </th>
                                   {usesSingleScore ? (
                                        <th className="px-4 py-4 w-40 text-center bg-amber-50/50 dark:bg-amber-900/10 border-x border-slate-100 dark:border-slate-800">
                                            <div className="font-bold text-slate-700 dark:text-slate-200">
                                                {isSelectedResitCourse ? 'Resit Score (100%)' : 'Practicum Score (100%)'}
                                            </div>
                                            {isVacationPracticum ? (
                                                <div className="mt-1.5 flex items-center justify-center gap-1.5">
                                                    <span className="text-[10px] text-slate-400 font-bold uppercase tracking-tight text-amber-600/70">Total:</span>
                                                    <input 
                                                        type="number"
                                                        disabled={!canEditMaxScores}
                                                        className="w-12 h-6 text-xs text-center border-b border-amber-300 dark:border-amber-700 focus:border-amber-500 focus:outline-none bg-white/50 dark:bg-amber-900/20 rounded font-bold text-slate-700 dark:text-slate-200"
                                                        value={courseConfig.examMax}
                                                        onChange={(e) => handleMaxScoreChange('examMax', e.target.value)}
                                                        title={canEditMaxScores ? 'Set raw total points for Practicum Score' : 'Practicum total is locked for your role'}
                                                    />
                                                </div>
                                            ) : (
                                                <div className="mt-1.5 text-[10px] font-bold uppercase tracking-tight text-amber-600/70">Raw entry, capped at 50</div>
                                            )}
                                        </th>
                                   ) : (
                                       [...assessmentComponents].sort((a, b) => a.order - b.order).map(comp => (
                                           <th key={comp.id} className={`px-4 py-4 w-32 border-x border-slate-100 dark:border-slate-800 text-center ${comp.isExamOnly ? 'bg-purple-50/50 dark:bg-purple-900/10' : 'bg-blue-50/50 dark:bg-blue-900/10'}`}>
                                               <div className="font-bold text-slate-700 dark:text-slate-200">{comp.label} ({comp.weight}%)</div>
                                               <div className="mt-1.5 flex items-center justify-center gap-1.5 group font-medium">
                                                   <span className="text-[10px] text-slate-400 font-bold uppercase tracking-tight whitespace-nowrap">Total:</span>
                                                   <input 
                                                       type="number"
                                                       disabled={!canEditMaxScores}
                                                       className="w-12 h-6 text-xs text-center border-b border-slate-300 dark:border-slate-600 focus:border-brand-500 focus:outline-none bg-white/50 dark:bg-slate-800/50 rounded font-bold text-slate-700 dark:text-slate-200 transition-all hover:bg-white dark:hover:bg-slate-800 cursor-text disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                                                       value={comp.id === 'quiz' ? courseConfig.quizMax : comp.id === 'midsem' ? courseConfig.midsemMax : comp.id === 'exam' ? courseConfig.examMax : (comp.maxScore || 100)}
                                                       onChange={(e) => handleMaxScoreChange(comp.id === 'quiz' ? 'quizMax' : comp.id === 'midsem' ? 'midsemMax' : 'examMax', e.target.value)}
                                                       title={canEditMaxScores ? `Set raw total points for ${comp.label}` : `${comp.label} total is locked for your role`}
                                                   />
                                               </div>
                                           </th>
                                       ))
                                   )}
                                   <th className="px-4 py-4 w-20 text-center">Total</th>
                                   {isTutor && !isSelectedResitCourse ? <th className="px-4 py-4 w-24 text-center bg-slate-100 dark:bg-slate-800">Total CA (40%)</th> : <th className="px-4 py-4 w-16 text-center">Grade</th>}
                                   <th className="px-4 py-4">Status</th>
                               </tr>
                           </thead>
                           <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                               {tableData.map(({ student, result, caTotal, registrationType, isTrail, isDebarred }) => {
                                   // Tutors: locked once SUBMITTED (cannot edit after submission)
                                   // HOD/Admin: locked only once PUBLISHED (can still edit SUBMITTED/APPROVED rows)
                                   // Debarred students: always locked
                                   const isLocked = isDebarred || (isTutor
                                       ? [ResultStatus.SUBMITTED, ResultStatus.APPROVED, ResultStatus.DEPT_APPROVED, ResultStatus.PRINCIPAL_APPROVED, ResultStatus.PUBLISHED].includes(result.status)
                                       : result.status === ResultStatus.PUBLISHED);
                                   return (
                                       <tr key={student.id} className={`hover:bg-[#f1f8f7]/70 dark:hover:bg-slate-800/50 ${isTrail ? 'bg-amber-50/30 dark:bg-amber-900/5' : ''}`}>
                                           <td className="px-4 py-4">
                                               <div className="flex items-center gap-2">
                                                   <span className="font-medium text-slate-900 dark:text-white">{student.name}</span>
                                                   {isTrail && (
                                                       <Badge variant="warning" size="sm">RESIT</Badge>
                                                   )}
                                                   {isDebarred && (
                                                       <Badge variant="danger" size="sm">DEBARRED</Badge>
                                                   )}
                                               </div>
                                               <div className="text-xs text-slate-500">{student.studentId}</div>
                                           </td>
                                           {usesSingleScore ? (
                                               <td className="px-4 py-4 text-center bg-amber-50/20">
                                                   <input
                                                       disabled={isLocked || (isTutor && isVacationPracticum)}
                                                       className="w-20 p-1.5 text-center border rounded bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-700 font-bold"
                                                       value={result.examScore ?? ''}
                                                       onChange={(e) => handleManualEntry(student.studentId || student.id, 'exam', e.target.value)}
                                                       type="number" min="0" max={isSelectedResitCourse ? 100 : courseConfig.examMax}
                                                       placeholder="-"
                                                   />
                                               </td>
                                           ) : (
                                               [...assessmentComponents].sort((a, b) => a.order - b.order).map(comp => (
                                                   <td key={comp.id} className={`px-4 py-4 text-center ${comp.isExamOnly ? 'bg-purple-50/20' : 'bg-blue-50/20'}`}>
                                                       <input
                                                           disabled={isLocked || (isTutor && !!comp.isExamOnly)}
                                                           className={`w-16 p-1.5 text-center border rounded bg-white dark:bg-slate-900 transition-colors ${
                                                               (getScoreForComponent(result, comp.id) ?? 0) > (comp.maxScore || 100)
                                                                   ? 'border-red-500 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400'
                                                                   : 'border-slate-300 dark:border-slate-600'
                                                           }`}
                                                           value={getScoreForComponent(result, comp.id) ?? ''}
                                                           onChange={(e) => handleManualEntry(student.studentId || student.id, comp.id, e.target.value)}
                                                           type="number" min="0" max={comp.maxScore}
                                                           placeholder={isTutor && comp.isExamOnly ? 'Locked' : '-'}
                                                           title={((getScoreForComponent(result, comp.id) ?? 0) > (comp.maxScore || 100)) ? `Max: ${comp.maxScore}` : ''}
                                                       />
                                                   </td>
                                               ))
                                           )}
                                           <td className="px-4 py-4 text-center font-bold text-slate-900 dark:text-white">
                                               {result.id.startsWith('temp_') ? '-' : (
                                                   <span className="flex flex-col items-center gap-0.5">
                                                       <span>{result.score}</span>
                                                       {isTrail && result.score <= 50 && !result.id.startsWith('temp_') && (
                                                           <span className="text-[8px] font-black text-amber-600 uppercase tracking-wider">capped</span>
                                                       )}
                                                   </span>
                                               )}
                                           </td>
                                           {isTutor && !isSelectedResitCourse ? <td className="px-4 py-4 text-center font-bold text-slate-500 bg-slate-50 dark:bg-slate-900/50">{caTotal === '0.0' ? '-' : caTotal}</td> : <td className={`px-4 py-4 text-center font-bold ${result.grade === 'F' && !result.id.startsWith('temp_') ? 'text-red-600' : 'text-slate-700 dark:text-slate-300'}`}>{result.id.startsWith('temp_') ? '-' : result.grade}</td>}
                                           <td className="px-4 py-4">
                                               <Badge variant={[ResultStatus.PUBLISHED, ResultStatus.APPROVED, ResultStatus.DEPT_APPROVED, ResultStatus.PRINCIPAL_APPROVED].includes(result.status) ? 'success' : result.status === ResultStatus.SUBMITTED ? 'info' : 'neutral'} size="sm">{result.status}</Badge>
                                               {result.status === ResultStatus.DRAFT && result.returnReason && (
                                                 <div className="flex items-start gap-1 mt-1 text-amber-700 dark:text-amber-400">
                                                   <i className="fa-solid fa-triangle-exclamation text-[10px] mt-0.5 shrink-0"></i>
                                                   <span className="text-[11px] leading-tight">Returned: {result.returnReason}</span>
                                                 </div>
                                               )}
                                           </td>
                                       </tr>
                                   );
                               })}
                           </tbody>
                       </table>
                   </div>
               )}
               {tableData.length > 0 && (
                   <div className="p-4 border-t border-[#bec9c5]/70 dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900/50 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sticky bottom-0 z-20">
                       {isDirty && (
                           <span className="flex items-center gap-2 text-xs font-medium text-amber-600 dark:text-amber-400">
                               <span className="w-2 h-2 bg-amber-500 rounded-full animate-pulse"></span>
                               Unsaved changes
                           </span>
                       )}
                       {!isDirty && <span />}
                       <div className="flex flex-wrap gap-3">
                       <Button variant="outline" onClick={() => handleBatchSave(ResultStatus.DRAFT)} loading={isSaving} icon="fa-solid fa-floppy-disk" size="lg">
                           {isSaving ? 'Processing...' : 'Save as Draft'}
                       </Button>
                       {isTutor ? (
                            <Button variant="primary" onClick={() => handleBatchSave(ResultStatus.SUBMITTED)} loading={isSaving} icon="fa-solid fa-paper-plane" size="lg" className="font-black uppercase tracking-wider shadow-lg shadow-brand-500/20">
                                {isSaving ? 'Releasing...' : 'Release Results'}
                            </Button>
                        ) : (
                            <Button variant="primary" onClick={() => handleBatchSave(ResultStatus.SUBMITTED)} loading={isSaving} icon="fa-solid fa-paper-plane" size="lg" className="font-black uppercase tracking-wider shadow-lg shadow-brand-500/20">
                                {isSaving ? 'Releasing...' : 'Release Results'}
                            </Button>
                        )}
                       </div>
                   </div>
               )}
          </Card>
      <UnsavedChangesModal isOpen={isBlocked} onConfirm={confirmLeave} onCancel={cancelLeave} />
      {confirmConfig && (
        <ConfirmDialog
          isOpen={!!confirmConfig}
          title={confirmConfig.title}
          message={confirmConfig.message}
          variant={confirmConfig.variant}
          onConfirm={async () => {
            if (pendingAction) await pendingAction();
            setConfirmConfig(null);
            setPendingAction(null);
          }}
          onCancel={() => {
            setConfirmConfig(null);
            setPendingAction(null);
          }}
        />
      )}
      </div>
  );
}

export default ResultsEntry;
