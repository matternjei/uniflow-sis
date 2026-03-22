
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { pdf } from '@react-pdf/renderer';
import CourseRegistrationPDF from '../components/pdf/CourseRegistrationPDF';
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
    fetchActiveCoursesForEntry,
    fetchAllRegistrationCounts,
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
import { PageHeader, Badge, Button, Card, EmptyState, Select } from '../components/ui';

const CourseRegistration: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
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
  const [tutorCourses, setTutorCourses] = useState<CourseOffering[]>([]);
  const [regCounts, setRegCounts] = useState<Record<string, number>>({});

  // Tutor filter state
  const [tutorFilterSemester, setTutorFilterSemester] = useState<string>('ALL');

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

          if (isAdminOrHod) {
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
          }

          if (user?.role === UserRole.TUTOR) {
              try {
                  const [courses, counts] = await Promise.all([
                      fetchActiveCoursesForEntry(UserRole.TUTOR, user.id),
                      fetchAllRegistrationCounts(),
                  ]);
                  setTutorCourses(courses);
                  setRegCounts(counts);
              } catch (e) {
                  console.error('Failed to load tutor courses', e);
              }
          }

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
      } catch (error: any) {
          // Surface Django API errors via banner; show toast for other errors.
          if (error instanceof ApiError) {
              setApiError(error);
          } else if (error?.code === 'permission-denied') {
              showToast("Permission denied while syncing records. Your account may not have access to this session's data.", 'error');
          } else if (error instanceof Error) {
              showToast(`Failed to sync records: ${error.message}`, 'error');
          } else {
              showToast("Failed to sync records. Please refresh and try again.", 'error');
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

        <PageHeader
            title={configMode ? 'Academic Configuration' : user?.role === UserRole.TUTOR ? 'My Courses' : 'Course Registration'}
            subtitle={`${masterConfig.academicYear} Session \u2022 Semester ${masterConfig.semester}`}
            icon={configMode ? 'fa-solid fa-sliders' : user?.role === UserRole.TUTOR ? 'fa-solid fa-chalkboard-user' : 'fa-solid fa-book-open'}
            actions={isAdminOrHod ? (
                <Button
                    variant={configMode ? 'primary' : 'outline'}
                    icon={`fa-solid ${configMode ? 'fa-arrow-left' : 'fa-sliders'}`}
                    onClick={() => {
                        if (!configMode) {
                            setTargetYear(masterConfig.academicYear);
                            setTargetSemester(masterConfig.semester);
                        }
                        setConfigMode(!configMode);
                    }}
                >
                    {configMode ? 'Back to Courses' : 'Setup Courses'}
                </Button>
            ) : undefined}
        />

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

                    <div className="space-y-2 bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-slate-50 dark:border-slate-700">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">4. Assignment Summary</label>
                        <div className="mt-2 space-y-2">
                            <div className="flex justify-between items-center p-2 bg-slate-50 dark:bg-slate-900 rounded-lg">
                                <span className="text-xs font-bold text-slate-500 uppercase">Mounted</span>
                                <span className="text-sm font-black text-slate-900 dark:text-white">{staffingSummary.total}</span>
                            </div>
                            <div className={`flex justify-between items-center p-2 rounded-lg border transition-colors ${staffingSummary.unassigned > 0 ? 'bg-amber-50 border-amber-100 text-amber-700' : 'bg-emerald-50 border-emerald-100 text-emerald-700'}`}>
                                <span className="text-xs font-bold uppercase">Gaps</span>
                                <span className="text-sm font-black">{staffingSummary.unassigned}</span>
                            </div>
                            {staffingSummary.unassigned > 0 && (
                                <Button
                                    variant="danger"
                                    size="sm"
                                    fullWidth
                                    icon="fa-solid fa-exclamation-triangle"
                                    onClick={() => setAdminFilterType('UNASSIGNED')}
                                    className="text-[10px] font-black uppercase tracking-widest !bg-amber-600 hover:!bg-amber-700"
                                >
                                    View Staffing Gaps
                                </Button>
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
                    <Button
                        variant="primary"
                        size="sm"
                        loading={processing}
                        disabled={!targetYear}
                        icon="fa-solid fa-check-double"
                        onClick={handleConfigSaveAndExit}
                    >
                        Save Session
                    </Button>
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

                {isRegisteredInSession && (
                    <div className="flex justify-end">
                        <Button
                            variant="ghost"
                            size="sm"
                            icon="fa-solid fa-file-pdf"
                            onClick={async () => {
                                const regCourses = selectedCourses.map(cId => {
                                    const off = offerings.find(o => o.id === cId);
                                    return {
                                        courseCode: off?.course?.code || cId,
                                        courseTitle: off?.course?.title || 'Unknown',
                                        credits: off?.course?.credits || 0,
                                        type: off?.type || 'CORE',
                                        registrationType: 'REGULAR',
                                        registrationStatus: 'REGISTERED',
                                    };
                                });
                                const blob = await pdf(
                                    <CourseRegistrationPDF
                                        studentName={user?.name || ''}
                                        studentId={user?.id || ''}
                                        programme={user?.program || user?.department || ''}
                                        level={user?.level || '100'}
                                        academicYear={masterConfig.academicYear}
                                        semester={masterConfig.semester}
                                        courses={regCourses}
                                        date={new Date().toLocaleDateString('en-GB')}
                                    />
                                ).toBlob();
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = `Registration_${user?.id}_${masterConfig.semester}.pdf`;
                                a.click();
                                URL.revokeObjectURL(url);
                            }}
                            className="text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-900/20"
                        >
                            Download Registration PDF
                        </Button>
                    </div>
                )}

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
                        <Button
                            variant="primary"
                            size="lg"
                            loading={processing}
                            disabled={selectedCourses.length === 0}
                            icon="fa-solid fa-cloud-arrow-up"
                            onClick={handleRegister}
                            className="w-full md:w-auto px-10 rounded-xl font-black uppercase tracking-widest shadow-lg shadow-brand-500/20 active:scale-95"
                        >
                            Submit Registration
                        </Button>
                    </div>
                )}
            </div>
        )}

        {/* RESIT / TRAIL REGISTRATION SECTION */}
        {!configMode && user?.role === UserRole.STUDENT && referredCourses.length > 0 && (
            <div className="space-y-4 animate-slide-up">
                <div className="flex items-center gap-3">
                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                    <Badge variant="warning" size="md" className="text-[10px] font-black uppercase tracking-widest">
                        Resit Registration
                    </Badge>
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
                                                <Badge variant={referred?.grade === 'F' ? 'danger' : 'warning'} size="sm" className="text-[9px] font-black uppercase">
                                                    Grade {referred?.grade ?? '\u2013'}
                                                </Badge>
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
                                <Button
                                    variant="primary"
                                    size="lg"
                                    loading={resitProcessing}
                                    disabled={selectedResitCourses.length === 0}
                                    icon="fa-solid fa-rotate-right"
                                    onClick={handleResitRegister}
                                    className="w-full sm:w-auto px-8 rounded-xl font-black uppercase tracking-widest shadow-lg shadow-amber-500/20 active:scale-95 !bg-amber-600 hover:!bg-amber-700"
                                >
                                    Register for Resit ({selectedResitCourses.length})
                                </Button>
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
                                        <Badge key={r.id} variant="neutral" size="sm" className="text-[10px] font-bold">
                                            {r.courseCode} (Grade {r.grade})
                                        </Badge>
                                    ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        )}

        {/* TUTOR VIEW — shows assigned courses with semester filter, student counts, and result entry links */}
        {!configMode && user?.role === UserRole.TUTOR && (() => {
            const semesterOptions = [
                { value: 'ALL', label: 'All Semesters' },
                { value: '1', label: 'Semester 1' },
                { value: '2', label: 'Semester 2' },
            ];
            const filteredTutorCourses = tutorFilterSemester === 'ALL'
                ? tutorCourses
                : tutorCourses.filter(c => c.semester === tutorFilterSemester);

            return (
            <div className="space-y-6">
                {/* Summary bar + semester filter */}
                <Card padding="sm" className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
                    <div className="flex items-center gap-6">
                        <div>
                            <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Assigned Courses</p>
                            <p className="text-2xl font-black text-slate-900 dark:text-white">{filteredTutorCourses.length}</p>
                        </div>
                        <div className="w-px h-10 bg-slate-100 dark:bg-slate-700 hidden sm:block" />
                        <div>
                            <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Total Credit Hours</p>
                            <p className="text-2xl font-black text-slate-900 dark:text-white">
                                {filteredTutorCourses.reduce((sum, c) => sum + c.course.credits, 0)}
                                <span className="text-sm font-medium text-slate-400 uppercase tracking-tighter ml-1">Units</span>
                            </p>
                        </div>
                    </div>
                    <div className="w-full sm:w-48">
                        <Select
                            options={semesterOptions}
                            value={tutorFilterSemester}
                            onChange={(e) => setTutorFilterSemester(e.target.value)}
                            label="Filter by Semester"
                            fullWidth
                        />
                    </div>
                </Card>

                {filteredTutorCourses.length === 0 ? (
                    <EmptyState
                        icon="fa-solid fa-chalkboard"
                        title="No courses assigned to you this semester"
                        description={tutorFilterSemester !== 'ALL'
                            ? `You have no assigned courses for Semester ${tutorFilterSemester}. Try selecting "All Semesters" or contact the HOD.`
                            : 'You have not been assigned any courses for this session yet. Please contact the HOD or Admin.'}
                    />
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                        {filteredTutorCourses.map(offering => {
                            const studentCount = regCounts[offering.id] || 0;
                            return (
                            <div key={offering.id}
                                className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 p-5 hover:shadow-lg hover:border-brand-200 dark:hover:border-brand-700 transition-all cursor-pointer group"
                                onClick={() => navigate('/results-entry', { state: { courseId: offering.id } })}
                            >
                                <div className="flex items-start justify-between mb-3">
                                    <div className="w-10 h-10 rounded-xl bg-brand-50 dark:bg-brand-900/30 flex items-center justify-center shrink-0">
                                        <i className={`fa-solid ${offering.type === 'CLINICAL' ? 'fa-stethoscope' : 'fa-book-open'} text-brand-600 dark:text-brand-400`}></i>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        <Badge variant="neutral" size="sm" className="text-[9px] font-black uppercase">
                                            Sem {offering.semester}
                                        </Badge>
                                        <Badge variant={offering.type === 'CORE' ? 'warning' : 'info'} size="sm" className="text-[9px] font-black uppercase">
                                            {offering.type}
                                        </Badge>
                                    </div>
                                </div>
                                <span className="text-[10px] font-mono font-bold text-slate-400">{offering.course.code}</span>
                                <h4 className="font-bold text-slate-900 dark:text-white leading-tight mt-1 line-clamp-2 min-h-[2.5rem]">{offering.course.title}</h4>
                                <div className="mt-3 flex items-center gap-4">
                                    <div className="flex items-center gap-1.5 text-slate-500">
                                        <i className="fa-solid fa-weight-hanging text-[10px]"></i>
                                        <span className="text-[11px] font-bold">{offering.course.credits} Credits</span>
                                    </div>
                                    <div className="flex items-center gap-1.5 text-slate-500">
                                        <i className="fa-solid fa-users text-[10px]"></i>
                                        <span className="text-[11px] font-bold">{studentCount} Student{studentCount !== 1 ? 's' : ''}</span>
                                    </div>
                                </div>
                                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-700 flex justify-between items-center">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase">{masterConfig.academicYear}</span>
                                    <span className="text-[10px] font-bold text-brand-600 dark:text-brand-400 uppercase tracking-wider group-hover:underline">
                                        Enter Results <i className="fa-solid fa-arrow-right ml-1"></i>
                                    </span>
                                </div>
                            </div>
                            );
                        })}
                    </div>
                )}
            </div>
            );
        })()}

        {/* STUDENT / ADMIN COURSE GRID — hidden from tutors */}
        {user?.role !== UserRole.TUTOR && (
        <div className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 ${!configMode && (isExpired || isRegisteredInSession) ? 'opacity-75' : ''}`}>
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
                                ? 'border-amber-400 bg-amber-50 dark:bg-amber-900/30 shadow-md ring-2 ring-amber-500/20 animate-pulse-subtle'
                                : 'border-emerald-300 bg-emerald-50 dark:bg-emerald-900/20 shadow-sm'
                            : 'border-slate-200 bg-white dark:bg-slate-800'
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
                                            <Badge variant={needsAssignment ? 'warning' : 'success'} size="sm" dot className="text-[9px] font-black uppercase">
                                                {needsAssignment ? 'Assignment Pending' : 'Mounted'}
                                            </Badge>
                                        </div>
                                        <Button variant="ghost" size="sm" icon="fa-solid fa-trash-can" onClick={() => handleUnmount(mount.id)} title="Unmount" className="!text-red-500 hover:!text-red-700 !p-1" />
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
                                    <Badge variant={offering.type === 'CORE' ? 'warning' : 'info'} size="sm" className="text-[9px] font-black uppercase tracking-widest">
                                        {offering.type}
                                    </Badge>
                                    <Badge variant="neutral" size="sm" className="text-[10px] italic">Not Mounted</Badge>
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
                                <Badge variant={offering.type === 'CORE' ? 'warning' : 'info'} size="sm" className="text-[9px] font-black uppercase tracking-widest">
                                    {offering.type}
                                </Badge>
                                <span>{offering.course.credits} Units</span>
                            </div>
                        </div>

                        {!isRegisteredInSession && !isExpired && (
                            <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-700">
                                <Button
                                    variant={isSelected ? 'primary' : 'secondary'}
                                    size="sm"
                                    fullWidth
                                    icon={isSelected ? 'fa-solid fa-check-double' : 'fa-solid fa-plus-circle'}
                                    disabled={offering.type === 'CORE'}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        toggleStudentSelection(offering.id);
                                    }}
                                    className={`rounded-xl font-black text-[10px] uppercase tracking-widest ${
                                        isSelected ? 'shadow-lg shadow-brand-500/30' : ''
                                    }`}
                                >
                                    {isSelected ? 'Course Added' : 'Add Course'}
                                </Button>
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
        )}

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
