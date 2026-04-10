import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { UserRole, CourseOffering, AcademicResult, RegistrationType, Programme, User, SessionConfig, ResitMountRecord } from '../types';
import { useAuth } from '../context/AuthContext';
import ApiErrorBanner from '../components/ApiErrorBanner';
import { ApiError } from '../services/apiClient';
import {
    fetchAcademicConfig,
    saveAcademicConfig,
    fetchStudentRegisteredCourseIds,
    fetchProgrammes,
    fetchStaffUsers,
    checkHoldsForAction,
    fetchDepartments,
    fetchAllRegistrationCounts,
    saveStudentRegistrations,
    subscribeToStudentRegistrations,
    fetchStudentReferredCourses,
    fetchStudentResitCourseIds,
    fetchSessionConfig,
    saveSessionConfig,
    checkPrerequisitesMet,
    fetchActiveCoursesForEntry,
    fetchCourses,
    getResults,
} from '../services/dataService';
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
import { PageHeader, Badge, Button, Card, EmptyState, Select, ConfirmDialog } from '../components/ui';

/**
 * Live countdown to the earliest active registration deadline.
 * Shows amber when > 24h, red + pulsing when < 24h, hidden when no deadline.
 */
const RegistrationCountdown: React.FC<{ deadlines: string[] }> = ({ deadlines }) => {
    const nearest = useMemo(() => {
        const future = deadlines
            .map(d => new Date(d).getTime())
            .filter(t => t > Date.now())
            .sort((a, b) => a - b);
        return future[0] ?? null;
    }, [deadlines]);

    const [remaining, setRemaining] = useState<number>(nearest ? nearest - Date.now() : 0);

    useEffect(() => {
        if (!nearest) return;
        setRemaining(nearest - Date.now());
        const id = setInterval(() => {
            const r = nearest - Date.now();
            if (r <= 0) { clearInterval(id); setRemaining(0); return; }
            setRemaining(r);
        }, 1000);
        return () => clearInterval(id);
    }, [nearest]);

    if (!nearest || remaining <= 0) return null;

    const totalSec = Math.floor(remaining / 1000);
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const isUrgent = remaining < 86400_000; // < 24h

    return (
        <div className={`flex items-center gap-3 px-4 py-3 rounded-xl border text-sm font-semibold ${
            isUrgent
                ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-700 dark:text-red-400'
                : 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400'
        }`}>
            <i className={`fa-solid fa-clock ${ isUrgent ? 'animate-pulse' : '' }`} />
            <span>Registration closes in{' '}
                {d > 0 && <><strong>{d}d</strong> </>}
                <strong>{h}h</strong>{' '}
                <strong>{m}m</strong>{' '}
                <strong>{s}s</strong>
            </span>
        </div>
    );
};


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
  const [activeResitMounts, setActiveResitMounts] = useState<ResitMountRecord[]>([]);
  const [selectedResitCourses, setSelectedResitCourses] = useState<string[]>([]);
  const [resitRegistered, setResitRegistered] = useState(false);
  const [resitProcessing, setResitProcessing] = useState(false);
  const [adminFilterType, setAdminFilterType] = useState<'ALL' | 'CORE' | 'ELECTIVE' | 'UNASSIGNED'>('ALL');
  const [adminSearch, setAdminSearch] = useState('');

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

  // Course catalog from Firestore
  const [courseCatalog, setCourseCatalog] = useState<CourseOffering[]>([]);

  // Mounted Metadata
  const [mountedInstances, setMountedInstances] = useState<any[]>([]);
  const [adminChecklist, setAdminChecklist] = useState<string[]>([]);
  const [tutorCourses, setTutorCourses] = useState<CourseOffering[]>([]);
  const [regCounts, setRegCounts] = useState<Record<string, number>>({});

  // Tutor filter state
  const [tutorFilterSemester, setTutorFilterSemester] = useState<string>('ALL');

  // ConfirmDialog state
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<{title: string; message: string; variant: 'danger' | 'warning' | 'info'} | null>(null);

  const loadGlobalData = async () => {
      try {
          const mConfig = await fetchAcademicConfig();
          const activeYear = mConfig?.academicYear || getCurrentAcademicYear();
          const activeSem = mConfig?.semester || '1';

          setMasterConfig({
              academicYear: activeYear,
              semester: activeSem
          });
          
          const sessionConf = await fetchSessionConfig(activeYear, activeSem);
          setCurrentSessionConfig(sessionConf as unknown as { isOpen: boolean; registrationCloseDate: string });

          const [mountedData, catalogData] = await Promise.all([
              fetchMountedMetadata(),
              fetchCourses(),
          ]);
          setMountedInstances(mountedData.instances);
          setCourseCatalog(catalogData);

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
                  const coreIds = mountedData.instances
                      .filter(inst => 
                          inst.academicYear === activeYear && 
                          inst.semester === activeSem && 
                          (inst.type === 'CORE' || !inst.type) &&
                          (inst.is_registration_open === true || inst.isRegistrationOpen === true)
                      )
                      .map(inst => inst.courseId);
                  setSelectedCourses(coreIds);
              }

              // Load referred courses, active resit mounts, and existing resit registrations
              const semIdForResit = `${activeYear.replace('/', '_')}_${activeSem}`;
              const [referredRaw, existingResitIds, currentSemResults, resitMounts] = await Promise.all([
                  fetchStudentReferredCourses(user.id),
                  fetchStudentResitCourseIds(user.id, activeYear, activeSem),
                  getResults({ semester_id: `${activeYear}_${activeSem}` }),
                  import('../services/apiClient').then(m => m.getActiveResitMounts(semIdForResit)),
              ]);
              setActiveResitMounts((resitMounts as any[]).map((rm: any) => ({
                  id: rm.id,
                  courseCode: rm.course_code,
                  courseTitle: rm.course_title,
                  semesterId: rm.semester_id,
                  date: rm.date,
                  venue: rm.venue,
                  isActive: rm.is_active,
              })));

              // Suppress referred courses that the student is already re-taking this semester.
              // We check both formal registrations AND existing result records for the current
              // semester to ensure that any active engagement hides the past failure.
              const currentSemCourseCodes = new Set(currentSemResults.map(r => r.courseCode).filter(Boolean));
              
              const registeredCourseCodes = new Set(
                  mountedData.instances
                      .filter(inst => allRegs.includes(String(inst.id || inst.mountId)))
                      .map(inst => inst.courseCode || inst.code || (inst as any).course?.code)
                      .filter(code => !!code && !currentSemCourseCodes.has(code))
              );
              
              // Combine both sets
              currentSemCourseCodes.forEach(code => registeredCourseCodes.add(code));
              
              const filteredReferred = referredRaw.filter(r => !registeredCourseCodes.has(r.courseCode));
              setReferredCourses(filteredReferred);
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
            const confRaw = await fetchSessionConfig(targetYear, targetSemester);
            const conf = confRaw as { registrationCloseDate?: string; isOpen?: boolean };
            setTargetDeadline(conf.registrationCloseDate || '');
            setTargetIsOpen(conf.isOpen ?? false);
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
              const course = courseCatalog.find(c => c.id === id);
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
      setPendingAction(() => async () => {
          try {
              await unmountCourseInstance(mountId);
              showToast("Course unmounted.");
              loadGlobalData();
          } catch (e) {
              showToast("Failed to unmount.", "error");
          }
      });
      setConfirmConfig({ title: 'Unmount Course', message: 'Are you sure you want to unmount this course? Students will lose access.', variant: 'danger' });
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

          // Check prerequisites for each selected course
          const prereqResults = await Promise.all(
              selectedCourses.map(id => checkPrerequisitesMet(user.id, id))
          );
          const blockedCourses = selectedCourses.filter((_, i) => !prereqResults[i]);
          if (blockedCourses.length > 0) {
              const blockedCodes = blockedCourses.map(id => courseCatalog.find(c => c.id === id)?.course.code || id);
              showToast(`Prerequisites not met for: ${blockedCodes.join(', ')}`, 'error');
              setProcessing(false);
              return;
          }

          // Resolve student Django integer PK
          const studentProfile = await import('../services/apiClient').then(m => m.getStudentById(user.id));
          const studentDjangoPk = (studentProfile as any).djangoPk || Number((studentProfile as any).pkId) || 0;
          if (!studentDjangoPk) {
              showToast('Could not resolve your student profile. Please log out and try again.', 'error');
              setProcessing(false);
              return;
          }

          // Build selections: map selected Course PKs → CourseOffering PKs via mountedInstances
          const activeYear = masterConfig.academicYear;
          const activeSem = masterConfig.semester;
          const selection = selectedCourses.flatMap(courseId => {
              const inst = mountedInstances.find(m =>
                  m.courseId === courseId &&
                  m.academicYear === activeYear &&
                  m.semester === activeSem
              );
              if (!inst) return [];
              if (!(inst.is_registration_open === true || inst.isRegistrationOpen === true)) {
                  const code = inst.courseCode || inst.code || courseId;
                  showToast(`Registration is closed for ${code}. Please contact the registrar.`, 'error');
                  return [];
              }
              return [{
                  offeringId: inst.id,
                  studentDjangoPk,
                  registrationType: 'REGULAR' as const,
                  semesterId: `${activeYear.replace('/', '_')}_${activeSem}`
              }];
          });

          if (selection.length === 0) {
              showToast('No valid mounted offerings found for your selection. Please refresh and try again.', 'error');
              setProcessing(false);
              return;
          }

          await saveStudentRegistrations(user.id, selection);
          showToast('Registration successful!');
          setIsRegisteredInSession(true);
      } catch (e: any) {
          const msg = e?.message || '';
          if (msg.includes('fee status') || msg.includes('PAID')) {
              showToast('Registration blocked: your fee balance must be fully paid. Please visit the finance office.', 'error');
          } else if (msg.includes('deadline')) {
              showToast('Registration deadline has passed for one or more courses.', 'error');
          } else if (msg.includes('closed')) {
              showToast('Registration is currently closed for one or more courses.', 'error');
          } else {
              showToast(`Registration failed: ${msg || 'Please try again.'}`, 'error');
          }
      } finally {
          setProcessing(false);
      }
  };


  const handleResitRegister = async () => {
      if (selectedResitCourses.length === 0 || !user) return;
      setResitProcessing(true);
      try {
          const { registerForResit } = await import('../services/apiClient');
          await Promise.all(
              selectedResitCourses.map(courseId => {
                  const courseCode = courseCatalog.find(c => c.id === courseId)?.course.code;
                  const mount = activeResitMounts.find(rm => rm.courseCode === courseCode);
                  if (!mount) {
                      throw new Error(`No active resit session found for ${courseCode || courseId}. Please contact the registrar.`);
                  }
                  return registerForResit(mount.id);
              })
          );
          showToast('Resit registration submitted!');
          setResitRegistered(true);
      } catch (e: any) {
          showToast(`Resit registration failed: ${e?.message || 'Please try again.'}`, 'error');
      } finally {
          setResitProcessing(false);
      }
  };


  const toggleStudentSelection = (id: string) => {
    if (isRegisteredInSession) return;
    if (!currentSessionConfig.isOpen) return;
    
    const deadline = new Date(currentSessionConfig.registrationCloseDate).getTime();
    if (currentSessionConfig.registrationCloseDate && Date.now() > deadline) return;

    const course = courseCatalog.find(c => c.id === id);
    if (course?.type === 'CORE') return;

    setSelectedCourses(prev => prev.includes(id) ? prev.filter(c => c !== id) : [...prev, id]);
  };

  const visibleCourses = useMemo(() => {
    if (configMode) {
        let list = [...courseCatalog];

        // Text search filter
        if (adminSearch.trim()) {
            const q = adminSearch.trim().toLowerCase();
            list = list.filter(c =>
                c.course.code.toLowerCase().includes(q) ||
                c.course.title.toLowerCase().includes(q)
            );
        }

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
    return courseCatalog.filter(c =>
        mountedInstances.some(inst =>
            inst.courseId === c.id &&
            inst.academicYear === masterConfig.academicYear &&
            inst.semester === masterConfig.semester &&
            // For tutors: only show courses assigned to them
            (user?.role !== UserRole.TUTOR || inst.tutorId === user?.id) &&
            // For students: filter to their programme and enforce isRegistrationOpen unless they've already registered
            (user?.role !== UserRole.STUDENT || 
                (
                    (!inst.programmeId || !studentProgId || inst.programmeId === studentProgId) &&
                    (inst.isRegistrationOpen || inst.is_registration_open || isRegisteredInSession)
                )
            )
        )
    );
  }, [configMode, mountedInstances, targetSemester, targetYear, masterConfig, adminFilterType, adminSearch, user, courseCatalog]);

  // Referred courses that have an active ResitMount created by an Admin/HOD
  const resitOfferings = useMemo(() => {
      const referredCodes = referredCourses.map(r => r.courseCode);
      const mountedResitCodes = new Set(activeResitMounts.map(rm => rm.courseCode));
      return courseCatalog.filter(c =>
          referredCodes.includes(c.course.code) &&
          mountedResitCodes.has(c.course.code) &&
          mountedInstances.some(inst =>
              inst.courseId === c.id &&
              inst.academicYear === masterConfig.academicYear &&
              inst.semester === masterConfig.semester
          )
      );
  }, [referredCourses, activeResitMounts, mountedInstances, masterConfig, courseCatalog]);

  const totalCredits = useMemo(() => {
      return courseCatalog
        .filter(c => selectedCourses.includes(c.id))
        .reduce((sum, c) => sum + c.course.credits, 0);
  }, [selectedCourses, courseCatalog]);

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
                    <div className="flex items-center gap-3 flex-wrap">
                        <div className="flex gap-2 bg-white dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                            <button
                                onClick={() => setAdminFilterType('ALL')}
                                className={`px-4 py-2 text-[10px] font-black uppercase tracking-widest rounded-lg transition-all ${adminFilterType === 'ALL' ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-400 hover:text-slate-600'}`}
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
                        <div className="relative">
                            <i className="fa-solid fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
                            <input
                                type="text"
                                placeholder="Search courses..."
                                value={adminSearch}
                                onChange={(e) => setAdminSearch(e.target.value)}
                                className="pl-8 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none w-56"
                            />
                        </div>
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

        {!configMode && user?.role === UserRole.STUDENT && !isRegisteredInSession && (visibleCourses.length === 0 || !currentSessionConfig.isOpen) && (
            <Card className="text-center py-16">
                <div className="flex flex-col items-center gap-4">
                    <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                        <i className="fa-solid fa-calendar-xmark text-2xl text-slate-400" />
                    </div>
                    <h3 className="text-lg font-semibold text-slate-700 dark:text-slate-300">Registration is Currently Closed</h3>
                    <p className="text-slate-500 dark:text-slate-400 max-w-md">
                        {visibleCourses.length === 0
                            ? 'The upcoming academic semester has not been mounted yet. Please check back later or contact your HOD for exact dates.'
                            : `Registration for ${masterConfig.academicYear} Semester ${masterConfig.semester} will open soon. Please check back later.`}
                    </p>
                </div>
            </Card>
        )}

        {!configMode && user?.role === UserRole.STUDENT && (isRegisteredInSession || (visibleCourses.length > 0 && currentSessionConfig.isOpen)) && (
            <div className="space-y-6">
                <RegistrationStatus
                    academicYear={masterConfig.academicYear}
                    semester={masterConfig.semester}
                    closeDate={currentSessionConfig.registrationCloseDate}
                    isOpenManual={currentSessionConfig.isOpen}
                    isRegistered={isRegisteredInSession}
                />

                {/* Per-offering registration countdown */}
                {!isRegisteredInSession && (() => {
                    const deadlines = mountedInstances
                        .filter((inst: any) =>
                            inst.academicYear === masterConfig.academicYear &&
                            inst.semester === masterConfig.semester &&
                            (inst.registrationDeadline || inst.registration_deadline)
                        )
                        .map((inst: any) => inst.registrationDeadline || inst.registration_deadline);
                    return deadlines.length > 0 ? <RegistrationCountdown deadlines={deadlines} /> : null;
                })()}

                {isRegisteredInSession && (
                    <div className="flex justify-end">
                        <Button
                            variant="ghost"
                            size="sm"
                            icon="fa-solid fa-file-pdf"
                            onClick={async () => {
                                const regCourses = selectedCourses.map(cId => {
                                    const off = courseCatalog.find(o => o.id === cId);
                                    return {
                                        courseCode: off?.course?.code || cId,
                                        courseTitle: off?.course?.title || 'Unknown',
                                        credits: off?.course?.credits || 0,
                                        type: off?.type || 'CORE',
                                        registrationType: 'REGULAR',
                                        registrationStatus: 'REGISTERED',
                                    };
                                });
                                const [{ pdf }, { default: CourseRegistrationPDF }] = await Promise.all([
                                    import('@react-pdf/renderer'),
                                    import('../components/pdf/CourseRegistrationPDF'),
                                ]);
                                const blob = await pdf(
                                    <CourseRegistrationPDF
                                        studentName={user?.name || ''}
                                        studentId={user?.id || ''}
                                        programme={user?.program || user?.department || ''}
                                        level={(user as any)?.level || '100'}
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
                      className={`group relative p-6 rounded-2xl border transition-all duration-300 cursor-pointer flex flex-col justify-between backdrop-blur-xl ${
                        isSelected 
                        ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-900/20 shadow-[0_8px_30px_rgb(0,0,0,0.04)] shadow-brand-500/20 scale-[1.02] ring-1 ring-brand-500/50' 
                        : 'border-slate-200/60 bg-white/80 dark:bg-slate-800/80 hover:border-slate-300 hover:shadow-xl hover:shadow-slate-200/50 dark:hover:shadow-black/50 hover:-translate-y-1'
                      } ${isRegisteredInSession || !currentSessionConfig.isOpen || isExpired ? 'cursor-default pointer-events-none' : ''}`}
                    >
                        <div className="absolute inset-0 bg-gradient-to-br from-white/40 to-white/10 dark:from-white/5 dark:to-transparent rounded-2xl pointer-events-none" />
                        
                        <div className="relative z-10">
                            <div className="flex justify-between items-start mb-4">
                                <span className={`px-2.5 py-1.5 rounded-md text-[10px] font-black uppercase tracking-widest shadow-sm border ${
                                    isSelected ? 'bg-brand-500 text-white border-brand-400' : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500'
                                }`}>
                                    {offering.course.code}
                                </span>

                                {!isRegisteredInSession && (
                                    <div className="flex items-center gap-2">
                                        <span className={`text-[10px] font-bold uppercase transition-colors ${isSelected ? 'text-brand-600 dark:text-brand-400' : 'text-slate-400'}`}>
                                            {isSelected ? 'Selected' : 'Add'}
                                        </span>
                                        
                                        <div 
                                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all duration-300 ease-spring border-2 ${
                                                isSelected 
                                                    ? 'bg-brand-500 border-brand-500 shadow-inner' 
                                                    : 'bg-slate-100 border-slate-200 dark:bg-slate-700 dark:border-slate-600 group-hover:border-slate-300'
                                            } ${(mount?.type === 'CORE' || !mount?.type) ? 'opacity-50 cursor-not-allowed' : ''}`}
                                        >
                                            <span
                                                className={`inline-block h-4 w-4 transform rounded-full shadow-md ring-0 transition duration-300 ease-spring ${
                                                    isSelected ? 'bg-white translate-x-6' : 'bg-white dark:bg-slate-300 translate-x-1'
                                                }`}
                                            />
                                        </div>
                                    </div>
                                )}

                                {isRegisteredInSession && <i className="fa-solid fa-circle-check text-emerald-500 text-xl drop-shadow-sm"></i>}
                            </div>
                            <h3 className={`font-black transition-colors line-clamp-2 min-h-[3.5rem] tracking-tight ${isSelected ? 'text-brand-900 dark:text-white text-lg' : 'text-slate-700 dark:text-slate-200 text-base'}`}>
                                {offering.course.title}
                            </h3>
                            <div className="mt-5 flex justify-between items-center text-xs text-slate-400 font-bold uppercase tracking-wider">
                                <Badge variant={(mount?.type === 'CORE' || !mount?.type) ? 'warning' : 'info'} size="sm" className="text-[9px] font-black uppercase tracking-widest shadow-sm">
                                    {mount?.type || 'CORE'}
                                </Badge>
                                <span className={isSelected ? 'text-brand-600 font-black' : ''}>{offering.course.credits} Units</span>
                            </div>
                        </div>

                        {!isRegisteredInSession && !isExpired && (
                            <div className="mt-6 pt-5 border-t border-slate-200/50 dark:border-slate-700/50 relative z-10">
                                <Button
                                    variant={isSelected ? 'primary' : 'secondary'}
                                    size="sm"
                                    fullWidth
                                    icon={isSelected ? 'fa-solid fa-check-double' : 'fa-solid fa-plus-circle'}
                                    disabled={mount?.type === 'CORE' || !mount?.type}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        toggleStudentSelection(offering.id);
                                    }}
                                    className={`rounded-xl font-black text-[10px] uppercase tracking-widest transition-all duration-300 ${
                                        isSelected ? 'shadow-[0_4px_15px_rgb(59,130,246,0.3)] hover:shadow-[0_6px_20px_rgb(59,130,246,0.4)]' : 'hover:bg-slate-100 dark:hover:bg-slate-700'
                                    }`}
                                >
                                    {isSelected ? 'Course Added' : 'Add Course'}
                                </Button>
                                {(mount?.type === 'CORE' || !mount?.type) && (
                                    <p className="text-[9px] text-center text-amber-600/80 dark:text-amber-400/80 mt-3 font-black uppercase tracking-widest flex items-center justify-center gap-1.5">
                                        <i className="fa-solid fa-lock text-[8px]" /> Mandatory Enrollment
                                    </p>
                                )}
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
      <ConfirmDialog
        isOpen={!!confirmConfig}
        onConfirm={() => { pendingAction?.(); setPendingAction(null); setConfirmConfig(null); }}
        onCancel={() => { setPendingAction(null); setConfirmConfig(null); }}
        title={confirmConfig?.title || ''}
        message={confirmConfig?.message || ''}
        variant={confirmConfig?.variant || 'danger'}
        confirmLabel="Confirm"
      />
    </div>
  );
};

export default CourseRegistration;
