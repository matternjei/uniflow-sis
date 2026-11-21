import { renderInstitutionPDF } from '../services/pdfService';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { UserRole, CourseOffering, AcademicResult, RegistrationType, SessionConfig, ResitMountRecord } from '../types';
import { useAuth } from '../context/AuthContext';
import ApiErrorBanner from '../components/ApiErrorBanner';
import { ApiError } from '../services/api';
import {
    fetchAcademicConfig,
    saveAcademicConfig,
    fetchStudentRegisteredCourseIds,
    checkHoldsForAction,
    fetchDepartments,
    fetchAllRegistrationCounts,
    saveStudentRegistrations,
    subscribeToStudentRegistrations,
    fetchStudentReferredCourses,
    fetchStudentResitRegistrations,
    fetchSessionConfig,
    saveSessionConfig,
    checkPrerequisitesMet,
    fetchActiveCoursesForEntry,
    fetchCourses,
    getResults,
} from '../services/dataService';
import {
    fetchMountedMetadata,
} from '../services/courseService';
import { getCurrentAcademicYear } from '../utils/dateUtils';
import RegistrationStatus from '../components/dashboard/RegistrationStatus';
import { useToast } from '../components/Toast';
import { PageHeader, Badge, Button, Card, EmptyState, Select } from '../components/ui';
import type { StudentResitRegistrationInfo } from '../services/api/studentService';
import { fetchEffectiveRegistrationClearance } from '../services/api';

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

const offeringMatchesStudentProgramme = (inst: any, student: any): boolean => {
    const offeringProgrammeId = String(inst.programmeId || inst.programme_id || '').trim().toLowerCase();
    const offeringProgrammeName = String(inst.programmeName || inst.programme_name || '').trim().toLowerCase();
    const studentProgrammeId = String(student?.programmeId || student?.programme_id || '').trim().toLowerCase();
    const studentProgrammeName = String(student?.program || '').trim().toLowerCase();

    if (!offeringProgrammeId && !offeringProgrammeName) return true;
    if (!studentProgrammeId && !studentProgrammeName) return true;

    return (
        (!!studentProgrammeId && offeringProgrammeId === studentProgrammeId) ||
        (!!studentProgrammeName && offeringProgrammeName === studentProgrammeName) ||
        (!!studentProgrammeName && offeringProgrammeId === studentProgrammeName)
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
  const [resitRegistrations, setResitRegistrations] = useState<StudentResitRegistrationInfo[]>([]);
  const [resitRegistered, setResitRegistered] = useState(false);
  const [resitProcessing, setResitProcessing] = useState(false);

  // Academic Master Config (Active Session Pointer)
  const [masterConfig, setMasterConfig] = useState({
      academicYear: getCurrentAcademicYear(),
      semester: '1'
  });

  // Current Session Settings
  const [currentSessionConfig, setCurrentSessionConfig] = useState({
      isOpen: false,
      registrationCloseDate: '',
      lateRegistrationMode: false,
  });
  const [registrationClearanceDecision, setRegistrationClearanceDecision] = useState<'NORMAL' | 'DENIED' | 'LOCKED' | 'CLEARED' | 'PENDING'>('NORMAL');
  const [registrationClearanceReason, setRegistrationClearanceReason] = useState('');

  // Admin Workspace State
  const [targetYear, setTargetYear] = useState('');
  const [targetSemester, setTargetSemester] = useState('1');
  const [targetDeadline, setTargetDeadline] = useState('');
  const [targetIsOpen, setTargetIsOpen] = useState(false);

  // Course catalog from Firestore
  const [courseCatalog, setCourseCatalog] = useState<CourseOffering[]>([]);

  // Mounted Metadata
  const [mountedInstances, setMountedInstances] = useState<any[]>([]);
  const [tutorCourses, setTutorCourses] = useState<CourseOffering[]>([]);
  const [regCounts, setRegCounts] = useState<Record<string, number>>({});

  // Tutor filter state
  const [tutorFilterSemester, setTutorFilterSemester] = useState<string>('ALL');


  const loadGlobalData = async (): Promise<{ academicYear: string; semester: string } | null> => {
      try {
          const mConfig = await fetchAcademicConfig();
          const activeYear = mConfig?.academicYear || getCurrentAcademicYear();
          const activeSem = mConfig?.semester || '1';

          setMasterConfig({
              academicYear: activeYear,
              semester: activeSem
          });
          
          const sessionConf = await fetchSessionConfig(activeYear, activeSem);
          setCurrentSessionConfig({
              ...(sessionConf as unknown as { isOpen: boolean; registrationCloseDate: string }),
              lateRegistrationMode: !!mConfig?.lateRegistrationMode,
          });

          const [mountedData, catalogData] = await Promise.all([
              fetchMountedMetadata(),
              fetchCourses(),
          ]);
          setMountedInstances(mountedData.instances);
          setCourseCatalog(catalogData);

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
              const studentLevel = Number((user as any)?.level || 100);
              const allRegs = await fetchStudentRegisteredCourseIds(user.id, activeYear, activeSem, studentLevel);
              const isRegistered = allRegs.length > 0;
              setIsRegisteredInSession(isRegistered);
              if ((mConfig as any)?.id) {
                  try {
                      const effective = await fetchEffectiveRegistrationClearance({
                          academicConfigId: (mConfig as any).id,
                          registrationType: 'REGULAR',
                      });
                      setRegistrationClearanceDecision(effective.decision);
                      setRegistrationClearanceReason(effective.reason || '');
                  } catch {
                      setRegistrationClearanceDecision('NORMAL');
                      setRegistrationClearanceReason('');
                  }
              }

              if (isRegistered) {
                  setSelectedCourses(allRegs);
              } else {
                  const coreIds = mountedData.instances
                      .filter(inst =>
                          inst.academicYear === activeYear &&
                          inst.semester === activeSem &&
                          (inst.type === 'CORE' || !inst.type) &&
                          inst.level === studentLevel &&
                          offeringMatchesStudentProgramme(inst, user) &&
                          (inst.is_registration_open === true || inst.isRegistrationOpen === true)
                      )
                      .map(inst => inst.courseId);
                  setSelectedCourses(coreIds);
              }

              // Load referred courses, active resit mounts, and existing resit registrations
              const semIdForResit = `${activeYear.replace('/', '_')}_${activeSem}`;
              const resitSemIdForResit = `${semIdForResit}_RESIT`;
              const [
                  referredRaw,
                  existingResitRegistrations,
                  currentSemResults,
                  regularTokenResitMounts,
                  resitTokenResitMounts,
              ] = await Promise.all([
                  fetchStudentReferredCourses(user.id),
                  fetchStudentResitRegistrations(user.id, activeYear, activeSem),
                  getResults({ semester_id: semIdForResit }),
                  import('../services/api').then(m => m.getActiveResitMounts(semIdForResit)),
                  import('../services/api').then(m => m.getActiveResitMounts(resitSemIdForResit)),
              ]);
              const resitMounts = [
                  ...(regularTokenResitMounts as any[]),
                  ...(resitTokenResitMounts as any[]),
              ].filter((mount, index, all) =>
                  all.findIndex(candidate => String(candidate.id) === String(mount.id)) === index
              );
              setActiveResitMounts((resitMounts as any[]).map((rm: any) => ({
                  id: rm.id,
                  courseCode: rm.courseCode || rm.course_code,
                  courseTitle: rm.courseTitle || rm.course_title,
                  semesterId: rm.semesterId || rm.semester_id,
                  date: rm.date,
                  venue: rm.venue,
                  isActive: rm.isActive ?? rm.is_active,
              })));

              // Suppress referred courses that the student is already re-taking this semester.
              // We check both formal registrations AND existing result records for the current
              // semester to ensure that any active engagement hides the past failure.
              const currentSemCourseCodes = new Set(
                  currentSemResults
                      .filter(r => {
                          const type = String((r as any).registrationType || '').toUpperCase();
                          return type === 'RESIT' || type === 'TRAIL';
                      })
                      .map(r => r.courseCode)
                      .filter(Boolean)
              );
              
              const registeredCourseCodes = new Set(
                  mountedData.instances
                      .filter(inst => allRegs.includes(String(inst.courseId || '')))
                      .map(inst => inst.courseCode || inst.code || (inst as any).course?.code)
                      .filter(code => !!code && !currentSemCourseCodes.has(code))
              );
              
              // Combine both sets
              currentSemCourseCodes.forEach(code => registeredCourseCodes.add(code));
              
              const registeredResitCodes = new Set(
                  existingResitRegistrations
                      .map(reg => reg.courseCode)
                      .filter(Boolean)
              );
              setResitRegistrations(existingResitRegistrations);

              const filteredReferred = referredRaw.filter(r => !registeredCourseCodes.has(r.courseCode));
              const referredByCode = new Map(filteredReferred.map(result => [result.courseCode, result]));
              for (const reg of existingResitRegistrations) {
                  if (!referredByCode.has(reg.courseCode)) {
                      referredByCode.set(reg.courseCode, {
                          id: reg.originalResultId || reg.id,
                          studentId: user.id,
                          studentName: user.name || '',
                          courseCode: reg.courseCode,
                          courseTitle: reg.courseTitle,
                          score: typeof reg.originalScore === 'number' ? reg.originalScore : 0,
                          grade: reg.originalGrade || 'E',
                          status: 'PUBLISHED',
                          semesterId: reg.originalSemesterId,
                          mountId: reg.originalMountId,
                          isActiveForGpa: true,
                      } as AcademicResult);
                  }
              }
              const displayReferred = Array.from(referredByCode.values());
              setReferredCourses(displayReferred);
              const carriedCodes = new Set(
                  displayReferred
                      .filter(r => r.isCarriedForward)
                      .map(r => r.courseCode)
                      .filter(Boolean)
              );
              if (!isRegistered && carriedCodes.size > 0) {
                  const carriedCourseIds = mountedData.instances
                      .filter(inst =>
                          inst.academicYear === activeYear &&
                          inst.semester === activeSem &&
                          carriedCodes.has(inst.courseCode || inst.code || inst.course?.code)
                      )
                      .map(inst => String(inst.courseId))
                      .filter(Boolean);
                  if (carriedCourseIds.length > 0) {
                      setSelectedCourses(prev => Array.from(new Set([...prev, ...carriedCourseIds])));
                  }
              }
              if (existingResitRegistrations.length > 0) {
                  setResitRegistered(true);
                  setSelectedResitCourses(
                      catalogData
                          .filter(course => registeredResitCodes.has(course.course.code))
                          .map(course => course.id)
                  );
              } else {
                  setResitRegistered(false);
                  setSelectedResitCourses([]);
                  setResitRegistrations([]);
              }
          }
          return { academicYear: activeYear, semester: activeSem };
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
          return null;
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
    let cancelled = false;
    if (user) {
        loadGlobalData().then(active => {
            if (cancelled || user.role !== UserRole.STUDENT || !active) return;
            unsubscribe = subscribeToStudentRegistrations(user.id, (ids) => {
                if (cancelled) return;
                const registered = ids.length > 0;
                setIsRegisteredInSession(registered);
                if (registered) setSelectedCourses(ids);
            }, active.academicYear, active.semester, Number((user as any)?.level || 100));
        });
    }
    return () => {
        cancelled = true;
        if (unsubscribe) unsubscribe();
    };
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

  const handleRegister = async () => {
      if (selectedCourses.length === 0 || !user) return;
      if (registrationClearanceDecision === 'DENIED') {
          showToast(`Registration denied${registrationClearanceReason ? `: ${registrationClearanceReason}` : '.'}`, 'error');
          return;
      }
      if (registrationClearanceDecision === 'LOCKED') {
          showToast('Your registration is locked for this semester.', 'error');
          return;
      }
      if (registrationClearanceDecision === 'PENDING') {
          showToast('Late registration requires clearance from your department.', 'error');
          return;
      }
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
          const studentProfile = await import('../services/api').then(m => m.getStudentById(user.id));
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
                  m.semester === activeSem &&
                  offeringMatchesStudentProgramme(m, user)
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
          } else if (msg.includes('Late registration requires clearance')) {
              showToast('Late registration requires clearance from your department.', 'error');
          } else if (msg.includes('Registration denied')) {
              showToast(msg, 'error');
          } else if (msg.includes('Registration locked')) {
              showToast('Your registration is locked for this semester.', 'error');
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
          const { registerForResit } = await import('../services/api');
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
          await loadGlobalData();
      } catch (e: any) {
          showToast(`Resit registration failed: ${e?.message || 'Please try again.'}`, 'error');
      } finally {
          setResitProcessing(false);
      }
  };


  const toggleStudentSelection = (id: string) => {
    if (isRegisteredInSession) return;
    const isLateCleared = registrationClearanceDecision === 'CLEARED';
    if (['PENDING', 'DENIED', 'LOCKED'].includes(registrationClearanceDecision)) return;
    if (!currentSessionConfig.isOpen && !isLateCleared) return;
    
    const deadline = new Date(currentSessionConfig.registrationCloseDate).getTime();
    if (currentSessionConfig.registrationCloseDate && Date.now() > deadline && !isLateCleared) return;

    // Check mount type (set by admin when mounting), not catalog type
    const mount = mountedInstances.find(inst =>
        inst.courseId === id &&
        inst.academicYear === masterConfig.academicYear &&
        inst.semester === masterConfig.semester
    );
    const courseCode = courseCatalog.find(c => c.id === id)?.course.code;
    const isCarriedForward = referredCourses.some(r =>
        r.isCarriedForward && r.courseCode === courseCode
    );
    if (isCarriedForward) return;
    if (mount?.type === 'CORE' || !mount?.type) return;

    setSelectedCourses(prev => prev.includes(id) ? prev.filter(c => c !== id) : [...prev, id]);
  };

  const visibleCourses = useMemo(() => {
    const carriedCodes = new Set(
        referredCourses.filter(r => r.isCarriedForward).map(r => r.courseCode)
    );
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
                    offeringMatchesStudentProgramme(inst, user) &&
                    (inst.level === ((user as any)?.level || 100) || carriedCodes.has(c.course.code)) &&
                    (inst.isRegistrationOpen || inst.is_registration_open || isRegisteredInSession)
                )
            )
        )
    );
  }, [mountedInstances, masterConfig, user, courseCatalog, referredCourses, isRegisteredInSession]);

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

  const displayedCourses = useMemo(() => {
      if (!isRegisteredInSession) return visibleCourses;
      return visibleCourses.filter(offering => selectedCourses.includes(offering.id));
  }, [isRegisteredInSession, selectedCourses, visibleCourses]);

  const totalCredits = useMemo(() => {
      return courseCatalog
        .filter(c => selectedCourses.includes(c.id))
        .reduce((sum, c) => sum + c.course.credits, 0);
  }, [selectedCourses, courseCatalog]);

  const regularPdfCourses = useMemo(() => selectedCourses.map(cId => {
      const off = courseCatalog.find(o => o.id === cId);
      return {
          courseCode: off?.course?.code || cId,
          courseTitle: off?.course?.title || 'Unknown',
          credits: off?.course?.credits || 0,
          type: off?.type || 'CORE',
          registrationType: RegistrationType.REGULAR,
          registrationStatus: 'REGISTERED',
      };
  }), [selectedCourses, courseCatalog]);

  const resitPdfCourses = useMemo(() => resitRegistrations.map(reg => {
      const off = courseCatalog.find(o => o.course?.code === reg.courseCode);
      return {
          courseCode: reg.courseCode,
          courseTitle: reg.courseTitle || off?.course?.title || 'Unknown',
          credits: off?.course?.credits || 0,
          type: off?.type || 'CORE',
          registrationType: RegistrationType.TRAIL,
          registrationStatus: 'REGISTERED',
      };
  }), [resitRegistrations, courseCatalog]);

  const downloadRegistrationPdf = async (
      courses: typeof regularPdfCourses,
      registrationType: RegistrationType.REGULAR | RegistrationType.TRAIL | RegistrationType.RESIT,
      filename: string,
  ) => {
      const [{ default: CourseRegistrationPDF }] = await Promise.all([
          import('../components/pdf/CourseRegistrationPDF'),
      ]);
      const blob = await renderInstitutionPDF(
          <CourseRegistrationPDF
              studentName={user?.name || ''}
              studentId={user?.id || ''}
              programme={user?.program || user?.department || ''}
              level={(user as any)?.level || '100'}
              academicYear={masterConfig.academicYear}
              semester={masterConfig.semester}
              courses={courses}
              registrationType={registrationType}
              date={new Date().toLocaleDateString('en-GB')}
          />
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
  };

  if (!hasLoaded) return <div className="p-20 text-center animate-pulse font-bold text-slate-400">Loading courses...</div>;

  const nowTime = Date.now();
  const deadlineTime = currentSessionConfig.registrationCloseDate ? new Date(currentSessionConfig.registrationCloseDate).getTime() : Infinity;
  const isExpired = !isRegisteredInSession && nowTime > deadlineTime;
  const clearanceEnforced = ['PENDING', 'DENIED', 'CLEARED', 'LOCKED'].includes(registrationClearanceDecision);
  const registrationBlockedByClearance = ['PENDING', 'DENIED'].includes(registrationClearanceDecision);
  const canSubmitRegularRegistration = !isRegisteredInSession
      && !registrationBlockedByClearance
      && registrationClearanceDecision !== 'LOCKED'
      && (currentSessionConfig.isOpen || registrationClearanceDecision === 'CLEARED')
      && (!isExpired || registrationClearanceDecision === 'CLEARED');

  return (
    <div className="space-y-5 pb-32">
        {/* Django API error banner — only visible when VITE_USE_DJANGO_BACKEND=true and a request fails */}
        <ApiErrorBanner error={apiError} onDismiss={() => setApiError(null)} />

        <PageHeader
            title={configMode ? 'Academic Configuration' : user?.role === UserRole.TUTOR ? 'My Courses' : 'Course Registration'}
            subtitle={`${masterConfig.academicYear} Session · Semester ${masterConfig.semester}`}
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
            <div className="space-y-6 rounded-[28px] border border-[#bec9c5]/70 bg-white/95 p-5 shadow-soft animate-slide-up dark:border-slate-700 dark:bg-slate-800 md:p-6">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div className="space-y-3 bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-soft border border-[#bec9c5]/70 dark:border-slate-700">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">1. Active Session</label>
                        <div className="space-y-3 mt-2">
                            <div>
                                <label className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Academic Year</label>
                                <input
                                    type="text"
                                    value={targetYear}
                                    onChange={(e) => setTargetYear(e.target.value)}
                                    placeholder="e.g. 2025/2026"
                                    className="w-full p-3 rounded-xl border border-[#bec9c5] bg-[#f1f8f7] dark:bg-slate-900 text-sm focus:ring-2 focus:ring-brand-600/20 text-slate-900 dark:text-white"
                                />
                            </div>
                            <div>
                                <label className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Semester</label>
                                <select
                                    value={targetSemester}
                                    onChange={(e) => setTargetSemester(e.target.value)}
                                    className="w-full p-3 rounded-xl border border-[#bec9c5] bg-[#f1f8f7] dark:bg-slate-900 text-sm focus:ring-2 focus:ring-brand-600/20 text-slate-900 dark:text-white"
                                >
                                    <option value="1">Semester 1</option>
                                    <option value="2">Semester 2</option>
                                </select>
                            </div>
                        </div>
                    </div>

                    <div className="space-y-6">
                        <div className="space-y-3 bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-soft border border-[#bec9c5]/70 dark:border-slate-700">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">2. Registration Deadline</label>
                            <div className="flex flex-col gap-3 mt-2">
                                <input
                                    type="datetime-local"
                                    value={targetDeadline}
                                    onChange={(e) => setTargetDeadline(e.target.value)}
                                    className="w-full p-3 rounded-xl border border-[#bec9c5] bg-[#f1f8f7] dark:bg-slate-900 text-sm focus:ring-2 focus:ring-brand-600/20 text-slate-900 dark:text-white"
                                />
                            </div>
                        </div>
                        <div className="space-y-3 bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-soft border border-[#bec9c5]/70 dark:border-slate-700">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">3. Portal Visibility</label>
                            <div className="flex items-center justify-between p-4 bg-[#f1f8f7] dark:bg-slate-900 rounded-xl mt-2 border border-[#bec9c5]/60 dark:border-slate-700">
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

                    <div className="space-y-4 bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-soft border border-[#bec9c5]/70 dark:border-slate-700 flex flex-col justify-between">
                        <div>
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">4. Course Mounting</label>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                                Mount courses, assign tutors, and manage semester offerings in the Course Manager.
                            </p>
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            icon="fa-solid fa-chalkboard-user"
                            onClick={() => navigate('/course-manager')}
                        >
                            Open Course Manager
                        </Button>
                    </div>
                </div>

                <div className="flex justify-end border-t border-[#bec9c5]/70 pt-5 dark:border-slate-700">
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

        {!configMode && user?.role === UserRole.STUDENT && !isRegisteredInSession && (visibleCourses.length === 0 || (!currentSessionConfig.isOpen && !clearanceEnforced)) && (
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

        {!configMode && user?.role === UserRole.STUDENT && (isRegisteredInSession || (visibleCourses.length > 0 && (currentSessionConfig.isOpen || clearanceEnforced))) && (
            <div className="space-y-5">
                <RegistrationStatus
                    academicYear={masterConfig.academicYear}
                    semester={masterConfig.semester}
                    closeDate={currentSessionConfig.registrationCloseDate}
                    isOpenManual={currentSessionConfig.isOpen}
                    isRegistered={isRegisteredInSession}
                    showMyCoursesHint={false}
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
                            onClick={() => downloadRegistrationPdf(
                                regularPdfCourses,
                                RegistrationType.REGULAR,
                                `Registration_${user?.id}_${masterConfig.semester}.pdf`,
                            )}
                            className="text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-900/20"
                        >
                            Download Registration PDF
                        </Button>
                    </div>
                )}

                {!isRegisteredInSession && registrationClearanceDecision === 'PENDING' && (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
                        <p className="font-bold">Late registration requires clearance</p>
                        <p className="text-sm">Contact your HOD or admin before submitting course registration.</p>
                    </div>
                )}

                {!isRegisteredInSession && registrationClearanceDecision === 'DENIED' && (
                    <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-red-700 dark:border-red-900/60 dark:bg-red-950/20 dark:text-red-200">
                        <p className="font-bold">Registration denied</p>
                        <p className="text-sm">{registrationClearanceReason || 'Contact your department for details.'}</p>
                    </div>
                )}

                {canSubmitRegularRegistration && (
                    <div className="flex flex-col items-center justify-between gap-5 rounded-[24px] border border-[#bec9c5]/70 bg-white p-5 shadow-soft animate-slide-up dark:border-slate-700 dark:bg-slate-800 md:flex-row">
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
        {!configMode && user?.role === UserRole.STUDENT && (resitRegistered || referredCourses.length > 0) && (
            resitRegistered ? (
                <div className="bg-emerald-50 dark:bg-emerald-900/20 border-l-4 border-emerald-500 p-4 rounded-r-lg mb-6 flex flex-col gap-4 animate-slide-up shadow-sm sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-4">
                        <div className="bg-emerald-100 dark:bg-emerald-900/50 p-2 rounded-full text-emerald-600 dark:text-emerald-400 shrink-0">
                            <i className="fa-solid fa-circle-check text-lg"></i>
                        </div>
                        <div>
                            <h4 className="font-bold text-emerald-900 dark:text-emerald-100">Resit Registration Complete</h4>
                            <p className="text-sm text-emerald-800 dark:text-emerald-300 mt-1 leading-relaxed">
                                {resitRegistrations.length > 0
                                    ? `${resitRegistrations.length} resit course${resitRegistrations.length === 1 ? '' : 's'} registered for Semester ${masterConfig.semester}`
                                    : 'No resit courses registered'}
                            </p>
                        </div>
                    </div>
                    <Button
                        variant="ghost"
                        size="sm"
                        icon="fa-solid fa-file-pdf"
                        onClick={() => downloadRegistrationPdf(
                            resitPdfCourses,
                            RegistrationType.TRAIL,
                            `Resit_Registration_${user?.id}_${masterConfig.semester}.pdf`,
                        )}
                        className="text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-900/20 sm:self-center"
                    >
                        Download Resit Registration PDF
                    </Button>
                </div>
            ) : (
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
                                                    setSelectedResitCourses(prev =>
                                                        prev.includes(offering.id)
                                                            ? prev.filter(id => id !== offering.id)
                                                            : [...prev, offering.id]
                                                    );
                                                }}
                                                className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${
                                                    isChosen
                                                        ? 'border-amber-500 bg-amber-50 dark:bg-amber-900/20 shadow-md'
                                                        : 'border-[#bec9c5] bg-white dark:bg-slate-800 hover:border-amber-300'
                                                }`}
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
                                                        {isChosen ? 'Selected for Resit' : 'Click to Select'}
                                                    </span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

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
                            </>
                        )}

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
            )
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
                                className="bg-white dark:bg-slate-800 rounded-2xl border border-[#bec9c5]/80 dark:border-slate-700 p-5 shadow-soft hover:shadow-soft-lg hover:border-brand-300 dark:hover:border-brand-700 transition-all cursor-pointer group"
                                onClick={() => navigate('/results-entry', { state: { courseId: offering.id } })}
                            >
                                <div className="flex items-start justify-between mb-3">
                                    <div className="w-10 h-10 rounded-2xl bg-brand-50 dark:bg-brand-900/30 flex items-center justify-center shrink-0">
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
                                <div className="mt-4 pt-3 border-t border-[#bec9c5]/70 dark:border-slate-700 flex justify-between items-center">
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

        {/* STUDENT / ADMIN COURSE GRID — hidden from tutors, config mode, and completed student registrations */}
        {!configMode && user?.role !== UserRole.TUTOR && !isRegisteredInSession && (
        <div className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 ${(!canSubmitRegularRegistration || isRegisteredInSession) ? 'opacity-75' : ''}`}>
            {displayedCourses.map(offering => {
                const isSelected = selectedCourses.includes(offering.id);

                const mount = mountedInstances.find(inst =>
                    inst.courseId === offering.id &&
                    inst.academicYear === masterConfig.academicYear &&
                    inst.semester === masterConfig.semester
                );

                return (
                    <div 
                      key={offering.id} 
                      onClick={() => toggleStudentSelection(offering.id)}
                      className={`group relative p-6 rounded-2xl border transition-all duration-300 cursor-pointer flex flex-col justify-between backdrop-blur-xl ${
                        isSelected 
                        ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-900/20 shadow-[0_8px_30px_rgb(0,0,0,0.04)] shadow-brand-500/20 scale-[1.02] ring-1 ring-brand-500/50' 
                        : 'border-[#bec9c5]/80 bg-white/90 dark:bg-slate-800/80 hover:border-brand-200 hover:shadow-soft-lg dark:hover:shadow-black/50 hover:-translate-y-1'
                      } ${isRegisteredInSession || !canSubmitRegularRegistration ? 'cursor-default pointer-events-none' : ''}`}
                    >
                        <div className="relative z-10">
                            <div className="flex justify-between items-start mb-4">
                                <span className={`px-2.5 py-1.5 rounded-md text-[10px] font-black uppercase tracking-widest shadow-sm border ${
                                    isSelected ? 'bg-brand-500 text-white border-brand-400' : 'bg-[#f1f8f7] dark:bg-slate-900 border-[#bec9c5] dark:border-slate-700 text-slate-500'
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

                        {canSubmitRegularRegistration && (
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
                                        isSelected ? 'shadow-soft hover:shadow-soft-lg' : 'hover:bg-[#f1f8f7] dark:hover:bg-slate-700'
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

    </div>
  );
};

export default CourseRegistration;
