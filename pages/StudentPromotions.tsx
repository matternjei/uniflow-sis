import React, { useState, useEffect } from 'react';
import { STUDENTS_LIST_MOCK } from '../services/mockData';
import { Student, AcademicStanding, UserRole, getGraduatingLevel } from '../types';
import { useAuth } from '../context/AuthContext';
import { Navigate } from 'react-router-dom';
import {
    fetchStudents,
    updateStudentAcademicStanding,
    promoteStudent,
    graduateStudent,
    checkPromotionEligibility,
    checkGraduationEligibility,
    getClearanceRecord,
    EligibilityResult
} from '../services/firebaseService';
import { useToast } from '../components/Toast';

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
  const [checkingId, setCheckingId] = useState<string | null>(null);
  
  // Security Check
  if (user?.role !== UserRole.HOD && user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  // --- LOGIC FROM PDF RULES ---
  const calculateSuggestedStanding = (student: Student): AcademicStanding => {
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

  useEffect(() => {
    const loadStudents = async () => {
        setLoading(true);
        try {
            const fetchedStudents = await fetchStudents();
            let processedStudents: StudentWithSuggestion[];
            if (fetchedStudents.length > 0) {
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
            } else {
                processedStudents = STUDENTS_LIST_MOCK.map(student => ({
                    ...student,
                    suggestedStanding: calculateSuggestedStanding(student)
                }));
            }
            setStudents(processedStudents);
        } catch (error) {
            console.error('Failed to load students:', error);
        } finally {
            setLoading(false);
        }
    };
    loadStudents();
  }, []);

  const handleAction = async (studentId: string, newStatus: AcademicStanding, reason: string) => {
    if (!window.confirm(`Are you sure you want to change status to ${newStatus}? Reason: ${reason}`)) return;
    setSavingId(studentId);
    try {
        await updateStudentAcademicStanding(studentId, newStatus);
        setStudents(prev => prev.map(s => s.id === studentId ? {
            ...s,
            academicStanding: newStatus,
            isDeferred: newStatus === AcademicStanding.DEFERRED ? true : (newStatus === AcademicStanding.GOOD_STANDING ? false : s.isDeferred)
        } : s));
    } catch (err) {
        console.error('Failed to update standing:', err);
        showToast('Failed to save. Please try again.', 'error');
    } finally {
        setSavingId(null);
    }
  };

  const handleRejoin = async (studentId: string) => {
      if (!window.confirm("Student reported later? Restore to Good Standing?")) return;
      setSavingId(studentId);
      try {
          await updateStudentAcademicStanding(studentId, AcademicStanding.GOOD_STANDING);
          setStudents(prev => prev.map(s => s.id === studentId ? {
              ...s,
              academicStanding: AcademicStanding.GOOD_STANDING,
              isDeferred: false,
              status: 'Active' as const
          } : s));
      } catch (err) {
          console.error('Failed to restore standing:', err);
          showToast('Failed to save. Please try again.', 'error');
      } finally {
          setSavingId(null);
      }
  };

  const handleCheckEligibility = async (student: StudentWithSuggestion, type: 'promote' | 'graduate') => {
      setCheckingId(student.id);
      try {
          const result = type === 'promote'
              ? await checkPromotionEligibility(student.id, student)
              : await checkGraduationEligibility(student.id, student);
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
              await promoteStudent(eligibilityModal.studentId);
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
              await graduateStudent(eligibilityModal.studentId);
              setStudents(prev => prev.map(s => s.id === eligibilityModal.studentId
                  ? { ...s, status: 'Alumni', academicStanding: AcademicStanding.GRADUATED }
                  : s));
          }
          setEligibilityModal(null);
      } catch (err: unknown) {
          showToast(err instanceof Error ? err.message : 'Action failed. Please try again.', 'error');
      } finally {
          setSavingId(null);
      }
  };

  // --- FILTER LOGIC ---
  const getFilteredStudents = () => {
    let result = students;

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
  const counts = {
      demoted: students.filter(s => s.academicStanding === AcademicStanding.REPEAT).length,
      withdrawn: students.filter(s => s.academicStanding === AcademicStanding.WITHDRAWN).length,
      deferred: students.filter(s => s.academicStanding === AcademicStanding.DEFERRED).length,
      firstClass: students.filter(s => getDegreeClassification(s.cgpa) === 'FIRST_CLASS').length,
      secondUpper: students.filter(s => getDegreeClassification(s.cgpa) === 'SECOND_UPPER').length,
      secondLower: students.filter(s => getDegreeClassification(s.cgpa) === 'SECOND_LOWER').length,
      thirdClass: students.filter(s => getDegreeClassification(s.cgpa) === 'THIRD_CLASS').length,
  };

  const getStatusBadge = (status: AcademicStanding) => {
    switch (status) {
        case AcademicStanding.GOOD_STANDING: return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300';
        case AcademicStanding.REPEAT: return 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300';
        case AcademicStanding.WITHDRAWN: return 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300';
        case AcademicStanding.BARRED_EXAM: return 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300';
        case AcademicStanding.DEFERRED: return 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300';
        case AcademicStanding.GRADUATED: return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300';
        default: return 'bg-slate-100 text-slate-800';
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

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] animate-fade-in">
      <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
      <p className="text-slate-500 font-medium">Loading student records...</p>
    </div>
  );

  return (
    <div className="space-y-6">

      {/* ELIGIBILITY MODAL */}
      {eligibilityModal && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setEligibilityModal(null)} />
          <div className="relative bg-white dark:bg-slate-900 rounded-xl max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-center gap-3 mb-1">
              <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${eligibilityModal.type === 'graduate' ? 'bg-emerald-100' : 'bg-brand-100'}`}>
                <i className={`fa-solid ${eligibilityModal.type === 'graduate' ? 'fa-graduation-cap text-emerald-600' : 'fa-arrow-up text-brand-600'}`}></i>
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  {eligibilityModal.type === 'graduate' ? 'Graduation Check' : 'Promotion Check'}
                </h3>
                <p className="text-sm text-slate-500">{eligibilityModal.studentName}</p>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              {eligibilityModal.result.checks.map((check, i) => (
                <div key={i} className={`flex items-start gap-3 p-2.5 rounded-lg text-sm ${check.passed ? 'bg-emerald-50 dark:bg-emerald-900/20' : 'bg-red-50 dark:bg-red-900/20'}`}>
                  <i className={`fa-solid mt-0.5 shrink-0 ${check.passed ? 'fa-circle-check text-emerald-600' : 'fa-circle-xmark text-red-500'}`}></i>
                  <div>
                    <p className={`font-semibold ${check.passed ? 'text-emerald-800 dark:text-emerald-300' : 'text-red-700 dark:text-red-400'}`}>{check.label}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{check.detail}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 flex gap-3">
              <button onClick={() => setEligibilityModal(null)} className="flex-1 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg font-bold text-sm">
                Cancel
              </button>
              <button
                onClick={handleConfirmAction}
                disabled={!eligibilityModal.result.eligible || savingId === eligibilityModal.studentId}
                className={`flex-1 py-2.5 rounded-lg font-bold text-sm text-white flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed ${eligibilityModal.type === 'graduate' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-brand-600 hover:bg-brand-700'}`}
              >
                {savingId === eligibilityModal.studentId
                  ? <><i className="fa-solid fa-spinner fa-spin"></i> Processing...</>
                  : eligibilityModal.result.eligible
                    ? <><i className={`fa-solid ${eligibilityModal.type === 'graduate' ? 'fa-graduation-cap' : 'fa-arrow-up'}`}></i> Confirm {eligibilityModal.type === 'graduate' ? 'Graduation' : 'Promotion'}</>
                    : <><i className="fa-solid fa-lock"></i> Not Eligible</>
                }
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Promotions & Demotions</h1>
          <p className="text-slate-500">Manage academic standing and view degree classifications.</p>
        </div>
        <div className="flex gap-2">
            <button onClick={() => window.print()} className="px-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition shadow-sm">
                <i className="fa-solid fa-print mr-2"></i> Print List
            </button>
        </div>
      </div>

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
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 p-4">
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
                <button 
                    onClick={() => setActiveFilter('ALL')}
                    className="px-3 py-2 text-sm text-slate-500 hover:text-slate-700 underline"
                >
                    Clear Filter
                </button>
            )}
         </div>
      </div>

      <div className="grid grid-cols-1 gap-6">
         {filteredStudents.length === 0 ? (
             <div className="text-center py-10 bg-white dark:bg-slate-800 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
                 <p className="text-slate-500">No students found matching the selected criteria.</p>
             </div>
         ) : (
            filteredStudents.map((student) => {
                const suggested = student.suggestedStanding;
                const isMatch = suggested === student.academicStanding;
                const degreeClass = getDegreeClassification(student.cgpa);
                
                return (
                    <div key={student.id} className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden flex flex-col md:flex-row">
                        {/* Student Info */}
                        <div className="p-6 flex-1 border-b md:border-b-0 md:border-r border-slate-100 dark:border-slate-700">
                            <div className="flex items-start justify-between">
                                <div className="flex items-center gap-4">
                                    <img src={student.avatarUrl || `https://ui-avatars.com/api/?name=${student.name}`} alt="" className="w-16 h-16 rounded-full bg-slate-200 object-cover" />
                                    <div>
                                        <h3 className="text-lg font-bold text-slate-900 dark:text-white">{student.name}</h3>
                                        <p className="text-sm text-slate-500">{student.studentId} • {student.department || 'Nursing'}</p>
                                        <div className="mt-2 flex gap-2 flex-wrap">
                                            <span className={`px-2 py-1 rounded-md text-xs font-bold uppercase ${getStatusBadge(student.academicStanding)}`}>
                                                {student.academicStanding.replace('_', ' ')}
                                            </span>
                                            <span className="px-2 py-1 rounded-md text-xs font-bold uppercase bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-600">
                                                {degreeClass.replace('_', ' ')}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            
                            {/* Metrics */}
                            <div className="grid grid-cols-3 gap-4 mt-6">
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
                                    
                                    <button
                                        onClick={() => handleAction(student.id, suggested, 'Auto-detected rule violation')}
                                        disabled={savingId === student.id}
                                        className="mt-2 w-full py-1 bg-amber-100 text-amber-700 hover:bg-amber-200 rounded font-bold disabled:opacity-50"
                                    >
                                        Apply {suggested.replace('_', ' ')}
                                    </button>
                                </div>
                            )}

                            {/* Promote / Graduate */}
                            {(() => {
                                const finalLevel = getGraduatingLevel(student.program);
                                const isAtFinalLevel = (student.level ?? 100) >= finalLevel;
                                const isAlreadyGraduated = student.academicStanding === AcademicStanding.GRADUATED || student.status === 'Alumni';
                                return !isAlreadyGraduated && (
                                    <button
                                        onClick={() => handleCheckEligibility(student, isAtFinalLevel ? 'graduate' : 'promote')}
                                        disabled={savingId === student.id || checkingId === student.id}
                                        className={`w-full py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 text-white shadow-sm ${isAtFinalLevel ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-brand-600 hover:bg-brand-700'}`}
                                    >
                                        {checkingId === student.id
                                            ? <><i className="fa-solid fa-spinner fa-spin"></i> Checking...</>
                                            : isAtFinalLevel
                                                ? <><i className="fa-solid fa-graduation-cap"></i> Graduate Student</>
                                                : <><i className="fa-solid fa-arrow-up"></i> Promote to Level {(student.level ?? 100) + 100}</>
                                        }
                                    </button>
                                );
                            })()}

                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    onClick={() => handleAction(student.id, AcademicStanding.REPEAT, 'Manual Demotion')}
                                    disabled={savingId === student.id}
                                    className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700 rounded text-xs font-medium text-slate-700 dark:text-slate-300 disabled:opacity-50"
                                >
                                    {savingId === student.id ? <i className="fa-solid fa-spinner fa-spin"></i> : 'Force Repeat'}
                                </button>
                                <button
                                    onClick={() => handleAction(student.id, AcademicStanding.WITHDRAWN, 'Manual Withdrawal')}
                                    disabled={savingId === student.id}
                                    className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700 rounded text-xs font-medium text-red-600 disabled:opacity-50"
                                >
                                    Withdraw
                                </button>
                                <button
                                    onClick={() => handleAction(student.id, AcademicStanding.DEFERRED, 'Student Request')}
                                    disabled={savingId === student.id}
                                    className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700 rounded text-xs font-medium text-blue-600 disabled:opacity-50"
                                >
                                    Defer
                                </button>
                                <button
                                    onClick={() => handleRejoin(student.id)}
                                    disabled={savingId === student.id}
                                    className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700 rounded text-xs font-medium text-emerald-600 disabled:opacity-50"
                                >
                                    Rejoin
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })
         )}
      </div>
    </div>
  );
};

export default StudentPromotions;