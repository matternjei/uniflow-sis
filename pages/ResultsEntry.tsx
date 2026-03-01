import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, ResultStatus, AcademicResult, Student, CourseOffering, RegistrationType, AcademicStanding, AuditAction, RegistrationStatus, AssessmentComponent, CourseConfig } from '../types';
import { logAudit } from '../services/auditService';
import {
    fetchStudents,
    fetchActiveCoursesForEntry,
    fetchCourseResults,
    bulkUploadResults,
    fetchCourseConfig,
    saveCourseConfig,
    fetchCourseRegistrations,
    updateStudentGPA,
    SystemIntegrity,
    fetchAllRegistrationCounts,
    clearReturnReasonForResults,
    calculateOsceTotal,
    getAssessmentComponents,
    saveAssessmentComponents,
    validateComponentWeights,
    DEFAULT_ASSESSMENT_COMPONENTS
} from '../services/firebaseService';
import { generateSignedTemplate, parseSecureCSV } from '../services/csvService';
import { useLocation } from 'react-router-dom';
import { useToast } from '../components/Toast';

interface EnrolledStudentMetadata {
    studentId: string;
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
  const [regCounts, setRegCounts] = useState<Record<string, number>>({});
  
  // UI States
  const [selectedBulkCourseId, setSelectedBulkCourseId] = useState<string>('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  
  // Validation UI State
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [showErrorModal, setShowErrorModal] = useState(false);
  
  // Searchable Select State
  const [courseSearchTerm, setCourseSearchTerm] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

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

  // Configuration for Max Scores
  const [courseConfig, setCourseConfig] = useState({
      quizMax: 100,
      midsemMax: 100,
      examMax: 100
  });
  
  // Weights
  const WEIGHT_QUIZ = 15;
  const WEIGHT_MIDSEM = 25;
  const WEIGHT_EXAM = 60;

  const isTutor = user?.role === UserRole.TUTOR;
  const isHODOrAdmin = user?.role === UserRole.HOD || user?.role === UserRole.ADMIN;

  // Vacation Practicum courses use a single exam score (100% weight, no quiz/midsem)
  const selectedCourseObj = courseList.find(c => c.id === selectedBulkCourseId);
  const isVacationPracticum = selectedCourseObj?.course.code.startsWith('VP ') ?? false;

  // --- ACADEMIC YEAR HELPER ---
  const getAcademicYearLabel = (course: CourseOffering) => {
      return `${course.year}/${course.year + 1}`;
  };

  // --- ERROR HELPER ---
  const getErrorMessage = (error: any): string => {
      if (!error) return "An unknown error occurred.";
      if (error.code === 'permission-denied') return "Access denied. Database rules blocked this request.";
      if (error.code === 'unavailable') return "Network unavailable. Please check your internet connection.";
      if (error instanceof Error) return error.message;
      return "An unexpected error occurred. Please try again.";
  };


  // --- 1. INITIAL DATA LOADING ---
  useEffect(() => {
     const initData = async () => {
         setLoading(true);
         try {
             const fetchedStudents = await fetchStudents();
             setAllStudents(fetchedStudents);

             if (user) {
                 const [activeCourses, counts] = await Promise.all([
                     fetchActiveCoursesForEntry(user.role, user.id),
                     fetchAllRegistrationCounts()
                 ]);
                 
                 setCourseList(activeCourses);
                 setRegCounts(counts);

                 const preSelectedId = location.state?.courseId;
                 if (preSelectedId) {
                     const matched = activeCourses.find(c => c.id === preSelectedId);
                     if (matched) handleCourseSelect(matched);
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
              const selectedCourse = courseList.find(c => c.id === selectedBulkCourseId);
              if (selectedCourse) {
                  const [config, courseResults, regData, comps] = await Promise.all([
                      fetchCourseConfig(selectedBulkCourseId),
                      fetchCourseResults(selectedCourse.course.code),
                      fetchCourseRegistrations(selectedBulkCourseId),
                      getAssessmentComponents(selectedBulkCourseId)
                  ]);

                  if (cancelled) return;

                  if (config) setCourseConfig(config as CourseConfig);
                  else setCourseConfig({ quizMax: 100, midsemMax: 100, examMax: 100 });

                  const resolvedComps = comps.components;
                  setAssessmentComponents(resolvedComps);
                  setEditingComponents(resolvedComps);

                  setResults(courseResults);
                  setEnrolledStudentData(regData);
              }
          } catch (error) {
              if (!cancelled) showToast(getErrorMessage(error), 'error');
          } finally {
              if (!cancelled) setLoading(false);
          }
      };
      loadCourseData();
      return () => { cancelled = true; };
  }, [selectedBulkCourseId, courseList]);

  // --- COMBOBOX HELPERS ---
  const handleCourseSelect = (course: CourseOffering) => {
      setSelectedBulkCourseId(course.id);
      setCourseSearchTerm(`${course.course.code} - ${course.course.title}`);
      setIsDropdownOpen(false);
      setSelectedFile(null);
  };

  const filteredCourses = courseList.filter(c => {
      const search = courseSearchTerm.toLowerCase();
      const matchesSearch = c.course.code.toLowerCase().includes(search) || c.course.title.toLowerCase().includes(search);
      return matchesSearch && (regCounts[c.id] || 0) > 0;
  });

  const enrolledStudents = useMemo(() => {
      if (!selectedBulkCourseId) return [];
      return enrolledStudentData.map(reg => {
          const student = allStudents.find(s => s.id === reg.studentId || s.studentId === reg.studentId);
          return student ? { ...student, registrationType: reg.registrationType, registrationStatus: reg.registrationStatus } : {
              id: reg.studentId,
              studentId: reg.studentId,
              name: `Student ${reg.studentId} (Profile Missing)`,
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
      if (vp) {
          // VP: single score, 100% weight on exam field
          total = Math.round((e / (cfg.examMax || 100)) * 100);
          eW = total;
      } else {
          qW = (q / (cfg.quizMax || 100)) * WEIGHT_QUIZ;
          mW = (m / (cfg.midsemMax || 100)) * WEIGHT_MIDSEM;
          eW = (e / (cfg.examMax || 100)) * WEIGHT_EXAM;
          total = Math.round(qW + mW + eW);
      }
      // TRAIL (resit) registrations are capped at 50 — maximum grade D
      if (trail) total = Math.min(total, 50);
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
    if (vp) {
      total = Math.round(((result.examScore ?? 0) / (courseConfig.examMax || 100)) * 100);
    } else {
      for (const comp of comps) {
        const raw = getScoreForComponent(result, comp.id) ?? 0;
        total += (raw / (comp.maxScore || 100)) * comp.weight;
      }
      total = Math.round(total);
    }
    if (trail) total = Math.min(total, 50);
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
    if (!selectedBulkCourseId || (isTutor && isExamOnly)) return;
      const course = courseList.find(c => c.id === selectedBulkCourseId);
      if (!course) return;

      const numVal = valueStr === '' ? undefined : parseFloat(valueStr);
      if (numVal !== undefined && (isNaN(numVal) || numVal < 0)) return;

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
      const isTrail = studentMeta?.registrationType === RegistrationType.TRAIL;
      const { total, grade } = calcComponentTotal(entry, assessmentComponents, isTrail, isVacationPracticum);
      entry.score = total; entry.grade = grade;
      setResults(newResults);
  };

  const handleBatchSave = async (targetStatus: ResultStatus) => {
      const selectedCourse = courseList.find(c => c.id === selectedBulkCourseId);
      if (!selectedCourse) return;

      // Validate assessment component weights sum to 100
      if (!isVacationPracticum) {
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
                  if (targetStatus === ResultStatus.DRAFT)     return currentStatus === ResultStatus.DRAFT;
                  if (targetStatus === ResultStatus.SUBMITTED) return currentStatus === ResultStatus.DRAFT;
                  if (targetStatus === ResultStatus.APPROVED)  return currentStatus === ResultStatus.SUBMITTED;
                  return false;
              })
      );

      if (eligibleStudentIds.size === 0) {
          showToast(
              targetStatus === ResultStatus.DRAFT
                  ? "No draft entries to save."
                  : targetStatus === ResultStatus.SUBMITTED
                  ? "No draft results to submit. Already submitted or approved."
                  : "No submitted results to approve.",
              'error'
          );
          return;
      }

      if (targetStatus === ResultStatus.SUBMITTED &&
          !window.confirm(`Submit ${eligibleStudentIds.size} result(s) for HOD approval? CA scores will become visible to students.`)) {
          return;
      }
      if (targetStatus === ResultStatus.APPROVED &&
          !window.confirm(`Approve ${eligibleStudentIds.size} submitted result(s)? They will be ready to publish.`)) {
          return;
      }

      setIsSaving(true);
      const toastMsg = targetStatus === ResultStatus.DRAFT
          ? "Saving draft..."
          : targetStatus === ResultStatus.SUBMITTED
          ? "Submitting for approval..."
          : "Approving results...";
      showToast(toastMsg, 'loading');

      try {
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
                  const { returnReason: _rr, returnedAt: _ra, returnedBy: _rb, ...cleanBase } = base;

                  // Apply TRAIL cap: resit scores must not exceed 50 (grade D)
                  const studentMeta = enrolledStudentData.find(r => r.studentId === sId);
                  const regType = studentMeta?.registrationType ?? RegistrationType.REGULAR;
                  const isTrail = regType === RegistrationType.TRAIL;
                  const { total: cappedScore, grade: cappedGrade } = calcComponentTotal(
                      cleanBase as AcademicResult, assessmentComponents, isTrail, isVacationPracticum
                  );

                  const updated: AcademicResult = {
                      ...cleanBase,
                      score: cappedScore,
                      grade: cappedGrade,
                      registrationType: regType,
                      status: targetStatus,
                      isCAPublished: targetStatus === ResultStatus.SUBMITTED
                          || targetStatus === ResultStatus.APPROVED
                          || targetStatus === ResultStatus.PUBLISHED,
                      // Store the max scores so Approvals can recalculate totals
                      // correctly without needing to fetch courseConfig separately.
                      quizMax: courseConfig.quizMax,
                      midsemMax: courseConfig.midsemMax,
                      examMax: courseConfig.examMax,
                  };
                  return updated;
              });

          const semesterId = `${selectedCourse.year}_${selectedCourse.year + 1}_${selectedCourse.semester}`.replace(/[\/\s]/g, '_');
          await bulkUploadResults(batchResults, semesterId);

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

          const successMsg = targetStatus === ResultStatus.DRAFT
              ? `Draft saved for ${batchResults.length} student(s).`
              : targetStatus === ResultStatus.SUBMITTED
              ? `${batchResults.length} result(s) submitted for HOD approval.`
              : `${batchResults.length} result(s) approved. HOD can now publish.`;
          showToast(successMsg, 'success');
      } catch (error) {
          showToast(getErrorMessage(error), 'error');
      } finally {
          setIsSaving(false);
      }
  };

  const handleMaxScoreChange = async (type: 'quizMax' | 'midsemMax' | 'examMax', value: string) => {
      const numVal = parseFloat(value);
      if (isNaN(numVal) || numVal <= 0) return; 
      const newConfig = { ...courseConfig, [type]: numVal };
      setCourseConfig(newConfig);
      if (selectedBulkCourseId) {
          saveCourseConfig(selectedBulkCourseId, newConfig).catch(console.error);
          const course = courseList.find(c => c.id === selectedBulkCourseId);
          if (course) {
              setResults(prev => prev.map(r => {
                  if (r.courseCode === course.course.code) {
                      const { total, grade } = calculateTotalAndGrade(r.quizScore, r.midsemScore, r.examScore, newConfig, isVacationPracticum);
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
      const isTrail = studentMeta?.registrationType === RegistrationType.TRAIL;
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
          const isTrail = regType === RegistrationType.TRAIL;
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
      <div className="space-y-6 pb-20 relative">
          {/* Configure Scoring Modal (P3-T1) */}
          {showScoringConfig && (
            <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowScoringConfig(false)} />
              <div className="relative bg-white dark:bg-slate-900 rounded-xl max-w-lg w-full p-6 shadow-2xl flex flex-col max-h-[90vh]">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-full bg-brand-100 dark:bg-brand-900/30 flex items-center justify-center shrink-0">
                    <i className="fa-solid fa-sliders text-brand-600 text-lg"></i>
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">Configure Scoring</h3>
                    <p className="text-xs text-slate-500">Edit assessment components for this course. Weights must sum to 100.</p>
                  </div>
                  <button onClick={() => setShowScoringConfig(false)} className="ml-auto text-slate-400 hover:text-slate-700"><i className="fa-solid fa-xmark text-lg"></i></button>
                </div>
                <div className="flex-1 overflow-y-auto space-y-3 mb-4">
                  {[...editingComponents].sort((a, b) => a.order - b.order).map((comp, idx) => (
                    <div key={comp.id} className="flex items-center gap-2 p-3 bg-slate-50 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
                      <span className="text-xs text-slate-400 w-5 text-center">{idx + 1}</span>
                      <input
                        className="flex-1 px-2 py-1 text-sm border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                        value={comp.label}
                        placeholder="Label"
                        onChange={e => setEditingComponents(prev => prev.map(c => c.id === comp.id ? { ...c, label: e.target.value } : c))}
                      />
                      <div className="flex items-center gap-1">
                        <input
                          type="number" min="0" max="100"
                          className="w-16 px-2 py-1 text-sm border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 text-center"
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
                    className="w-full py-2 border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-lg text-sm text-slate-500 hover:border-brand-400 hover:text-brand-600 transition"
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
                <div className="flex gap-3">
                  <button onClick={() => setShowScoringConfig(false)} className="flex-1 py-2.5 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg font-bold hover:bg-slate-300 dark:hover:bg-slate-600 transition">Cancel</button>
                  <button onClick={handleSaveComponentConfig} disabled={compConfigSaving} className="flex-1 py-2.5 bg-brand-600 text-white rounded-lg font-bold hover:bg-brand-700 transition disabled:opacity-50">
                    {compConfigSaving ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : <i className="fa-solid fa-floppy-disk mr-2"></i>}
                    Save Config
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* VALIDATION MODAL */}
          {/* OSCE Import Preview Modal */}
          {showOsceModal && (
            <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowOsceModal(false)} />
              <div className="relative bg-white dark:bg-slate-900 rounded-xl max-w-lg w-full p-6 shadow-2xl flex flex-col max-h-[80vh]">
                <div className="flex items-center gap-3 mb-4 text-purple-600">
                  <div className="w-10 h-10 rounded-full bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center shrink-0">
                    <i className="fa-solid fa-stethoscope text-lg"></i>
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">OSCE Scores Preview</h3>
                    <p className="text-xs text-slate-500">Totals calculated across all OSCE stations for this course.</p>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto mb-4">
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
                </div>
                {oscePreview.some(r => r.osceTotal !== null) && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                    Clicking <strong>Apply Scores</strong> will populate the exam score column with these OSCE totals. You can review and edit before saving.
                  </p>
                )}
                <div className="flex gap-3">
                  <button
                    onClick={() => setShowOsceModal(false)}
                    className="flex-1 py-2.5 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg font-bold hover:bg-slate-300 dark:hover:bg-slate-600 transition"
                  >
                    Cancel
                  </button>
                  {oscePreview.some(r => r.osceTotal !== null) && (
                    <button
                      onClick={handleApplyOsceScores}
                      className="flex-1 py-2.5 bg-purple-600 text-white rounded-lg font-bold hover:bg-purple-700 transition"
                    >
                      <i className="fa-solid fa-download mr-2"></i>Apply Scores
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {showErrorModal && (
            <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
                <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowErrorModal(false)} />
                <div className="relative bg-white dark:bg-slate-900 rounded-xl max-w-lg w-full p-6 shadow-2xl animate-zoom-in flex flex-col max-h-[80vh]">
                    <div className="flex items-center gap-3 mb-4 text-red-600">
                        <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center shrink-0"><i className="fa-solid fa-triangle-exclamation text-lg"></i></div>
                        <h3 className="text-lg font-bold">Import Blocked: Errors Found</h3>
                    </div>
                    <div className="flex-1 overflow-y-auto bg-red-50 dark:bg-red-900/10 p-4 rounded-lg border border-red-100 dark:border-red-900/30 mb-4">
                        <ul className="list-disc pl-4 space-y-2">
                            {uploadErrors.map((err, idx) => <li key={idx} className="text-xs font-medium text-red-700 dark:text-red-400 leading-snug">{err}</li>)}
                        </ul>
                    </div>
                    <button onClick={() => setShowErrorModal(false)} className="w-full py-2.5 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg font-bold">Close</button>
                </div>
            </div>
          )}

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Results Entry</h1>
              <p className="text-slate-500">Cloud-synchronized grading and publication portal.</p>
            </div>
          </div>
          
          <div className="bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col lg:flex-row gap-4 items-start lg:items-center justify-between relative z-20">
              <div className="w-full lg:w-1/3 relative">
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Target Course</label>
                  <div className="relative">
                      <div className="flex items-center w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 focus-within:ring-2 focus-within:ring-brand-500" onClick={() => { searchInputRef.current?.focus(); setIsDropdownOpen(true); }}>
                          <i className="fa-solid fa-magnifying-glass text-slate-400 mr-2 text-sm"></i>
                          <input ref={searchInputRef} type="text" value={courseSearchTerm} onChange={(e) => { setCourseSearchTerm(e.target.value); setIsDropdownOpen(true); }} onFocus={() => setIsDropdownOpen(true)} className="w-full bg-transparent outline-none text-sm text-slate-900 dark:text-white" placeholder="Search course code..." />
                          <i className={`fa-solid fa-chevron-down text-slate-400 text-xs ml-2 transition-transform ${isDropdownOpen ? 'rotate-180' : ''}`}></i>
                      </div>
                      {isDropdownOpen && (
                          <div ref={dropdownRef} className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl max-h-60 overflow-y-auto z-50">
                              {filteredCourses.length === 0 ? <div className="p-3 text-center text-sm text-slate-500">No active matches.</div> : filteredCourses.map(c => (
                                  <button key={c.id} onClick={() => handleCourseSelect(c)} className={`w-full text-left px-4 py-3 text-sm hover:bg-slate-50 dark:hover:bg-slate-800 transition flex items-center justify-between group ${selectedBulkCourseId === c.id ? 'bg-brand-50 dark:bg-brand-900/20' : ''}`}>
                                      <div><span className="font-bold text-slate-900 dark:text-white block group-hover:text-brand-600">{c.course.code}</span><span className="text-xs text-slate-500">{c.course.title}</span></div>
                                      {selectedBulkCourseId === c.id && <i className="fa-solid fa-check text-brand-600"></i>}
                                  </button>
                              ))}
                          </div>
                      )}
                  </div>
              </div>
              
              <div className="flex items-center gap-2 w-full lg:w-auto flex-wrap">
                <input type="file" ref={csvInputRef} onChange={(e) => e.target.files?.[0] && setSelectedFile(e.target.files[0])} className="hidden" accept=".csv" />
                <button onClick={() => selectedBulkCourseId && handleDownloadTemplate()} disabled={!selectedBulkCourseId} className="px-4 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition disabled:opacity-50 flex items-center gap-2 text-sm font-medium"><i className="fa-solid fa-download"></i> Template</button>
                {!selectedFile ? <button onClick={() => selectedBulkCourseId && csvInputRef.current?.click()} disabled={!selectedBulkCourseId} className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-200 transition disabled:opacity-50 flex items-center gap-2 text-sm font-medium"><i className="fa-solid fa-upload"></i> Import CSV</button> :
                <button onClick={handleConfirmUpload} disabled={isSaving} className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition flex items-center gap-2 shadow-sm disabled:opacity-50 text-sm font-bold">{isSaving ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-check"></i>} Confirm {selectedFile.name}</button>}
                <button
                  onClick={handleImportOsceScore}
                  disabled={!selectedBulkCourseId || osceImporting}
                  className="px-4 py-2 bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 rounded-lg hover:bg-purple-200 dark:hover:bg-purple-900/50 transition disabled:opacity-50 flex items-center gap-2 text-sm font-medium"
                  title="Fetch OSCE totals for students in this course"
                >
                  {osceImporting ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-stethoscope"></i>}
                  Import OSCE Score
                </button>
                {isHODOrAdmin && selectedBulkCourseId && (
                  <button
                    onClick={() => { setEditingComponents(assessmentComponents); setCompWeightError(null); setShowScoringConfig(true); }}
                    className="px-4 py-2 bg-brand-50 dark:bg-brand-900/20 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800 rounded-lg hover:bg-brand-100 transition flex items-center gap-2 text-sm font-medium"
                    title="Configure assessment component weights for this course"
                  >
                    <i className="fa-solid fa-sliders"></i>
                    Configure Scoring
                  </button>
                )}
              </div>
          </div>

          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden relative z-10">
               {tableData.length === 0 ? (
                   <div className="p-12 text-center text-slate-500">
                       <i className="fa-solid fa-clipboard-list text-4xl mb-4 text-slate-300"></i>
                       <p>{selectedBulkCourseId ? "No students are currently registered." : "Select a course to load the grade sheet."}</p>
                   </div>
               ) : (
                   <div className="overflow-x-auto">
                       <table className="w-full text-left text-sm">
                           <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                               <tr>
                                   <th className="px-4 py-4 min-w-[180px]">Student ({enrolledStudents.length})</th>
                                   {isVacationPracticum ? (
                                       <th className="px-4 py-4 w-40 text-center bg-amber-50/50 dark:bg-amber-900/10">Practicum Score (100%)</th>
                                   ) : (
                                       [...assessmentComponents].sort((a, b) => a.order - b.order).map(comp => (
                                           <th key={comp.id} className={`px-4 py-4 w-32 text-center ${comp.isExamOnly ? 'bg-purple-50/50 dark:bg-purple-900/10' : 'bg-blue-50/50 dark:bg-blue-900/10'}`}>
                                               {comp.label} ({comp.weight}%)
                                           </th>
                                       ))
                                   )}
                                   <th className="px-4 py-4 w-20 text-center">Total</th>
                                   {isTutor ? <th className="px-4 py-4 w-24 text-center bg-slate-100 dark:bg-slate-800">Total CA (40%)</th> : <th className="px-4 py-4 w-16 text-center">Grade</th>}
                                   <th className="px-4 py-4">Status</th>
                               </tr>
                           </thead>
                           <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                               {tableData.map(({ student, result, caTotal, registrationType, isTrail, isDebarred }) => {
                                   // Tutors: locked once SUBMITTED (cannot edit after submission)
                                   // HOD/Admin: locked only once PUBLISHED (can still edit SUBMITTED/APPROVED rows)
                                   // Debarred students: always locked
                                   const isLocked = isDebarred || (isTutor
                                       ? [ResultStatus.SUBMITTED, ResultStatus.APPROVED, ResultStatus.PUBLISHED].includes(result.status)
                                       : result.status === ResultStatus.PUBLISHED);
                                   return (
                                       <tr key={student.id} className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 ${isTrail ? 'bg-amber-50/30 dark:bg-amber-900/5' : ''}`}>
                                           <td className="px-4 py-4">
                                               <div className="flex items-center gap-2">
                                                   <span className="font-medium text-slate-900 dark:text-white">{student.name}</span>
                                                   {isTrail && (
                                                       <span className="px-1.5 py-0.5 bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 text-[8px] font-black uppercase tracking-wider rounded">
                                                           RESIT
                                                       </span>
                                                   )}
                                                   {isDebarred && (
                                                       <span className="px-1.5 py-0.5 bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 text-[8px] font-black uppercase tracking-wider rounded">
                                                           DEBARRED
                                                       </span>
                                                   )}
                                               </div>
                                               <div className="text-xs text-slate-500">{student.studentId}</div>
                                           </td>
                                           {isVacationPracticum ? (
                                               <td className="px-4 py-4 text-center bg-amber-50/20">
                                                   <input
                                                       disabled={isLocked}
                                                       className="w-20 p-1.5 text-center border rounded bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-700 font-bold"
                                                       value={result.examScore ?? ''}
                                                       onChange={(e) => handleManualEntry(student.studentId || student.id, 'exam', e.target.value)}
                                                       type="number" min="0" max={courseConfig.examMax}
                                                       placeholder="-"
                                                   />
                                               </td>
                                           ) : (
                                               [...assessmentComponents].sort((a, b) => a.order - b.order).map(comp => (
                                                   <td key={comp.id} className={`px-4 py-4 text-center ${comp.isExamOnly ? 'bg-purple-50/20' : 'bg-blue-50/20'}`}>
                                                       <input
                                                           disabled={isLocked || (isTutor && !!comp.isExamOnly)}
                                                           className="w-16 p-1.5 text-center border rounded bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600"
                                                           value={getScoreForComponent(result, comp.id) ?? ''}
                                                           onChange={(e) => handleManualEntry(student.studentId || student.id, comp.id, e.target.value)}
                                                           type="number" min="0" max={comp.maxScore}
                                                           placeholder={isTutor && comp.isExamOnly ? 'Locked' : '-'}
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
                                           {isTutor ? <td className="px-4 py-4 text-center font-bold text-slate-500 bg-slate-50 dark:bg-slate-900/50">{caTotal === '0.0' ? '-' : caTotal}</td> : <td className={`px-4 py-4 text-center font-bold ${result.grade === 'F' && !result.id.startsWith('temp_') ? 'text-red-600' : 'text-slate-700 dark:text-slate-300'}`}>{result.id.startsWith('temp_') ? '-' : result.grade}</td>}
                                           <td className="px-4 py-4">
                                               <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${result.status === ResultStatus.PUBLISHED ? 'bg-green-100 text-green-700' : result.status === ResultStatus.SUBMITTED ? 'bg-purple-100 text-purple-700' : result.status === ResultStatus.APPROVED ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-700'}`}>{result.status}</span>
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
                   <div className="p-4 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 flex justify-end gap-3 sticky bottom-0 z-20">
                       <button onClick={() => handleBatchSave(ResultStatus.DRAFT)} disabled={isSaving} className="px-6 py-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-700 dark:text-slate-300 font-bold hover:bg-slate-50 transition flex items-center gap-2 shadow-sm disabled:opacity-50">
                           {isSaving ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-floppy-disk"></i>}
                           {isSaving ? 'Processing...' : 'Save as Draft'}
                       </button>
                       {isTutor ? (
                           <button onClick={() => handleBatchSave(ResultStatus.SUBMITTED)} disabled={isSaving} className="px-6 py-2.5 bg-brand-600 text-white rounded-lg font-black uppercase tracking-wider hover:bg-brand-700 transition flex items-center gap-2 shadow-lg shadow-brand-500/20 disabled:opacity-50">
                               {isSaving ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-paper-plane"></i>}
                               {isSaving ? 'Submitting...' : 'Submit for Approval'}
                           </button>
                       ) : (
                           <button onClick={() => handleBatchSave(ResultStatus.APPROVED)} disabled={isSaving} className="px-6 py-2.5 bg-emerald-600 text-white rounded-lg font-black uppercase tracking-wider hover:bg-emerald-700 transition flex items-center gap-2 shadow-lg shadow-emerald-500/20 disabled:opacity-50">
                               {isSaving ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-circle-check"></i>}
                               {isSaving ? 'Approving...' : 'Approve Results'}
                           </button>
                       )}
                   </div>
               )}
          </div>
      </div>
  );
}

export default ResultsEntry;
