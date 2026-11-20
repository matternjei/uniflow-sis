
import React, { useEffect, useState, useMemo } from 'react';
import { ResultStatus, AcademicResult, UserRole, CourseOffering, RegistrationType, GpaSnapshot, AuditLog } from '../types';

type HydratedCourseOffering = CourseOffering & { academicYear?: string; registrationType?: RegistrationType };
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useFeatures } from '../context/FeatureContext';
import ApiErrorBanner from '../components/ApiErrorBanner';
import { ApiError } from '../services/api';
import { PageHeader, Badge, Button, EmptyState, Modal, Card } from '../components/ui';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceLine } from 'recharts';
import { downloadPDF } from '../services/pdfService';
import type { TranscriptSession, TranscriptSessionRow } from '../components/pdf/TranscriptPDF';
import {
    fetchStudentRegistrations,
    fetchCourses,
    fetchMountedCourses,
    fetchAcademicConfig,
    fetchGpaHistory,
    getAuditLogsForDocument,
    fetchStudentResults,
    fetchStudentAssessments,
    fetchAssessmentConfig,
    markResultsAsViewed,
    USE_DJANGO_BACKEND,
    subscribeToStudentResults,
    subscribeToAssessmentRules,
} from '../services/dataService';
import AssessmentGate from '../components/AssessmentGate';
import { Link } from 'react-router-dom';

// Typed shape used by the session grouping and GPA calculation in this component.
interface SessionCourseRow {
    course: CourseOffering['course'];
    result: AcademicResult | undefined;
    registrationType: RegistrationType;
    isReleased: boolean;
    isApproved: boolean;
    isCAVisible: boolean;
    isCurrent: boolean;
}

const isResitRegistration = (registrationType?: RegistrationType | string) =>
    registrationType === RegistrationType.TRAIL || registrationType === RegistrationType.RESIT;

const academicYearStart = (value?: string | number | null) => String(value || '').split('/')[0];

const semesterIdFor = (academicYear: string | undefined, semester: string | undefined, registrationType?: RegistrationType | string) => {
    if (!academicYear || !semester) return undefined;
    const yearStart = academicYear.includes('/') ? academicYear.split('/')[0] : academicYear;
    const yearNumber = Number(yearStart);
    if (!Number.isFinite(yearNumber)) return undefined;
    const base = `${yearNumber}_${yearNumber + 1}_${semester}`;
    return isResitRegistration(registrationType) ? `${base}_RESIT` : base;
};

const sessionKeyFromResult = (semesterId: string | undefined) => {
    const parts = String(semesterId || '').split('_');
    if (parts.length < 3 || !parts[0] || !parts[1]) return 'Historical Session';
    const semester = parts[2];
    const isResit = parts.some(part => part.toUpperCase() === 'RESIT');
    return `${parts[0]}/${parts[1]} Session (Semester ${semester}${isResit ? ' Resit' : ''})`;
};

const sessionSortParts = (sessionName: string): [number, number, number, string] => {
    const match = sessionName.match(/(\d{4})(?:\/\d{4})?.*Semester\s+(\d+)(\s+Resit)?/i);
    if (!match) return [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 0, sessionName];
    return [
        Number(match[1]),
        Number(match[2]),
        match[3] ? 1 : 0,
        sessionName,
    ];
};

const compareSessionNames = (a: string, b: string) => {
    const left = sessionSortParts(a);
    const right = sessionSortParts(b);
    return left[0] - right[0]
        || left[1] - right[1]
        || left[2] - right[2]
        || left[3].localeCompare(right[3]);
};

const gpaSnapshotSortParts = (snapshot: GpaSnapshot): [number, number, number] => {
    const parts = String(snapshot.semesterId || '').split('_');
    const year = Number(parts[0] || academicYearStart(snapshot.academicYear));
    const semester = Number(parts.find((part, index) => index >= 2 && /^\d+$/.test(part)) || snapshot.semester);
    const isResit = parts.some(part => part.toUpperCase().includes('RESIT')) || String(snapshot.semester).toUpperCase().includes('RESIT');
    return [
        Number.isFinite(year) ? year : Number.MAX_SAFE_INTEGER,
        Number.isFinite(semester) ? semester : Number.MAX_SAFE_INTEGER,
        isResit ? 1 : 0,
    ];
};

const compareGpaSnapshots = (a: GpaSnapshot, b: GpaSnapshot) => {
    const left = gpaSnapshotSortParts(a);
    const right = gpaSnapshotSortParts(b);
    return left[0] - right[0]
        || left[1] - right[1]
        || left[2] - right[2]
        || String(a.semesterId).localeCompare(String(b.semesterId));
};

// --- Audit History Modal ---
const AuditHistoryModal: React.FC<{ resultId: string; onClose: () => void }> = ({ resultId, onClose }) => {
    const [logs, setLogs] = useState<AuditLog[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const loadLogs = async () => {
            try {
                const data = await getAuditLogsForDocument('results', resultId);
                setLogs(data);
            } catch (err) {
                console.error(err);
            } finally {
                setLoading(false);
            }
        };
        loadLogs();
    }, [resultId]);

    const formatTs = (ts: string) => {
        try { return new Date(ts).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
        catch { return ts; }
    };

    return (
        <Modal isOpen={true} onClose={onClose} title="Result History" size="xl">
            <p className="text-xs text-slate-400 font-mono -mt-2 mb-4">{resultId}</p>
            <div className="space-y-3">
                {loading && <div className="text-center py-8 text-slate-400"><i className="fa-solid fa-spinner fa-spin"></i></div>}
                {!loading && logs.length === 0 && (
                    <p className="text-center text-slate-400 py-8 text-sm">No audit entries found for this result.</p>
                )}
                {!loading && logs.map(log => (
                    <div key={log.id} className="border border-[#bec9c5]/70 dark:border-slate-700 rounded-2xl p-3">
                        <div className="flex items-center justify-between gap-2 mb-1">
                            <Badge variant="neutral" size="sm">{log.action.replace(/_/g, ' ')}</Badge>
                            <span className="text-[10px] text-slate-400 font-mono whitespace-nowrap">{formatTs(log.timestamp)}</span>
                        </div>
                        <p className="text-xs text-slate-500">Actor: <span className="font-mono text-slate-700 dark:text-slate-300">{log.userId}</span></p>
                        {log.details && <p className="text-xs text-slate-500 mt-0.5">{log.details}</p>}
                        {(log.oldValue || log.newValue) && (
                            <details className="mt-2">
                                <summary className="cursor-pointer text-brand-600 text-[10px] font-bold">View diff</summary>
                                <div className="mt-1 space-y-1">
                                    {log.oldValue && (
                                        <pre className="bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 rounded p-1.5 text-[10px] overflow-x-auto">
                                            {JSON.stringify(log.oldValue, null, 2)}
                                        </pre>
                                    )}
                                    {log.newValue && (
                                        <pre className="bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 rounded p-1.5 text-[10px] overflow-x-auto">
                                            {JSON.stringify(log.newValue, null, 2)}
                                        </pre>
                                    )}
                                </div>
                            </details>
                        )}
                    </div>
                ))}
            </div>
        </Modal>
    );
};

const StudentResults: React.FC = () => {
  const { user } = useAuth();
  const { flags } = useFeatures();
  const location = useLocation(); 
  const [allRegistrations, setAllRegistrations] = useState<HydratedCourseOffering[]>([]);
  const [allResults, setAllResults] = useState<AcademicResult[]>([]);
  const [courseCatalog, setCourseCatalog] = useState<CourseOffering[]>([]);
  const [activeConfig, setActiveConfig] = useState<any>(null);
  const [gpaHistory, setGpaHistory] = useState<GpaSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSessionFilter, setSelectedSessionFilter] = useState<string>('ALL');
  // Django API error state — shown when VITE_USE_DJANGO_BACKEND=true and a request fails.
  const [apiError, setApiError] = useState<ApiError | null>(null);

  const [assessmentGateOpen, setAssessmentGateOpen] = useState(false);
  const [allEvalsComplete, setAllEvalsComplete] = useState(false);
  const [gateCompletedAt, setGateCompletedAt] = useState(0);
  useEffect(() => {
    const unsub = subscribeToAssessmentRules(setAssessmentGateOpen);
    return () => unsub();
  }, []);
  const isManagement = user?.role === UserRole.HOD || user?.role === UserRole.ADMIN;
  const [targetStudent, setTargetStudent] = useState<{id: string, name: string, studentId?: string} | null>(null);
  const [historyResultId, setHistoryResultId] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);

  useEffect(() => {
      if (location.state?.targetStudentId) {
          setTargetStudent({
              id: location.state.targetStudentId,
              name: location.state.targetStudentName || 'Student',
              studentId: location.state.targetStudentId
          });
      }
  }, [location.state]);

  const effectiveStudentId = isManagement ? (targetStudent?.studentId || targetStudent?.id) : (user?.id);
  const effectiveStudentName = isManagement ? (targetStudent?.name || 'Select a student') : user?.name;

  useEffect(() => {
    let unsubscribe: () => void;

    const loadFullAcademicHistory = async () => {
        if (!effectiveStudentId) {
            setLoading(false);
            return;
        }

        setLoading(true);
        try {
            const [catalogData, mountedData, registrations, config, assessmentConfig] = await Promise.all([
                fetchCourses(),
                fetchMountedCourses(),
                fetchStudentRegistrations(effectiveStudentId),
                fetchAcademicConfig(),
                fetchAssessmentConfig(),
            ]);

            const finalCatalog = catalogData;
            setCourseCatalog(finalCatalog);
            setActiveConfig(config);
            
            // HYDRATION: Map IDs to full CourseOffering objects for the AssessmentGate
            const hydratedRegs = registrations.map(reg => {
                const mount = mountedData.raw.find(m => m.mountId === reg.mountId);
                const catalogItem = finalCatalog.find(c => c.id === reg.courseId);
                
                if (!catalogItem) return null;

                return {
                    ...catalogItem,
                    mountId: reg.mountId,
                    academicYear: mount?.academicYear || config?.academicYear || 'Historical',
                    semester: mount?.semester || config?.semester || '1',
                    tutorId: mount?.tutorId || catalogItem.tutorId,
                    tutorName: mount?.tutorName || catalogItem.tutorName,
                    registrationType: (reg as unknown as Record<string, unknown>).registrationType as RegistrationType || RegistrationType.REGULAR,
                } as HydratedCourseOffering;
            }).filter((r): r is HydratedCourseOffering => r !== null);

            setAllRegistrations(hydratedRegs);

            let shouldHoldAtAssessmentGate = false;
            if (!isManagement && effectiveStudentId) {
                try {
                    const assessments = await fetchStudentAssessments(effectiveStudentId);
                    const submittedCourseIds = new Set(assessments.map((a: any) => String(a.courseId)));
                    const activeHydratedRegs = hydratedRegs.filter(r =>
                        academicYearStart((r as any).academicYear) === academicYearStart(config?.academicYear) &&
                        String(r.semester) === String(config?.semester)
                    );
                    const allDone = activeHydratedRegs.length > 0 && activeHydratedRegs.every(
                        r => submittedCourseIds.has(String((r as any).mountId || r.id))
                    );
                    setAllEvalsComplete(allDone);
                    shouldHoldAtAssessmentGate = !!(
                        (assessmentGateOpen || assessmentConfig?.isActive) &&
                        flags.student_lecturer_assessment &&
                        activeHydratedRegs.length > 0 &&
                        !allDone
                    );
                } catch {
                    setAllEvalsComplete(false);
                }
            }

            if (shouldHoldAtAssessmentGate) {
                setAllResults([]);
                setGpaHistory([]);
                setLoading(false);
                return;
            }

            const historyPromise = fetchGpaHistory(effectiveStudentId);

            if (USE_DJANGO_BACKEND) {
                // Django mode: fetch results directly (Firestore subscription uses
                // Firestore doc IDs which don't match Django student IDs)
                const [history, results] = await Promise.all([
                    historyPromise,
                    fetchStudentResults(effectiveStudentId)
                ]);
                setGpaHistory(history);
                setAllResults(results);
                setLoading(false);
            } else {
                const history = await historyPromise;
                setGpaHistory(history);
                unsubscribe = subscribeToStudentResults(effectiveStudentId, (fetchedResults) => {
                    setAllResults(fetchedResults);
                    setLoading(false);
                });
            }

            // Clear the sidebar unread-results badge once the student lands on
            // this page. Skipped for staff/HOD viewing another student's
            // records — only the student themselves should clear it.
            if (!isManagement) {
                try {
                    await markResultsAsViewed(effectiveStudentId);
                } catch (e) {
                    console.warn('markResultsAsViewed failed:', e);
                }
            }

        } catch (error) {
            console.error("Failed to load academic records", error);
            // Surface Django API errors to the user via ApiErrorBanner.
            if (error instanceof ApiError) setApiError(error);
            setLoading(false);
        }
    };

    loadFullAcademicHistory();
    return () => { if (unsubscribe) unsubscribe(); };
  }, [effectiveStudentId, flags.student_lecturer_assessment, gateCompletedAt]);

  const groupedSessions = useMemo(() => {
    // CourseOffering is augmented at hydration time with academicYear/semester fields
    // from the mounted course document. Access them via type assertion on the extended object.
    type HydratedOffering = CourseOffering & { academicYear: string; semester: string; registrationType: RegistrationType };

    const sessions: Record<string, SessionCourseRow[]> = {};
    const includedResultIds = new Set<string>();

    allRegistrations.forEach(reg => {
        const hydrated = reg as HydratedOffering;
        const year = hydrated.academicYear;
        const sem = hydrated.semester;
        const regType = hydrated.registrationType || RegistrationType.REGULAR;
        const key = `${year} Session (Semester ${sem}${isResitRegistration(regType) ? ' Resit' : ''})`;

        if (!sessions[key]) sessions[key] = [];

        const hydratedSemesterId = semesterIdFor(hydrated.academicYear, hydrated.semester, regType);
        const hasDatabaseMount = /^\d+$/.test(String(reg.mountId || ''));
        const mountResults = hasDatabaseMount
            ? allResults.filter(r => String(r.mountId) === String(reg.mountId))
            : [];
        const result = mountResults.find(r => isResitRegistration(r.registrationType) === isResitRegistration(regType))
            || mountResults[0]
            || allResults.find(r => {
                if (hasDatabaseMount && /^\d+$/.test(String(r.mountId || ''))) return false;
                return r.courseCode === reg.course.code &&
                    isResitRegistration(r.registrationType) === isResitRegistration(regType) &&
                    (hydratedSemesterId ? r.semesterId === hydratedSemesterId : !r.semesterId);
            });
        if (result?.id) includedResultIds.add(String(result.id));
        const isCurrent = year === activeConfig?.academicYear && sem === activeConfig?.semester;

        sessions[key].push({
            course: reg.course,
            result,
            registrationType: regType,
            // PUBLISHED = fully released; APPROVED = approved by HOD, grade visible but pending final publish
            isReleased: !!(result && result.status === ResultStatus.PUBLISHED),
            isApproved: !!(result && (
                result.status === ResultStatus.APPROVED ||
                result.status === ResultStatus.DEPT_APPROVED ||
                result.status === ResultStatus.PRINCIPAL_APPROVED
            )),
            // CA (quiz+midsem) visible to students once tutor submits (Status: SUBMITTED)
            isCAVisible: !!(result && (
                result.isCAPublished || 
                [ResultStatus.SUBMITTED, ResultStatus.DEPT_APPROVED, ResultStatus.PRINCIPAL_APPROVED].includes(result.status as ResultStatus)
            )),
            isCurrent
        });
    });

    allResults
        .filter(result => (
            result.status === ResultStatus.PUBLISHED &&
            isResitRegistration(result.registrationType) &&
            !includedResultIds.has(String(result.id || ''))
        ))
        .forEach(result => {
            const catalogMatch = courseCatalog.find(course => course.course?.code === result.courseCode);
            const course = catalogMatch?.course || {
                code: result.courseCode,
                title: result.courseTitle || result.courseCode,
                credits: Number((result as any).creditUnits || 3),
                department: result.courseDepartment || '',
            };
            const key = sessionKeyFromResult(result.semesterId);
            if (!sessions[key]) sessions[key] = [];
            sessions[key].push({
                course,
                result,
                registrationType: result.registrationType as RegistrationType,
                isReleased: true,
                isApproved: false,
                isCAVisible: true,
                isCurrent: false,
            });
            if (result.id) includedResultIds.add(String(result.id));
        });

    return sessions;
  }, [allRegistrations, allResults, activeConfig, courseCatalog]);

  const calculateGPA = (records: SessionCourseRow[]) => {
    const pointsMap: Record<string, number> = { 'A': 4.0, 'B+': 3.5, 'B': 3.0, 'C+': 2.5, 'C': 2.0, 'D+': 1.5, 'D': 1.0, 'E': 0.0, 'F': 0.0 };
    let totalPoints = 0, totalCredits = 0;
    records.forEach(r => {
        // Only count fully PUBLISHED results in GPA — not merely APPROVED
        if (r.isReleased && r.result && (r.result as any).isActiveForGpa !== false) {
            const gp = pointsMap[r.result.grade] || 0;
            const credits = r.course?.credits || 3;
            totalPoints += gp * credits;
            totalCredits += credits;
        }
    });
    return totalCredits > 0 ? (totalPoints / totalCredits).toFixed(2) : '0.00';
  };

  const hasPublishedGpaRecords = (records: SessionCourseRow[]) =>
      records.some(r => r.isReleased && r.result && (r.result as any).isActiveForGpa !== false);

  if (loading) return (
      <div className="p-20 text-center flex flex-col items-center gap-4 animate-pulse">
          <i className="fa-solid fa-circle-notch fa-spin text-4xl text-brand-600"></i>
          <p className="text-xs font-bold uppercase tracking-widest text-slate-400">Loading academic records...</p>
      </div>
  );

  if (isManagement && !targetStudent) {
      return (
          <Card>
              <EmptyState
                  icon="fa-solid fa-user-graduate"
                  title="Select a student to view records"
                  description="Open a student from Student Directory before using transcript lookup."
              />
          </Card>
      );
  }

  const sessionKeys = Object.keys(groupedSessions).sort(compareSessionNames);
  const orderedGpaHistory = [...gpaHistory].sort(compareGpaSnapshots);
  const cumulativeGPA = calculateGPA(Object.values(groupedSessions).flat());

  const filteredSessionKeys = selectedSessionFilter === 'ALL'
      ? sessionKeys
      : sessionKeys.filter(k => k === selectedSessionFilter);
  
  // Rule Check: If no results are released for the ACTIVE session but registrations exist.
  const activeSessionKey = `${activeConfig?.academicYear} Session (Semester ${activeConfig?.semester})`;
  const hasReleasedResultsInActiveSession = groupedSessions[activeSessionKey]?.some(r => r.isReleased) || false;
  const hasCAVisibleInActiveSession = groupedSessions[activeSessionKey]?.some(r => r.isCAVisible) || false;
  const activeRegistrations = allRegistrations.filter(r =>
      academicYearStart((r as any).academicYear) === academicYearStart(activeConfig?.academicYear) &&
      String(r.semester) === String(activeConfig?.semester)
  );

  return (
    <AssessmentGate
        studentId={effectiveStudentId || ''}
        registeredCourses={activeRegistrations}
        isHOD={isManagement}
        evaluationsComplete={allEvalsComplete}
        activeSemester={activeConfig?.semester}
        activeAcademicYear={activeConfig?.academicYear}
        onCompleted={() => setGateCompletedAt(Date.now())}
    >
        {/* Tutor Evaluation Prompt — shown to students when the HOD has opened the gate */}
        {!isManagement && assessmentGateOpen && !allEvalsComplete && (
            <div className="flex items-center gap-4 p-4 mb-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-2xl shadow-sm">
                <div className="flex-shrink-0 w-10 h-10 bg-amber-100 dark:bg-amber-800/40 rounded-xl flex items-center justify-center text-amber-600 dark:text-amber-400">
                    <i className="fa-solid fa-star text-lg"></i>
                </div>
                <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-amber-900 dark:text-amber-200">Tutor Evaluation Open</p>
                    <p className="text-xs text-amber-700 dark:text-amber-400">Rate your tutors for this semester before viewing your results.</p>
                </div>
                <Link
                    to="/evaluation"
                    className="flex-shrink-0 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl transition-colors"
                >
                    Rate Now
                </Link>
            </div>
        )}
        {historyResultId && (
            <AuditHistoryModal resultId={historyResultId} onClose={() => setHistoryResultId(null)} />
        )}
        {/* Django API error banner — only visible when VITE_USE_DJANGO_BACKEND=true and a request fails */}
        <ApiErrorBanner error={apiError} onDismiss={() => setApiError(null)} />
        <div className="space-y-5 pb-20">
            <PageHeader
                title="Academic Records"
                icon="fa-solid fa-scroll"
                subtitle={isManagement ? `Viewing: ${effectiveStudentName}` : 'Published results and academic history.'}
                actions={sessionKeys.length > 0 ? (
                    <div className="flex items-center gap-4 rounded-2xl border border-[#bec9c5]/70 bg-white/90 px-4 py-3 shadow-soft dark:border-slate-700 dark:bg-slate-800">
                        <div className="text-right border-r border-[#bec9c5]/60 dark:border-slate-700 pr-4">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Cumulative GPA</p>
                            <p className="text-2xl font-black text-brand-600">{cumulativeGPA}</p>
                        </div>
                        {isManagement && (
                        <Button
                            variant="ghost"
                            size="sm"
                            icon="fa-solid fa-file-csv"
                            title="Export transcript as CSV"
                            onClick={() => {
                                const lines: string[] = [
                                    `Student,${effectiveStudentName || ''}`,
                                    `Cumulative GPA,${cumulativeGPA}`,
                                    `Generated,${new Date().toLocaleDateString()}`,
                                    '',
                                    'Semester,Course Code,Course Title,Credits,Score,Grade,Status',
                                    ...sessionKeys.flatMap(session =>
                                        (groupedSessions[session] || []).map(r =>
                                            `"${session}","${r.course?.code || ''}","${r.course?.title || ''}",${r.course?.credits || ''},${r.result?.score ?? ''},${r.result?.grade || ''},${r.isReleased ? 'Published' : r.isApproved ? 'Approved' : 'Pending'}`
                                        )
                                    ),
                                    '',
                                    'GPA History',
                                    'Academic Year,Semester,Semester GPA,Cumulative GPA,Credits',
                                    ...orderedGpaHistory.map(s =>
                                        `${s.academicYear},${s.semester},${s.semesterGpa.toFixed(2)},${s.cgpa.toFixed(2)},${s.creditsAttempted}`
                                    ),
                                ];
                                const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = `transcript_${effectiveStudentId || 'student'}.csv`;
                                document.body.appendChild(a);
                                a.click();
                                document.body.removeChild(a);
                                URL.revokeObjectURL(url);
                            }}
                        />
                        )}
                        <Button
                            variant="ghost"
                            size="sm"
                            icon={pdfLoading ? "fa-solid fa-spinner fa-spin" : "fa-solid fa-file-pdf"}
                            title="Download PDF transcript"
                            disabled={pdfLoading}
                            onClick={async () => {
                                setPdfLoading(true);
                                try {
                                    const sessions: TranscriptSession[] = sessionKeys.map(name => {
                                        const records = groupedSessions[name] || [];
                                        return {
                                            sessionName: name,
                                            termGPA: hasPublishedGpaRecords(records) ? calculateGPA(records) : 'Pending final',
                                            rows: records.map(r => ({
                                                courseCode: r.course?.code || '',
                                                courseTitle: r.course?.title || '',
                                                credits: r.course?.credits || 0,
                                                score: r.result?.score,
                                                grade: r.result?.grade,
                                                status: r.isReleased ? 'Published' : r.isApproved ? 'Approved' : 'Pending',
                                                isResit: isResitRegistration(r.registrationType),
                                            } as TranscriptSessionRow)),
                                        };
                                    });
                                    const { default: TranscriptPDF } = await import('../components/pdf/TranscriptPDF');
                                    await downloadPDF(
                                        <TranscriptPDF
                                            studentName={effectiveStudentName || 'Student'}
                                            studentId={effectiveStudentId || ''}
                                            cumulativeGPA={cumulativeGPA}
                                            sessions={sessions}
                                            gpaHistory={orderedGpaHistory}
                                            isOfficial={isManagement}
                                        />,
                                        `transcript_${effectiveStudentId || 'student'}.pdf`,
                                    );
                                } finally {
                                    setPdfLoading(false);
                                }
                            }}
                        />
                        <Button
                            variant="ghost"
                            size="sm"
                            icon="fa-solid fa-print"
                            title="Print transcript"
                            onClick={() => window.print()}
                        />
                    </div>
                ) : undefined}
            />

            {/* GPA TREND HISTORY */}
            {orderedGpaHistory.length > 0 && (
                <Card variant="panel" className="p-5">
                    <div className="flex items-center gap-2 mb-4">
                        <i className="fa-solid fa-chart-line text-brand-600"></i>
                        <h3 className="text-sm font-bold text-slate-500 uppercase tracking-widest">GPA Trend</h3>
                    </div>
                    <ResponsiveContainer width="100%" height={200}>
                        <LineChart data={orderedGpaHistory.map(s => ({ name: `${s.academicYear} S${s.semester}`, gpa: parseFloat(s.semesterGpa.toFixed(2)), cgpa: parseFloat(s.cgpa.toFixed(2)) }))}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                            <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                            <YAxis domain={[0, 4]} tick={{ fontSize: 10 }} />
                            <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                            <ReferenceLine y={2.0} stroke="#f59e0b" strokeDasharray="4 4" label={{ value: 'Min 2.0', position: 'insideTopRight', fontSize: 10, fill: '#f59e0b' }} />
                            <Line type="monotone" dataKey="gpa" stroke="#6366f1" strokeWidth={2} dot={{ r: 4, fill: '#6366f1' }} name="Semester GPA" />
                            <Line type="monotone" dataKey="cgpa" stroke="#10b981" strokeWidth={2} dot={{ r: 4, fill: '#10b981' }} name="Cumulative GPA" />
                        </LineChart>
                    </ResponsiveContainer>
                    <div className="flex justify-center gap-6 mt-2">
                        <span className="flex items-center gap-1.5 text-xs text-slate-500"><span className="w-3 h-0.5 bg-indigo-500 inline-block rounded"></span> Semester</span>
                        <span className="flex items-center gap-1.5 text-xs text-slate-500"><span className="w-3 h-0.5 bg-emerald-500 inline-block rounded"></span> Cumulative</span>
                    </div>
                </Card>
            )}

            {/* SPLASH SCREEN FOR CURRENT SESSION IF NO RESULTS PUBLISHED */}
            {!hasReleasedResultsInActiveSession && !hasCAVisibleInActiveSession && !isManagement && allRegistrations.some(r => (r as HydratedCourseOffering).academicYear === activeConfig?.academicYear) && (
                <div className="rounded-[28px] border border-[#bec9c5]/70 bg-white p-8 text-center shadow-soft dark:border-slate-700 dark:bg-slate-800 md:p-12">
                    <div className="relative overflow-hidden">
                        <div className="absolute top-0 right-0 p-8 opacity-5">
                            <i className="fa-solid fa-hourglass-start text-[120px] rotate-12"></i>
                        </div>
                        <div className="relative z-10 flex flex-col items-center">
                            <div className="w-20 h-20 bg-brand-50 dark:bg-brand-900/30 rounded-2xl flex items-center justify-center mb-6 text-brand-600 dark:text-brand-400 rotate-3">
                                <i className="fa-solid fa-wand-magic-sparkles text-3xl"></i>
                            </div>
                            <h2 className="text-2xl md:text-3xl font-black text-slate-900 dark:text-white mb-4">Results Coming Soon</h2>
                            <p className="text-slate-500 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
                                Your results for <strong>{activeConfig?.academicYear} (Semester {activeConfig?.semester})</strong> have not been published yet. They will appear here automatically once the Academic Board completes the review and approval process. Check back soon!
                            </p>
                            <div className="mt-8 flex flex-wrap justify-center gap-3">
                                <span className="px-4 py-2 bg-brand-50 dark:bg-slate-800 border border-[#bec9c5]/70 dark:border-slate-700 rounded-full text-xs font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2">
                                    <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
                                    Administrative Review
                                </span>
                                <span className="px-4 py-2 bg-brand-50 dark:bg-slate-800 border border-[#bec9c5]/70 dark:border-slate-700 rounded-full text-xs font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2">
                                    <i className="fa-solid fa-calendar-check text-brand-500"></i>
                                    {activeConfig?.academicYear} Cycle
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {sessionKeys.length > 1 && (
                <div className="flex items-center gap-3">
                    <label className="text-xs font-bold text-slate-500 uppercase shrink-0">Filter Semester:</label>
                    <select
                        value={selectedSessionFilter}
                        onChange={e => setSelectedSessionFilter(e.target.value)}
                        className="px-3 py-1.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
                    >
                        <option value="ALL">All Semesters</option>
                        {sessionKeys.map(k => <option key={k} value={k}>{k}</option>)}
                    </select>
                </div>
            )}

            {sessionKeys.length === 0 ? (
                <EmptyState
                    icon="fa-solid fa-graduation-cap"
                    title="No Records Found"
                    description="The academic history is currently empty for this student account. Please ensure course registrations are completed."
                    className="bg-white dark:bg-slate-800 rounded-[28px] border-2 border-dashed border-[#bec9c5]/70 dark:border-slate-700 py-20"
                />
            ) : (
                filteredSessionKeys.map((sessionName) => {
                    const records = groupedSessions[sessionName];
                    const isCurrentSession = sessionName === activeSessionKey;
                    
                    // Hide the table entirely for the current session if results aren't released,
                    // BUT only for students (management should always see the data).
                    if (isCurrentSession && !hasReleasedResultsInActiveSession && !hasCAVisibleInActiveSession && !isManagement) {
                        return null; 
                    }

                    const termGPA = calculateGPA(records);
                    const termGpaLabel = hasPublishedGpaRecords(records) ? termGPA : 'Pending final';
                    const resitCourseCodes = new Set(
                        records
                            .filter(r => isResitRegistration(r.registrationType))
                            .map(r => r.course?.code)
                    );

                    return (
                        <Card key={sessionName} variant="panel" className="overflow-hidden animate-slide-up !p-0">
                            <div className="px-6 py-4 bg-[#f1f8f7] dark:bg-slate-900/50 border-b border-[#bec9c5]/60 dark:border-slate-700 flex flex-wrap justify-between items-center gap-4">
                                <div className="flex items-center gap-3">
                                    <div className="w-1.5 h-6 bg-brand-500 rounded-full"></div>
                                    <h3 className="font-black text-slate-800 dark:text-white uppercase tracking-wider text-sm">{sessionName}</h3>
                                </div>
                                <div className="flex gap-4">
                                    <div className="text-right">
                                        <span className="text-[10px] font-black text-slate-400 uppercase block">Term GPA</span>
                                        <span className="text-sm font-bold text-brand-600">{termGpaLabel}</span>
                                    </div>
                                </div>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-sm">
                                    <thead className="text-slate-400 font-bold uppercase text-[10px] tracking-widest bg-[#f1f8f7]/70 dark:bg-slate-900/10">
                                        <tr>
                                            <th className="px-6 py-4">Course Code</th>
                                            <th className="px-6 py-4">Title</th>
                                            <th className="px-6 py-4 text-center">Units</th>
                                            <th className="px-6 py-4 text-center">Quiz</th>
                                            <th className="px-6 py-4 text-center">Mid-Sem</th>
                                            <th className="px-6 py-4 text-center">Exam</th>
                                            <th className="px-6 py-4 text-center">Total</th>
                                            <th className="px-6 py-4 text-center">Grade</th>
                                            <th className="px-6 py-4 text-right">Status</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                        {records.map((rec, idx) => {
                                            const isResit = isResitRegistration(rec.registrationType);
                                            const isOriginalWithResit = !isResit && resitCourseCodes.has(rec.course?.code);
                                            // isCAVisible now consistently driven by our hydrated data layer
                                            const isCAVisible = rec.isCAVisible;
                                            return (
                                            <tr key={idx} className={`hover:bg-[#f1f8f7]/80 dark:hover:bg-slate-700/50 transition-colors group ${isResit ? 'bg-amber-50/40 dark:bg-amber-900/10' : ''}`}>
                                                <td className="px-6 py-4 font-mono font-bold text-slate-900 dark:text-white">
                                                    <div className="flex items-center gap-2">
                                                        <span>{rec.course?.code || 'N/A'}</span>
                                                        {isResit && (
                                                            <Badge variant="warning" size="sm">Resit</Badge>
                                                        )}
                                                        {isOriginalWithResit && (
                                                            <Badge variant="neutral" size="sm">Original</Badge>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4 text-slate-600 dark:text-slate-400 font-medium">{rec.course?.title || 'Unknown Course'}</td>
                                                <td className="px-6 py-4 text-center font-bold text-slate-500">{rec.course?.credits || '-'}</td>
                                                
                                                {/* Quiz Column */}
                                                <td className="px-6 py-4 text-center">
                                                    {rec.result && (isCAVisible || rec.isReleased || isManagement) ? (
                                                        <span className="font-mono text-slate-900 dark:text-white">{(rec.result as any).weightedQuizScore ?? '-'}</span>
                                                    ) : '-'}
                                                </td>

                                                {/* Midsem Column */}
                                                <td className="px-6 py-4 text-center">
                                                    {rec.result && (isCAVisible || rec.isReleased || isManagement) ? (
                                                        <span className="font-mono text-slate-900 dark:text-white">{(rec.result as any).weightedMidsemScore ?? '-'}</span>
                                                    ) : '-'}
                                                </td>

                                                {/* Exam Column */}
                                                <td className="px-6 py-4 text-center">
                                                    {rec.isReleased || isManagement ? (
                                                        <span className="font-mono text-slate-900 dark:text-white">{rec.result?.examScore ?? '-'}</span>
                                                    ) : rec.result ? (
                                                        <span className="text-[10px] text-slate-300 italic">Locked</span>
                                                    ) : '-'}
                                                </td>

                                                {/* Total Column */}
                                                <td className="px-6 py-4 text-center">
                                                    {rec.isReleased || isManagement ? (
                                                        <span className="font-mono font-bold text-brand-600">{rec.result?.score ?? '-'}</span>
                                                    ) : (
                                                        <span className="text-xs text-slate-400 italic">
                                                            {rec.isCAVisible ? 'Pending exam' : '--'}
                                                        </span>
                                                    )}
                                                </td>

                                                {/* Grade Column */}
                                                <td className="px-6 py-4 text-center">
                                                    {rec.isReleased || isManagement ? (
                                                        <span className={`inline-block w-8 py-1 rounded font-black text-center ${
                                                            rec.result?.grade === 'A' ? 'bg-emerald-100 text-emerald-700' :
                                                            ['B+', 'B', 'C+', 'C'].includes(rec.result?.grade || '') ? 'bg-blue-100 text-blue-700' :
                                                            rec.result?.grade === 'F' ? 'bg-red-100 text-red-700' :
                                                            'bg-slate-100 text-slate-600'
                                                        }`}>
                                                            {rec.result?.grade || '-'}
                                                        </span>
                                                    ) : (
                                                        <span className="text-xs text-slate-400 italic">
                                                            {rec.isCAVisible ? 'Pending exam' : '--'}
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-6 py-4 text-right">
                                                    <div className="flex flex-col items-end gap-1">
                                                        {rec.isCAVisible && !rec.isReleased && (
                                                            <Badge variant="success" size="sm" className="opacity-80">CA Released — Exam Pending</Badge>
                                                        )}
                                                        <Badge
                                                            variant={rec.isReleased ? 'success' : rec.isApproved ? 'info' : 'warning'}
                                                            size="sm"
                                                        >
                                                            {rec.isReleased ? 'Verified' : rec.isApproved ? 'Approved' : 'Pending'}
                                                        </Badge>
                                                        {isManagement && rec.result?.id && (
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                icon="fa-solid fa-clock-rotate-left"
                                                                onClick={() => setHistoryResultId(rec.result!.id)}
                                                                title="View audit history"
                                                                className="opacity-0 group-hover:opacity-100"
                                                            />
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </Card>
                    );
                })
            )}
        </div>
    </AssessmentGate>
  );
};

export default StudentResults;
