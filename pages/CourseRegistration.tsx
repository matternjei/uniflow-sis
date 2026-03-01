
import React, { useState, useEffect, useMemo } from 'react';
import { COURSE_CATALOG_MOCK } from '../services/mockData';
import { UserRole, CourseOffering, AcademicResult, RegistrationType, Programme, User, SessionConfig } from '../types';
import { useAuth } from '../context/AuthContext';
import ApiErrorBanner from '../components/ApiErrorBanner';
import { ApiError } from '../services/apiClient';
import {
    saveStudentRegistrations,
    subscribeToStudentRegistrations,
    fetchAcademicConfig,
    saveAcademicConfig,
    fetchStudentRegisteredCourseIds,
    fetchStudentReferredCourses,
    fetchStudentResitCourseIds,
    fetchSessionConfig,
    saveSessionConfig,
    fetchProgrammes,
    fetchStaffUsers,
    checkPrerequisitesMet,
    checkHoldsForAction,
    fetchDepartments,
    getStudentBill,
} from '../services/firebaseService';
import { 
    mountCourseInstance, 
    fetchMountedMetadata, 
    getMountId,
    assignTutorToMountedCourse,
    unmountCourseInstance
} from '../services/courseService';
import { getCurrentAcademicYear } from '../utils/dateUtils';
import RegistrationStatus from '../components/dashboard/RegistrationStatus';
import CourseMounting from '../components/admin/CourseMounting';
import { useToast } from '../components/Toast';

const CourseRegistration: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isAdminOrHod = user?.role === UserRole.HOD || user?.role === UserRole.ADMIN;
  
  // UI State
  const [configMode, setConfigMode] = useState(false);
  const [selectedCourses, setSelectedCourses] = useState<string[]>([]);
  const [processing, setProcessing] = useState(false);
  const [isRegisteredInSession, setIsRegisteredInSession] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  // Django API error state — shown when VITE_USE_DJANGO_BACKEND=true and a request fails.
  const [apiError, setApiError] = useState<ApiError | null>(null);

  // Resit / Trail State
  const [referredCourses, setReferredCourses] = useState<AcademicResult[]>([]);
  const [selectedResitCourses, setSelectedResitCourses] = useState<string[]>([]);
  const [resitRegistered, setResitRegistered] = useState(false);
  const [resitProcessing, setResitProcessing] = useState(false);
  const [adminFilterType, setAdminFilterType] = useState<'ALL' | 'CORE' | 'ELECTIVE' | 'UNASSIGNED'>('ALL');

  // Academic Master Config (Active Session Pointer)
  const [masterConfig, setMasterConfig] = useState({
      academicYear: getCurrentAcademicYear(),
      semester: '1'
  });

  // Current Session Settings
  const [currentSessionConfig, setCurrentSessionConfig] = useState({
      isOpen: false,
      registrationCloseDate: ''
  });

  // Admin Workspace State
  const [targetYear, setTargetYear] = useState('');
  const [targetSemester, setTargetSemester] = useState('1');
  const [targetDeadline, setTargetDeadline] = useState('');
  const [targetIsOpen, setTargetIsOpen] = useState(false);
  const [targetProgrammeId, setTargetProgrammeId] = useState('');
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [staffUsers, setStaffUsers] = useState<User[]>([]);

  // Mounted Metadata
  const [mountedInstances, setMountedInstances] = useState<any[]>([]);
  const [adminChecklist, setAdminChecklist] = useState<string[]>([]);

  const loadGlobalData = async () => {
      try {
          const mConfig = await fetchAcademicConfig();
          const activeYear = mConfig.academicYear || getCurrentAcademicYear();
          const activeSem = mConfig.semester || '1';

          setMasterConfig({
              academicYear: activeYear,
              semester: activeSem
          });
          
          const sessionConf = await fetchSessionConfig(activeYear, activeSem);
          setCurrentSessionConfig(sessionConf as SessionConfig);

          const mountedData = await fetchMountedMetadata();
          setMountedInstances(mountedData.instances);

          let progs = await fetchProgrammes();
          // HOD only sees programmes in their department
          if (user?.role === UserRole.HOD) {
            const depts = await fetchDepartments();
            const hodDept = depts.find(d => d.hodId === user.id);
            if (hodDept) {
              progs = progs.filter(p => p.departmentId === hodDept.id);
            }
          }
          setProgrammes(progs);

          const staff = await fetchStaffUsers();
          setStaffUsers(staff);

          if (user?.role === UserRole.STUDENT) {
              const allRegs = await fetchStudentRegisteredCourseIds(user.id, activeYear, activeSem);
              const isRegistered = allRegs.length > 0;
              setIsRegisteredInSession(isRegistered);

              if (isRegistered) {
                  setSelectedCourses(allRegs);
              } else {
                  const currentMountedIds = mountedData.instances
                    .filter(inst => inst.academicYear === activeYear && inst.semester === activeSem)
                    .map(inst => inst.courseId);

                  const coreIds = COURSE_CATALOG_MOCK
                      .filter(c => currentMountedIds.includes(c.id) && c.type === 'CORE')
                      .map(c => c.id);
                  setSelectedCourses(coreIds);
              }

              // Load referred courses and existing resit registrations
              const [referred, existingResitIds] = await Promise.all([
                  fetchStudentReferredCourses(user.id),
                  fetchStudentResitCourseIds(user.id, activeYear, activeSem)
              ]);
              setReferredCourses(referred);
              if (existingResitIds.length > 0) {
                  setResitRegistered(true);
                  setSelectedResitCourses(existingResitIds);
              } else {
                  setResitRegistered(false);
                  setSelectedResitCourses([]);
              }
          }
      } catch (error) {
          // Surface Django API errors via banner; show toast for other errors.
          if (error instanceof ApiError) {
              setApiError(error);
          } else {
              showToast("Failed to sync records.", 'error');
          }
      } finally {
          setHasLoaded(true);
      }
  };

  useEffect(() => {
    if (configMode && targetYear) {
        const loadSessionConfig = async () => {
            const conf = await fetchSessionConfig(targetYear, targetSemester);
            setTargetDeadline(conf.registrationCloseDate || '');
            setTargetIsOpen(conf.isOpen);
        };
        loadSessionConfig();
    }
  }, [targetYear, targetSemester, configMode]);

  useEffect(() => {
    let unsubscribe: () => void;
    if (user) {
        loadGlobalData();
        if (user.role === UserRole.STUDENT) {
            unsubscribe = subscribeToStudentRegistrations(user.id, (ids) => {
                const registered = ids.length > 0;
                setIsRegisteredInSession(registered);
                if (registered) setSelectedCourses(ids);
            });
        }
    }
    return () => { if (unsubscribe) unsubscribe(); };
  }, [user]);

  const handleConfigSaveAndExit = async () => {
      setProcessing(true);
      try {
          await saveSessionConfig(targetYear, targetSemester, {
              isOpen: targetIsOpen,
              registrationCloseDate: targetDeadline
          });
          await saveAcademicConfig({
              academicYear: targetYear,
              semester: targetSemester
          });
          await loadGlobalData();
          showToast("Settings confirmed & session updated.");
          setConfigMode(false); 
      } catch (e) {
          showToast("Failed to save settings.", "error");
      } finally {
          setProcessing(false);
      }
  };

  const handleBatchMount = async () => {
      if (adminChecklist.length === 0 || !targetYear) return;
      setProcessing(true);
      try {
          await Promise.all(adminChecklist.map(id => {
              const course = COURSE_CATALOG_MOCK.find(c => c.id === id);
              return mountCourseInstance(targetYear, targetSemester, id, course?.type || 'CORE', "", targetProgrammeId);
          }));
          showToast(`Successfully mounted ${adminChecklist.length} courses. Assign tutors below.`);
          setAdminChecklist([]);
          loadGlobalData();
      } catch (e) {
          showToast("Mounting failed.", "error");
      } finally {
          setProcessing(false);
      }
  };

  const handleTutorAssignment = async (mountId: string, tutorId: string) => {
      try {
          await assignTutorToMountedCourse(mountId, tutorId);
          showToast("Tutor assigned successfully.");
          loadGlobalData();
      } catch (e) {
          showToast("Assignment failed.", "error");
      }
  };

  const handleUnmount = async (mountId: string) => {
      if (!window.confirm("Are you sure you want to unmount this course? Students will lose access.")) return;
      try {
          await unmountCourseInstance(mountId);
          showToast("Course unmounted.");
          loadGlobalData();
      } catch (e) {
          showToast("Failed to unmount.", "error");
      }
  };

  const handleRegister = async () => {
      if (selectedCourses.length === 0 || !user) return;
      setProcessing(true);
      try {
          // Check for active holds that block registration
          const holdCheck = await checkHoldsForAction(user.id, 'REGISTRATION');
          if (holdCheck.blocked) {
              const holdTypes = holdCheck.holds.map(h => h.type).join(', ');
              showToast(`Registration blocked by active hold(s): ${holdTypes}. Please visit the finance office.`, 'error');
              setProcessing(false);
              return;
          }

          // 60% fee payment gate
          const semesterId = `${masterConfig.academicYear.replace('/', '_')}_${masterConfig.semester}`;
          const bill = await getStudentBill(user.id, semesterId);
          if (bill && bill.totalAmount > 0) {
              const paidPct = (bill.paidAmount / bill.totalAmount) * 100;
              if (paidPct < 60) {
                  showToast(
                      `Registration requires at least 60% fee payment. You have paid ${paidPct.toFixed(0)}% (GHS ${bill.paidAmount.toFixed(2)} of GHS ${bill.totalAmount.toFixed(2)}).`,
                      'error'
                  );
                  setProcessing(false);
                  return;
              }
          }

          // Check prerequisites for each selected course
          const prereqResults = await Promise.all(
              selectedCourses.map(id => checkPrerequisitesMet(user.id, id))
          );
          const blockedCourses = selectedCourses.filter((_, i) => !prereqResults[i]);
          if (blockedCourses.length > 0) {
              const blockedCodes = blockedCourses.map(id => COURSE_CATALOG_MOCK.find(c => c.id === id)?.course.code || id);
              showToast(`Prerequisites not met for: ${blockedCodes.join(', ')}`, 'error');
              setProcessing(false);
              return;
          }

          const selection = selectedCourses.map(id => {
              const course = COURSE_CATALOG_MOCK.find(c => c.id === id);
              return {
                  courseId: id,
                  mountId: getMountId(masterConfig.academicYear, masterConfig.semester, course?.course.code || id),
                  programmeId: user.program || ''
              };
          });
          await saveStudentRegistrations(user.id, selection);
          showToast("Registration successful!");
          setIsRegisteredInSession(true);
      } catch (e) {
          showToast("Registration failed.", "error");
      } finally {
          setProcessing(false);
      }
  };

  const handleResitRegister = async () => {
      if (selectedResitCourses.length === 0 || !user) return;
      setResitProcessing(true);
      try {
          const selection = selectedResitCourses.map(id => {
              const course = COURSE_CATALOG_MOCK.find(c => c.id === id);
              return {
                  courseId: id,
                  mountId: getMountId(masterConfig.academicYear, masterConfig.semester, course?.course.code || id),
                  registrationType: RegistrationType.TRAIL
              };
          });
          await saveStudentRegistrations(user.id, selection, 'TRAIL');
          showToast("Resit registration submitted!");
          setResitRegistered(true);
      } catch (e) {
          showToast("Resit registration failed.", 'error');
      } finally {
          setResitProcessing(false);
      }
  };

  const toggleStudentSelection = (id: string) => {
    if (isRegisteredInSession) return;
    if (!currentSessionConfig.isOpen) return;
    
    const deadline = new Date(currentSessionConfig.registrationCloseDate).getTime();
    if (currentSessionConfig.registrationCloseDate && Date.now() > deadline) return;

    const course = COURSE_CATALOG_MOCK.find(c => c.id === id);
    if (course?.type === 'CORE') return;

    setSelectedCourses(prev => prev.includes(id) ? prev.filter(c => c !== id) : [...prev, id]);
  };

  const visibleCourses = useMemo(() => {
    if (configMode) {
        let list = COURSE_CATALOG_MOCK.filter(c => c.semester === targetSemester);
        
        if (adminFilterType === 'UNASSIGNED') {
            return list.filter(c => {
                const mount = mountedInstances.find(inst => 
                    inst.courseId === c.id && 
                    inst.academicYear === targetYear && 
                    inst.semester === targetSemester
                );
                return mount && !mount.tutorId;
            });
        }
        
        if (adminFilterType !== 'ALL') {
            list = list.filter(c => c.type === adminFilterType);
        }
        return list;
    }
    
    const studentProgId = user?.role === UserRole.STUDENT ? user.program || '' : '';
    return COURSE_CATALOG_MOCK.filter(c =>
        mountedInstances.some(inst =>
            inst.courseId === c.id &&
            inst.academicYear === masterConfig.academicYear &&
            inst.semester === masterConfig.semester &&
            // For tutors: only show courses assigned to them
            (user?.role !== UserRole.TUTOR || inst.tutorId === user?.id) &&
            // For students: filter to their programme (empty programmeId = open to all)
            (user?.role !== UserRole.STUDENT || !inst.programmeId || !studentProgId || inst.programmeId === studentProgId)
        )
    );
  }, [configMode, mountedInstances, targetSemester, targetYear, masterConfig, adminFilterType, user]);

  // Referred courses that are currently mounted — student can register to resit these
  const resitOfferings = useMemo(() => {
      const referredCodes = referredCourses.map(r => r.courseCode);
      return COURSE_CATALOG_MOCK.filter(c =>
          referredCodes.includes(c.course.code) &&
          mountedInstances.some(inst =>
              inst.courseId === c.id &&
              inst.academicYear === masterConfig.academicYear &&
              inst.semester === masterConfig.semester
          )
      );
  }, [referredCourses, mountedInstances, masterConfig]);

  const totalCredits = useMemo(() => {
      return COURSE_CATALOG_MOCK
        .filter(c => selectedCourses.includes(c.id))
        .reduce((sum, c) => sum + c.course.credits, 0);
  }, [selectedCourses]);

  const staffingSummary = useMemo(() => {
      const activeMounted = mountedInstances.filter(m => m.academicYear === targetYear && m.semester === targetSemester);
      const unassigned = activeMounted.filter(m => !m.tutorId).length;
      return { total: activeMounted.length, unassigned };
  }, [mountedInstances, targetYear, targetSemester]);

  if (!hasLoaded) return <div className="p-20 text-center animate-pulse font-bold text-slate-400">Initializing Portal...</div>;

  const nowTime = Date.now();
  const deadlineTime = currentSessionConfig.registrationCloseDate ? new Date(currentSessionConfig.registrationCloseDate).getTime() : Infinity;
  const isExpired = !isRegisteredInSession && nowTime > deadlineTime;

  const tutors = staffUsers;

  return (
    <div className="space-y-8 pb-32">
        {/* Django API error banner — only visible when VITE_USE_DJANGO_BACKEND=true and a request fails */}
        <ApiErrorBanner error={apiError} onDismiss={() => setApiError(null)} />

        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div>
                <h1 className="text-3xl font-black text-slate-900 dark:text-white tracking-tight">
                    {configMode ? 'Academic Configuration' : 'Course Registration'}
                </h1>
                <p className="text-slate-500 font-medium mt-1">
                    {masterConfig.academicYear} Session • Semester {masterConfig.semester}
                </p>
            </div>
            {isAdminOrHod && (
                <button 
                  onClick={() => {
                      if (!configMode) {
                          setTargetYear(masterConfig.academicYear);
                          setTargetSemester(masterConfig.semester);
                      }
                      setConfigMode(!configMode);
                  }}
                  className={`px-5 py-2.5 rounded-xl font-bold transition-all flex items-center gap-2 shadow-sm ${
                      configMode 
                      ? 'bg-slate-900 text-white hover:bg-slate-800' 
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                    <i className={`fa-solid ${configMode ? 'fa-arrow-left' : 'fa-sliders'}`}></i>
                    {configMode ? 'Exit Admin Mode' : 'Admin Panel'}
                </button>
            )}
        </div>

        {configMode && (
            <div className="bg-slate-100 dark:bg-slate-900/50 p-6 md:p-8 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-8 animate-slide-up shadow-inner">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 md:gap-8">
                    <CourseMounting
                        targetYear={targetYear}
                        setTargetYear={setTargetYear}
                        targetSemester={targetSemester}
                        setTargetSemester={setTargetSemester}
                        targetProgrammeId={targetProgrammeId}
                        setTargetProgrammeId={setTargetProgrammeId}
                        programmes={programmes}
                        onMount={handleBatchMount}
                        processing={processing}
                        checklistCount={adminChecklist.length}
                    />
                    
                    <div className="space-y-6">
                        <div className="space-y-3 bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-slate-50 dark:border-slate-700">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">2. Target Session Deadline</label>
                            <div className="flex flex-col gap-3 mt-2">
                                <input 
                                    type="datetime-local" 
                                    value={targetDeadline} 
                                    onChange={(e) => setTargetDeadline(e.target.value)}
                                    className="w-full p-3 rounded-xl border-none bg-slate-50 dark:bg-slate-900 text-sm focus:ring-2 focus:ring-brand-500 text-slate-900 dark:text-white"
                                />
                            </div>
                        </div>
                        <div className="space-y-3 bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-slate-50 dark:border-slate-700">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">3. Portal Visibility</label>
                            <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-900 rounded-xl mt-2">
                                <span className={`text-xs font-black uppercase ${targetIsOpen ? 'text-emerald-500' : 'text-slate-400'}`}>
                                    {targetIsOpen ? 'Public / Open' : 'Private / Closed'}
                                </span>
                                <button 
                                    onClick={() => setTargetIsOpen(!targetIsOpen)}
                                    className={`relative inline-flex h-7 w-12 items-center rounded-full transition-all focus:outline-none ${targetIsOpen ? 'bg-emerald-500' : 'bg-slate-300'}`}
                                >
                                    <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-md transition-transform ${targetIsOpen ? 'translate-x-6' : 'translate-x-1'}`} />
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="space-y-3 bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-slate-50 dark:border-slate-700">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">4. Assignment Summary</label>
                        <div className="mt-4 space-y-4">
                            <div className="flex justify-between items-center p-3 bg-slate-50 dark:bg-slate-900 rounded-xl">
                                <span className="text-xs font-bold text-slate-500 uppercase">Total Mounted</span>
                                <span className="text-lg font-black text-slate-900 dark:text-white">{staffingSummary.total}</span>
                            </div>
                            <div className={`flex justify-between items-center p-3 rounded-xl border-2 transition-colors ${staffingSummary.unassigned > 0 ? 'bg-amber-50 border-amber-100 text-amber-700' : 'bg-emerald-50 border-emerald-100 text-emerald-700'}`}>
                                <span className="text-xs font-bold uppercase">Staffing Gaps</span>
                                <span className="text-lg font-black">{staffingSummary.unassigned}</span>
                            </div>
                            {staffingSummary.unassigned > 0 && (
                                <button 
                                    onClick={() => setAdminFilterType('UNASSIGNED')}
                                    className="w-full py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[10px] font-black uppercase tracking-widest transition-all"
                                >
                                    View Staffing Gaps
                                </button>
                            )}
                        </div>
                    </div>
                </div>

                <div className="pt-8 border-t border-slate-200 dark:border-slate-800 flex flex-col md:flex-row justify-between items-center gap-4">
                    <div className="flex gap-2 bg-white dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                        <button 
                            onClick={() => setAdminFilterType('ALL')}
                            className={`px-4 py-2 text-[10px] font-black uppercase tracking-widest rounded-lg transition-all ${adminFilterType === 'ALL' ? 'bg-slate-900 text-white' : 'text-slate-400 hover:text-slate-600'}`}
                        >
                            All Courses
                        </button>
                        <button 
                            onClick={() => setAdminFilterType('UNASSIGNED')}
                            className={`px-4 py-2 text-[10px] font-black uppercase tracking-widest rounded-lg transition-all ${adminFilterType === 'UNASSIGNED' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-amber-600'}`}
                        >
                            Unassigned Only
                        </button>
                    </div>
                    <button 
                        onClick={handleConfigSaveAndExit}
                        disabled={processing || !targetYear}
                        className="w-full sm:w-auto px-10 py-4 bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-2xl font-black uppercase tracking-widest shadow-xl hover:opacity-90 active:scale-95 transition-all"
                    >
                        {processing ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : <i className="fa-solid fa-check-double mr-2"></i>}
                        Save Session Settings
                    </button>
                </div>
            </div>
        )}

        {!configMode && user?.role === UserRole.STUDENT && (
            <div className="space-y-6">
                <RegistrationStatus 
                    academicYear={masterConfig.academicYear}
                    semester={masterConfig.semester}
                    closeDate={currentSessionConfig.registrationCloseDate} 
                    isOpenManual={currentSessionConfig.isOpen} 
                    isRegistered={isRegisteredInSession}
                />

                {!isRegisteredInSession && !isExpired && currentSessionConfig.isOpen && (
                    <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col md:flex-row justify-between items-center gap-6 animate-slide-up">
                        <div className="flex items-center gap-8">
                            <div>
                                <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Selected Courses</p>
                                <p className="text-2xl font-black text-slate-900 dark:text-white">{selectedCourses.length}</p>
                            </div>
                            <div className="w-px h-10 bg-slate-100 dark:bg-slate-700 hidden md:block" />
                            <div>
                                <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Total Weight</p>
                                <p className="text-2xl font-black text-slate-900 dark:text-white">{totalCredits} <span className="text-sm font-medium text-slate-400 uppercase tracking-tighter">Units</span></p>
                            </div>
                        </div>
                        <button 
                            onClick={handleRegister}
                            disabled={processing || selectedCourses.length === 0}
                            className="w-full md:w-auto px-10 py-4 bg-brand-600 hover:bg-brand-700 text-white rounded-xl font-black uppercase tracking-widest transition-all shadow-lg shadow-brand-500/20 active:scale-95 flex items-center justify-center gap-3 disabled:opacity-50"
                        >
                            {processing ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-cloud-arrow-up"></i>}
                            Submit Registration
                        </button>
                    </div>
                )}
            </div>
        )}

        {/* RESIT / TRAIL REGISTRATION SECTION */}
        {!configMode && user?.role === UserRole.STUDENT && referredCourses.length > 0 && (
            <div className="space-y-4 animate-slide-up">
                <div className="flex items-center gap-3">
                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                    <span className="px-3 py-1 bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 text-[10px] font-black uppercase tracking-widest rounded-full">
                        Resit Registration
                    </span>
                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                </div>

                <div className="bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800 rounded-2xl p-5 space-y-4">
                    <div className="flex items-start gap-3">
                        <i className="fa-solid fa-triangle-exclamation text-amber-500 mt-0.5"></i>
                        <div>
                            <p className="text-sm font-bold text-amber-800 dark:text-amber-300">You have {referredCourses.length} referred course{referredCourses.length !== 1 ? 's' : ''}</p>
                            <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                                Resit scores are capped at 50% (grade D). Select courses mounted this semester to register as TRAIL.
                            </p>
                        </div>
                    </div>

                    {resitOfferings.length === 0 ? (
                        <div className="text-center py-6 text-sm text-slate-400 font-medium">
                            <i className="fa-solid fa-calendar-xmark text-2xl mb-2 block"></i>
                            None of your referred courses are mounted this semester.
                        </div>
                    ) : (
                        <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                                {resitOfferings.map(offering => {
                                    const isChosen = selectedResitCourses.includes(offering.id);
                                    const referred = referredCourses.find(r => r.courseCode === offering.course.code);
                                    return (
                                        <div
                                            key={offering.id}
                                            onClick={() => {
                                                if (resitRegistered) return;
                                                setSelectedResitCourses(prev =>
                                                    prev.includes(offering.id)
                                                        ? prev.filter(id => id !== offering.id)
                                                        : [...prev, offering.id]
                                                );
                                            }}
                                            className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${
                                                isChosen
                                                    ? 'border-amber-500 bg-amber-50 dark:bg-amber-900/20 shadow-md'
                                                    : 'border-slate-200 bg-white dark:bg-slate-800 hover:border-amber-300'
                                            } ${resitRegistered ? 'pointer-events-none opacity-80' : ''}`}
                                        >
                                            <div className="flex justify-between items-start mb-2">
                                                <span className="text-[9px] font-mono font-bold text-slate-400">{offering.course.code}</span>
                                                <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded ${referred?.grade === 'F' ? 'bg-red-100 text-red-600' : 'bg-orange-100 text-orange-600'}`}>
                                                    Grade {referred?.grade ?? '–'}
                                                </span>
                                            </div>
                                            <p className="text-sm font-bold text-slate-900 dark:text-white leading-tight line-clamp-2">{offering.course.title}</p>
                                            <div className="flex items-center gap-2 mt-3">
                                                <div className={`h-4 w-4 rounded border-2 flex items-center justify-center transition-colors ${isChosen ? 'bg-amber-500 border-amber-500' : 'border-slate-300'}`}>
                                                    {isChosen && <i className="fa-solid fa-check text-white text-[8px]"></i>}
                                                </div>
                                                <span className="text-[10px] font-bold text-slate-500">
                                                    {resitRegistered ? 'Registered' : isChosen ? 'Selected for Resit' : 'Click to Select'}
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            {!resitRegistered && (
                                <button
                                    onClick={handleResitRegister}
                                    disabled={resitProcessing || selectedResitCourses.length === 0}
                                    className="w-full sm:w-auto px-8 py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-black uppercase tracking-widest shadow-lg shadow-amber-500/20 active:scale-95 transition-all flex items-center gap-3 disabled:opacity-50"
                                >
                                    {resitProcessing
                                        ? <i className="fa-solid fa-spinner fa-spin"></i>
                                        : <i className="fa-solid fa-rotate-right"></i>}
                                    Register for Resit ({selectedResitCourses.length})
                                </button>
                            )}

                            {resitRegistered && (
                                <div className="flex items-center gap-2 text-emerald-600 font-bold text-sm">
                                    <i className="fa-solid fa-circle-check"></i>
                                    Resit registration confirmed — scores will be capped at 50%.
                                </div>
                            )}
                        </>
                    )}

                    {/* Unmounted referred courses (informational) */}
                    {referredCourses.filter(r => !resitOfferings.some(o => o.course.code === r.courseCode)).length > 0 && (
                        <div className="border-t border-amber-200 dark:border-amber-800 pt-3 mt-2">
                            <p className="text-[10px] font-black text-amber-600 uppercase tracking-widest mb-2">Not available this semester</p>
                            <div className="flex flex-wrap gap-2">
                                {referredCourses
                                    .filter(r => !resitOfferings.some(o => o.course.code === r.courseCode))
                                    .map(r => (
                                        <span key={r.id} className="px-2 py-1 bg-slate-100 dark:bg-slate-700 text-slate-500 text-[10px] font-bold rounded">
                                            {r.courseCode} (Grade {r.grade})
                                        </span>
                                    ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        )}

        <div className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 ${isExpired || (isRegisteredInSession && !configMode) ? 'opacity-60 grayscale-[0.5]' : ''}`}>
            {visibleCourses.map(offering => {
                const isSelected = selectedCourses.includes(offering.id);
                const currentChecklistYear = configMode ? targetYear : masterConfig.academicYear;
                const currentChecklistSemester = configMode ? targetSemester : masterConfig.semester;
                
                const mount = mountedInstances.find(inst => 
                    inst.courseId === offering.id && 
                    inst.academicYear === currentChecklistYear && 
                    inst.semester === currentChecklistSemester
                );
                
                const isMounted = !!mount;
                const needsAssignment = isMounted && !mount.tutorId;
                
                if (configMode) {
                    const isChecked = adminChecklist.includes(offering.id);
                    return (
                        <div key={offering.id} className={`p-4 rounded-xl border-2 transition-all flex flex-col gap-3 ${
                            isMounted 
                            ? needsAssignment 
                                ? 'border-amber-300 bg-amber-50/20 shadow-md ring-2 ring-amber-500/20 animate-pulse-subtle' 
                                : 'border-emerald-100 bg-emerald-50/20 shadow-sm' 
                            : 'border-slate-100 bg-white dark:bg-slate-800'
                        }`}>
                            <div className="flex items-start gap-3">
                                {!isMounted && (
                                    <input 
                                      type="checkbox" 
                                      checked={isChecked} 
                                      onChange={() => setAdminChecklist(prev => prev.includes(offering.id) ? prev.filter(i => i !== offering.id) : [...prev, offering.id])}
                                      className="mt-1 w-5 h-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500" 
                                    />
                                )}
                                <div className="flex-1 min-w-0">
                                    <span className="text-[10px] font-mono font-bold text-slate-400">{offering.course.code}</span>
                                    <h4 className="font-bold text-slate-900 dark:text-white leading-tight truncate">{offering.course.title}</h4>
                                </div>
                            </div>

                            {isMounted ? (
                                <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-700">
                                    <div className="flex justify-between items-center">
                                        <div className="flex items-center gap-2">
                                            <span className={`text-[9px] font-black uppercase ${needsAssignment ? 'text-amber-600' : 'text-emerald-600'}`}>
                                                {needsAssignment ? 'Assignment Pending' : 'Mounted'}
                                            </span>
                                            {needsAssignment && <i className="fa-solid fa-circle-exclamation text-amber-500 text-[10px] animate-bounce"></i>}
                                        </div>
                                        <button onClick={() => handleUnmount(mount.id)} className="text-red-500 hover:text-red-700 p-1 transition" title="Unmount">
                                            <i className="fa-solid fa-trash-can text-xs"></i>
                                        </button>
                                    </div>
                                    <div>
                                        <label className="text-[8px] font-black text-slate-400 uppercase tracking-widest block mb-1">Assign Lecturer</label>
                                        <select 
                                            value={mount.tutorId || ""} 
                                            onChange={(e) => handleTutorAssignment(mount.id, e.target.value)}
                                            className={`w-full p-2 text-[11px] font-bold rounded-lg border-2 transition-all outline-none ${
                                                mount.tutorId 
                                                ? 'bg-white border-emerald-200 text-slate-900 focus:border-emerald-500' 
                                                : 'bg-amber-50 border-amber-400 text-amber-700 focus:border-amber-600 shadow-lg'
                                            }`}
                                        >
                                            <option value="">-- Click to Assign Staff --</option>
                                            {tutors.map(t => (
                                                <option key={t.id} value={t.id}>{t.name}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                            ) : (
                                <div className="flex justify-between items-center mt-2">
                                    <span className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded ${offering.type === 'CORE' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'}`}>
                                        {offering.type}
                                    </span>
                                    <span className="text-[10px] text-slate-400 italic">Not Mounted</span>
                                </div>
                            )}
                        </div>
                    );
                }

                return (
                    <div 
                      key={offering.id} 
                      onClick={() => toggleStudentSelection(offering.id)}
                      className={`group relative p-6 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between ${
                        isSelected 
                        ? 'border-brand-500 bg-brand-50/50 shadow-lg shadow-brand-500/10' 
                        : 'border-slate-100 bg-white dark:bg-slate-800 hover:border-slate-300 hover:shadow-md'
                      } ${isRegisteredInSession || !currentSessionConfig.isOpen || isExpired ? 'cursor-default pointer-events-none' : ''}`}
                    >
                        <div>
                            <div className="flex justify-between items-start mb-4">
                                <span className="px-2 py-1 bg-slate-100 dark:bg-slate-800 rounded text-[10px] font-bold text-slate-500 uppercase">
                                    {offering.course.code}
                                </span>

                                {!isRegisteredInSession && (
                                    <div className="flex items-center gap-2">
                                        <span className={`text-[10px] font-bold uppercase transition-colors ${isSelected ? 'text-brand-600' : 'text-slate-400'}`}>
                                            {isSelected ? 'Selected' : 'Add'}
                                        </span>
                                        
                                        <div 
                                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 ease-in-out border-2 ${
                                                isSelected 
                                                    ? 'bg-brand-500 border-brand-500' 
                                                    : 'bg-slate-200 border-slate-200 group-hover:border-slate-300'
                                            } ${offering.type === 'CORE' ? 'opacity-50 cursor-not-allowed' : ''}`}
                                        >
                                            <span
                                                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                                                    isSelected ? 'translate-x-6' : 'translate-x-1'
                                                }`}
                                            />
                                        </div>
                                    </div>
                                )}

                                {isRegisteredInSession && <i className="fa-solid fa-circle-check text-emerald-500 text-xl"></i>}
                            </div>
                            <h3 className="font-bold text-slate-900 dark:text-white transition-colors line-clamp-2 min-h-[3rem]">
                                {offering.course.title}
                            </h3>
                            <div className="mt-4 flex justify-between items-center text-xs text-slate-400 font-bold uppercase tracking-wider">
                                <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-widest ${offering.type === 'CORE' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'}`}>
                                    {offering.type}
                                </span>
                                <span>{offering.course.credits} Units</span>
                            </div>
                        </div>

                        {!isRegisteredInSession && !isExpired && (
                            <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-700">
                                <button 
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        toggleStudentSelection(offering.id);
                                    }}
                                    disabled={offering.type === 'CORE'}
                                    className={`w-full py-2.5 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all flex items-center justify-center gap-2 ${
                                        isSelected 
                                        ? 'bg-brand-600 text-white shadow-lg shadow-brand-500/30' 
                                        : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-brand-50 dark:hover:bg-brand-900/20 hover:text-brand-600'
                                    } ${offering.type === 'CORE' ? 'opacity-50 cursor-not-allowed' : ''}`}
                                >
                                    {isSelected ? (
                                        <>
                                            <i className="fa-solid fa-check-double"></i>
                                            Course Added
                                        </>
                                    ) : (
                                        <>
                                            <i className="fa-solid fa-plus-circle"></i>
                                            Add Course
                                        </>
                                    )}
                                </button>
                                {offering.type === 'CORE' && (
                                    <p className="text-[8px] text-center text-slate-400 mt-2 font-black uppercase tracking-widest">
                                        Mandatory Enrollment
                                    </p>
                                )}
                            </div>
                        )}

                        {offering.type === 'CORE' && !isRegisteredInSession && (
                            <div className="absolute inset-0 bg-white/5 dark:bg-black/5 flex items-end justify-center pb-2 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                                <span className="text-[8px] font-black uppercase tracking-widest text-slate-400">Mandatory Core Course</span>
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
        
        <style dangerouslySetInnerHTML={{ __html: `
            @keyframes pulse-subtle {
                0%, 100% { transform: scale(1); box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1); }
                50% { transform: scale(1.01); box-shadow: 0 10px 15px -3px rgb(245 158 11 / 0.2); }
            }
            .animate-pulse-subtle {
                animation: pulse-subtle 3s infinite ease-in-out;
            }
        `}} />
    </div>
  );
};

export default CourseRegistration;
