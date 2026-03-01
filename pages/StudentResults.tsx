
import React, { useEffect, useState, useMemo } from 'react';
import { COURSE_CATALOG_MOCK } from '../services/mockData';
import { ResultStatus, AcademicResult, UserRole, CourseOffering, RegistrationType, GpaSnapshot, AuditLog } from '../types';

type HydratedCourseOffering = CourseOffering & { academicYear?: string; registrationType?: RegistrationType };
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import ApiErrorBanner from '../components/ApiErrorBanner';
import { ApiError } from '../services/apiClient';
import { downloadPDF } from '../services/pdfService';
import TranscriptPDF, { TranscriptSession, TranscriptSessionRow } from '../components/pdf/TranscriptPDF';
import {
    subscribeToStudentResults,
    fetchStudentRegistrations,
    fetchCourses,
    fetchMountedCourses,
    fetchAcademicConfig,
    fetchGpaHistory,
    getAuditLogsForDocument,
} from '../services/firebaseService';
import AssessmentGate from '../components/AssessmentGate';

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
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[80vh] overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                    <div>
                        <h2 className="text-base font-bold text-slate-900 dark:text-white">Result History</h2>
                        <p className="text-xs text-slate-400 font-mono mt-0.5">{resultId}</p>
                    </div>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition">
                        <i className="fa-solid fa-xmark text-lg"></i>
                    </button>
                </div>
                <div className="overflow-y-auto max-h-[60vh] p-4 space-y-3">
                    {loading && <div className="text-center py-8 text-slate-400"><i className="fa-solid fa-spinner fa-spin"></i></div>}
                    {!loading && logs.length === 0 && (
                        <p className="text-center text-slate-400 py-8 text-sm">No audit entries found for this result.</p>
                    )}
                    {!loading && logs.map(log => (
                        <div key={log.id} className="border border-slate-100 dark:border-slate-700 rounded-lg p-3">
                            <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                                    {log.action.replace(/_/g, ' ')}
                                </span>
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
            </div>
        </div>
    );
};

const StudentResults: React.FC = () => {
  const { user } = useAuth();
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
  const effectiveStudentName = isManagement ? targetStudent?.name : user?.name;

  useEffect(() => {
    let unsubscribe: () => void;

    const loadFullAcademicHistory = async () => {
        if (!effectiveStudentId) {
            setLoading(false);
            return;
        }

        setLoading(true);
        try {
            const [catalogData, mountedData, registrations, config, history] = await Promise.all([
                fetchCourses(),
                fetchMountedCourses(),
                fetchStudentRegistrations(effectiveStudentId),
                fetchAcademicConfig(),
                fetchGpaHistory(effectiveStudentId)
            ]);
            setGpaHistory(history);

            const finalCatalog = catalogData.length > 0 ? catalogData : COURSE_CATALOG_MOCK;
            setCourseCatalog(finalCatalog);
            setActiveConfig(config);
            
            // HYDRATION: Map IDs to full CourseOffering objects for the AssessmentGate
            const hydratedRegs = registrations.map(reg => {
                const mount = mountedData.raw.find(m => m.mountId === reg.mountId);
                const catalogItem = finalCatalog.find(c => c.id === reg.courseId);
                
                if (!catalogItem) return null;

                return {
                    ...catalogItem,
                    academicYear: mount?.academicYear || 'Historical',
                    semester: mount?.semester || 'Unknown',
                    tutorId: mount?.tutorId || catalogItem.tutorId,
                    tutorName: mount?.tutorName || catalogItem.tutorName,
                    registrationType: (reg as Record<string, unknown>).registrationType as RegistrationType || RegistrationType.REGULAR,
                } as HydratedCourseOffering;
            }).filter((r): r is HydratedCourseOffering => r !== null);

            setAllRegistrations(hydratedRegs);

            unsubscribe = subscribeToStudentResults(effectiveStudentId, (fetchedResults) => {
                setAllResults(fetchedResults);
                setLoading(false);
            });

        } catch (error) {
            console.error("Failed to load academic records", error);
            // Surface Django API errors to the user via ApiErrorBanner.
            if (error instanceof ApiError) setApiError(error);
            setLoading(false);
        }
    };

    loadFullAcademicHistory();
    return () => { if (unsubscribe) unsubscribe(); };
  }, [effectiveStudentId]);

  const groupedSessions = useMemo(() => {
    // CourseOffering is augmented at hydration time with academicYear/semester fields
    // from the mounted course document. Access them via type assertion on the extended object.
    type HydratedOffering = CourseOffering & { academicYear: string; semester: string; registrationType: RegistrationType };

    const sessions: Record<string, SessionCourseRow[]> = {};

    allRegistrations.forEach(reg => {
        const hydrated = reg as HydratedOffering;
        const year = hydrated.academicYear;
        const sem = hydrated.semester;
        const key = `${year} Session (Semester ${sem})`;

        if (!sessions[key]) sessions[key] = [];

        const regType = hydrated.registrationType || RegistrationType.REGULAR;
        const result = allResults.find(r =>
            r.courseCode === reg.course.code &&
            (r.registrationType || RegistrationType.REGULAR) === regType
        );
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
                result.status === ResultStatus.EXAMS_APPROVED ||
                result.status === ResultStatus.BOARD_APPROVED
            )),
            // CA (quiz+midsem) visible to students once tutor submits (isCAPublished set on SUBMITTED)
            isCAVisible: !!(result && result.isCAPublished),
            isCurrent
        });
    });

    return sessions;
  }, [allRegistrations, allResults, activeConfig]);

  const calculateGPA = (records: SessionCourseRow[]) => {
    const pointsMap: Record<string, number> = { 'A': 4.0, 'B+': 3.5, 'B': 3.0, 'C+': 2.5, 'C': 2.0, 'D+': 1.5, 'D': 1.0, 'E': 0.0, 'F': 0.0 };
    let totalPoints = 0, totalCredits = 0;
    records.forEach(r => {
        // Only count fully PUBLISHED results in GPA — not merely APPROVED
        if (r.isReleased && r.result) {
            const gp = pointsMap[r.result.grade] || 0;
            const credits = r.course?.credits || 3;
            totalPoints += gp * credits;
            totalCredits += credits;
        }
    });
    return totalCredits > 0 ? (totalPoints / totalCredits).toFixed(2) : '0.00';
  };

  if (loading) return (
      <div className="p-20 text-center flex flex-col items-center gap-4 animate-pulse">
          <i className="fa-solid fa-circle-notch fa-spin text-4xl text-brand-600"></i>
          <p className="font-bold text-slate-400 uppercase tracking-widest text-xs">Compiling Transcript Data...</p>
      </div>
  );

  const sessionKeys = Object.keys(groupedSessions);
  const cumulativeGPA = calculateGPA(Object.values(groupedSessions).flat());

  const filteredSessionKeys = selectedSessionFilter === 'ALL'
      ? sessionKeys
      : sessionKeys.filter(k => k === selectedSessionFilter);
  
  // Rule Check: If no results are released for the ACTIVE session but registrations exist.
  const activeSessionKey = `${activeConfig?.academicYear} Session (Semester ${activeConfig?.semester})`;
  const hasReleasedResultsInActiveSession = groupedSessions[activeSessionKey]?.some(r => r.isReleased) || false;

  return (
    <AssessmentGate studentId={effectiveStudentId || ''} registeredCourses={allRegistrations} isHOD={isManagement}>
        {historyResultId && (
            <AuditHistoryModal resultId={historyResultId} onClose={() => setHistoryResultId(null)} />
        )}
        {/* Django API error banner — only visible when VITE_USE_DJANGO_BACKEND=true and a request fails */}
        <ApiErrorBanner error={apiError} onDismiss={() => setApiError(null)} />
        <div className="space-y-8 pb-20">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-3xl font-black text-slate-900 dark:text-white tracking-tight">Academic Records</h1>
                    <p className="text-slate-500 font-medium">{isManagement ? `Viewing: ${effectiveStudentName}` : 'Your complete academic history.'}</p>
                </div>
                {sessionKeys.length > 0 && (
                    <div className="bg-white dark:bg-slate-800 px-6 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center gap-4">
                        <div className="text-right border-r border-slate-100 dark:border-slate-700 pr-4">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Cumulative GPA</p>
                            <p className="text-2xl font-black text-brand-600">{cumulativeGPA}</p>
                        </div>
                        {isManagement && (
                        <button
                            onClick={() => {
                                const lines: string[] = [
                                    `Student,${effectiveStudentName || ''}`,
                                    `Cumulative GPA,${cumulativeGPA}`,
                                    `Generated,${new Date().toLocaleDateString()}`,
                                    '',
                                    'Semester,Course Code,Course Title,Credits,Score,Grade,Status',
                                    ...Object.entries(groupedSessions).flatMap(([session, records]) =>
                                        records.map(r =>
                                            `"${session}","${r.course?.code || ''}","${r.course?.title || ''}",${r.course?.credits || ''},${r.result?.score ?? ''},${r.result?.grade || ''},${r.isReleased ? 'Published' : r.isApproved ? 'Approved' : 'Pending'}`
                                        )
                                    ),
                                    '',
                                    'GPA History',
                                    'Academic Year,Semester,Semester GPA,Cumulative GPA,Credits',
                                    ...gpaHistory.map(s =>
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
                            title="Export transcript as CSV"
                            className="p-2 text-slate-400 hover:text-brand-600 transition"
                        >
                            <i className="fa-solid fa-file-csv text-xl"></i>
                        </button>
                        )}
                        <button
                            title="Download PDF transcript"
                            disabled={pdfLoading}
                            onClick={async () => {
                                setPdfLoading(true);
                                try {
                                    const sessions: TranscriptSession[] = Object.entries(groupedSessions).map(([name, records]) => ({
                                        sessionName: name,
                                        termGPA: calculateGPA(records),
                                        rows: records.map(r => ({
                                            courseCode: r.course?.code || '',
                                            courseTitle: r.course?.title || '',
                                            credits: r.course?.credits || 0,
                                            score: r.result?.score,
                                            grade: r.result?.grade,
                                            status: r.isReleased ? 'Published' : r.isApproved ? 'Approved' : 'Pending',
                                            isResit: r.registrationType === RegistrationType.TRAIL,
                                        } as TranscriptSessionRow)),
                                    }));
                                    await downloadPDF(
                                        <TranscriptPDF
                                            studentName={effectiveStudentName || 'Student'}
                                            studentId={effectiveStudentId || ''}
                                            cumulativeGPA={cumulativeGPA}
                                            sessions={sessions}
                                            gpaHistory={gpaHistory}
                                            isOfficial={isManagement}
                                        />,
                                        `transcript_${effectiveStudentId || 'student'}.pdf`,
                                    );
                                } finally {
                                    setPdfLoading(false);
                                }
                            }}
                            className="p-2 text-slate-400 hover:text-red-600 transition disabled:opacity-50"
                        >
                            {pdfLoading
                                ? <i className="fa-solid fa-spinner fa-spin text-xl"></i>
                                : <i className="fa-solid fa-file-pdf text-xl"></i>
                            }
                        </button>
                        <button onClick={() => window.print()} title="Print transcript" className="p-2 text-slate-400 hover:text-slate-600 transition">
                            <i className="fa-solid fa-print text-xl"></i>
                        </button>
                    </div>
                )}
            </div>

            {/* GPA TREND HISTORY */}
            {gpaHistory.length > 0 && (
                <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6">
                    <div className="flex items-center gap-2 mb-4">
                        <i className="fa-solid fa-chart-line text-brand-600"></i>
                        <h3 className="text-sm font-bold text-slate-500 uppercase tracking-widest">GPA Trend</h3>
                    </div>
                    <div className="space-y-3">
                        {gpaHistory.map(snap => {
                            const pct = Math.min((snap.semesterGpa / 4) * 100, 100);
                            const barColor = snap.semesterGpa >= 3.0 ? 'bg-emerald-500' : snap.semesterGpa >= 2.0 ? 'bg-blue-500' : snap.semesterGpa >= 1.5 ? 'bg-amber-500' : 'bg-red-500';
                            return (
                                <div key={snap.id} className="flex items-center gap-3">
                                    <span className="text-xs text-slate-500 w-28 shrink-0">{snap.academicYear} S{snap.semester}</span>
                                    <div className="flex-1 bg-slate-100 dark:bg-slate-700 rounded-full h-2.5">
                                        <div className={`${barColor} h-2.5 rounded-full transition-all`} style={{ width: `${pct}%` }} />
                                    </div>
                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300 w-10 text-right">{snap.semesterGpa.toFixed(2)}</span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* SPLASH SCREEN FOR CURRENT SESSION IF NO RESULTS PUBLISHED */}
            {!hasReleasedResultsInActiveSession && !isManagement && allRegistrations.some(r => (r as HydratedCourseOffering).academicYear === activeConfig?.academicYear) && (
                <div className="bg-gradient-to-br from-brand-600 to-indigo-700 p-1 rounded-3xl shadow-2xl shadow-brand-500/20">
                    <div className="bg-white dark:bg-slate-900 rounded-[calc(1.5rem-2px)] p-8 md:p-12 text-center overflow-hidden relative">
                        <div className="absolute top-0 right-0 p-8 opacity-5">
                            <i className="fa-solid fa-hourglass-start text-[120px] rotate-12"></i>
                        </div>
                        <div className="relative z-10 flex flex-col items-center">
                            <div className="w-20 h-20 bg-brand-50 dark:bg-brand-900/30 rounded-2xl flex items-center justify-center mb-6 text-brand-600 dark:text-brand-400 rotate-3">
                                <i className="fa-solid fa-wand-magic-sparkles text-3xl"></i>
                            </div>
                            <h2 className="text-2xl md:text-3xl font-black text-slate-900 dark:text-white mb-4">Results Pending Publication</h2>
                            <p className="text-slate-500 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
                                Results have not been published yet, come back later. Graded assessments for the <strong>{activeConfig?.academicYear} (Semester {activeConfig?.semester})</strong> cycle are currently being verified by the Academic Board.
                            </p>
                            <div className="mt-8 flex flex-wrap justify-center gap-3">
                                <span className="px-4 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-full text-xs font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2">
                                    <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
                                    Administrative Review
                                </span>
                                <span className="px-4 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-full text-xs font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2">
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
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
                    >
                        <option value="ALL">All Semesters</option>
                        {sessionKeys.map(k => <option key={k} value={k}>{k}</option>)}
                    </select>
                </div>
            )}

            {sessionKeys.length === 0 ? (
                <div className="p-20 text-center bg-white dark:bg-slate-800 rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-700">
                    <div className="w-20 h-20 bg-slate-50 dark:bg-slate-900 rounded-full flex items-center justify-center mx-auto mb-6 text-slate-300">
                        <i className="fa-solid fa-graduation-cap text-4xl"></i>
                    </div>
                    <h3 className="text-xl font-bold text-slate-400">No Records Found</h3>
                    <p className="text-slate-500 max-w-sm mx-auto mt-2">The academic history is currently empty for this student account. Please ensure course registrations are completed.</p>
                </div>
            ) : (
                filteredSessionKeys.map((sessionName) => {
                    const records = groupedSessions[sessionName];
                    const isCurrentSession = sessionName === activeSessionKey;
                    
                    // Hide the table entirely for the current session if results aren't released,
                    // BUT only for students (management should always see the data).
                    if (isCurrentSession && !hasReleasedResultsInActiveSession && !isManagement) {
                        return null; 
                    }

                    const termGPA = calculateGPA(records);
                    const resitCourseCodes = new Set(
                        records
                            .filter(r => r.registrationType === RegistrationType.TRAIL)
                            .map(r => r.course?.code)
                    );

                    return (
                        <div key={sessionName} className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden animate-slide-up">
                            <div className="px-6 py-4 bg-slate-50 dark:bg-slate-900/50 border-b border-slate-100 dark:border-slate-700 flex flex-wrap justify-between items-center gap-4">
                                <div className="flex items-center gap-3">
                                    <div className="w-1.5 h-6 bg-brand-500 rounded-full"></div>
                                    <h3 className="font-black text-slate-800 dark:text-white uppercase tracking-wider text-sm">{sessionName}</h3>
                                </div>
                                <div className="flex gap-4">
                                    <div className="text-right">
                                        <span className="text-[10px] font-black text-slate-400 uppercase block">Term GPA</span>
                                        <span className="text-sm font-bold text-brand-600">{termGPA}</span>
                                    </div>
                                </div>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-sm">
                                    <thead className="text-slate-400 font-bold uppercase text-[10px] tracking-widest bg-slate-50/30 dark:bg-slate-900/10">
                                        <tr>
                                            <th className="px-6 py-4">Course Code</th>
                                            <th className="px-6 py-4">Title</th>
                                            <th className="px-6 py-4 text-center">Units</th>
                                            <th className="px-6 py-4 text-center">Score</th>
                                            <th className="px-6 py-4 text-center">Grade</th>
                                            <th className="px-6 py-4 text-right">Status</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                        {records.map((rec, idx) => {
                                            const isResit = rec.registrationType === RegistrationType.TRAIL;
                                            const isOriginalWithResit = !isResit && resitCourseCodes.has(rec.course?.code);
                                            return (
                                            <tr key={idx} className={`hover:bg-slate-50/80 dark:hover:bg-slate-700/50 transition-colors group ${isResit ? 'bg-amber-50/40 dark:bg-amber-900/10' : ''}`}>
                                                <td className="px-6 py-4 font-mono font-bold text-slate-900 dark:text-white">
                                                    <div className="flex items-center gap-2">
                                                        <span>{rec.course?.code || 'N/A'}</span>
                                                        {isResit && (
                                                            <span className="px-1.5 py-0.5 bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 text-[8px] font-black uppercase tracking-wider rounded">
                                                                Resit
                                                            </span>
                                                        )}
                                                        {isOriginalWithResit && (
                                                            <span className="px-1.5 py-0.5 bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400 text-[8px] font-black uppercase tracking-wider rounded">
                                                                Original
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4 text-slate-600 dark:text-slate-400 font-medium">{rec.course?.title || 'Unknown Course'}</td>
                                                <td className="px-6 py-4 text-center font-bold text-slate-500">{rec.course?.credits || '-'}</td>
                                                <td className="px-6 py-4 text-center">
                                                    {rec.isReleased || rec.isApproved || isManagement ? (
                                                        <span className="font-mono text-slate-900 dark:text-white">{rec.result?.score ?? '-'}</span>
                                                    ) : rec.isCAVisible && rec.result ? (
                                                        <span className="font-mono text-amber-600 dark:text-amber-400" title="Continuous Assessment (Quiz + Midsem)">
                                                            CA: {((rec.result.quizScore || 0) + (rec.result.midsemScore || 0)).toFixed(1)}
                                                        </span>
                                                    ) : '-'}
                                                </td>
                                                <td className="px-6 py-4 text-center">
                                                    {rec.isReleased || rec.isApproved || isManagement ? (
                                                        <span className={`inline-block w-8 py-1 rounded font-black text-center ${
                                                            rec.result?.grade === 'A' ? 'bg-emerald-100 text-emerald-700' :
                                                            ['B+', 'B', 'C+', 'C'].includes(rec.result?.grade || '') ? 'bg-blue-100 text-blue-700' :
                                                            rec.result?.grade === 'F' ? 'bg-red-100 text-red-700' :
                                                            'bg-slate-100 text-slate-600'
                                                        }`}>
                                                            {rec.result?.grade || '-'}
                                                        </span>
                                                    ) : rec.isCAVisible ? (
                                                        <span className="text-amber-500 text-xs font-bold">CA Only</span>
                                                    ) : (
                                                        <span className="text-slate-300">--</span>
                                                    )}
                                                </td>
                                                <td className="px-6 py-4 text-right">
                                                    <div className="flex items-center justify-end gap-2">
                                                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-tighter shadow-sm border ${
                                                            rec.isReleased
                                                            ? 'bg-emerald-50 text-emerald-600 border-emerald-100 dark:bg-emerald-900/20'
                                                            : rec.isApproved
                                                            ? 'bg-blue-50 text-blue-600 border-blue-100 dark:bg-blue-900/20'
                                                            : 'bg-amber-50 text-amber-600 border-amber-100 dark:bg-amber-900/20'
                                                        }`}>
                                                            {rec.isReleased ? 'Verified' : rec.isApproved ? 'Approved' : 'Pending'}
                                                        </span>
                                                        {isManagement && rec.result?.id && (
                                                            <button
                                                                onClick={() => setHistoryResultId(rec.result!.id)}
                                                                title="View audit history"
                                                                className="text-slate-300 hover:text-brand-500 transition opacity-0 group-hover:opacity-100"
                                                            >
                                                                <i className="fa-solid fa-clock-rotate-left text-xs"></i>
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    );
                })
            )}
        </div>
    </AssessmentGate>
  );
};

export default StudentResults;
