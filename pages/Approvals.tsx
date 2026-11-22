
import React, { useState, useEffect } from 'react';
import { ResultStatus, RequestStatus, AcademicResult, UserRole, RegistrationType, ServiceRequest, AuditLog } from '../types';
import {
    fetchDeptPendingResults,
    fetchPrincipalPendingResults,
    deptApproveResults,
    deptReturnResults,
    principalApproveResults,
    updateRequestStatus,
    getAuditLogsForDocument,
    publishResults,
    subscribeToAllRequests,
} from '../services/dataService';
import type { DeptApproveEdit } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { PageHeader, Tabs, Badge, Button, Modal, EmptyState, StatusPipeline, Card } from '../components/ui';
import { filterResultsByCourse } from '../utils/workflowGuards';

// --- Audit History Modal for Approvals ---
const ResultHistoryModal: React.FC<{ resultId: string; onClose: () => void }> = ({ resultId, onClose }) => {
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
        <Modal isOpen={true} onClose={onClose} title="Result Audit Trail" size="xl">
            <p className="text-xs text-slate-400 font-mono -mt-2 mb-4">{resultId}</p>
            <div className="space-y-3">
                {loading && <div className="text-center py-8 text-slate-400"><i className="fa-solid fa-spinner fa-spin"></i></div>}
                {!loading && logs.length === 0 && (
                    <EmptyState icon="fa-solid fa-clipboard-list" title="No audit entries" description="No audit entries found for this result." />
                )}
                {!loading && logs.map(log => (
                    <div key={log.id} className="border border-slate-100 dark:border-slate-700 rounded-lg p-3">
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

type ResultTab = 'dept' | 'principal' | 'requests';

const WEIGHT_QUIZ = 15;
const WEIGHT_MIDSEM = 25;
const WEIGHT_EXAM = 60;

const isResitAttempt = (registrationType?: RegistrationType) =>
    registrationType === RegistrationType.TRAIL || registrationType === RegistrationType.RESIT;

const normalizeStatus = (value?: string | null) => String(value || '').replace(/\s+/g, '_').toUpperCase();

const calculateTotalAndGrade = (
    quiz: number, midsem: number, exam: number,
    quizMax = 100, midsemMax = 100, examMax = 100,
    trail = false
) => {
    let roundedTotal: number;
    if (trail) {
        roundedTotal = Math.min(Math.round(Math.min(exam, 100)), 50);
    } else {
        const qW = (quiz / (quizMax || 100)) * WEIGHT_QUIZ;
        const mW = (midsem / (midsemMax || 100)) * WEIGHT_MIDSEM;
        const eW = (exam / (examMax || 100)) * WEIGHT_EXAM;
        roundedTotal = Math.round(qW + mW + eW);
    }
    let grade = 'E';
    if (roundedTotal >= 80) grade = 'A';
    else if (roundedTotal >= 75) grade = 'B+';
    else if (roundedTotal >= 70) grade = 'B';
    else if (roundedTotal >= 65) grade = 'C+';
    else if (roundedTotal >= 60) grade = 'C';
    else if (roundedTotal >= 55) grade = 'D+';
    else if (roundedTotal >= 50) grade = 'D';
    return { total: roundedTotal, grade };
};

// Group flat result list by course code, alphabetically sorted.
// Pure helper — keeps the existing fetch/state untouched and lets the UI
// pivot from "one big table" to "one card per course" without any data
// shape change. Empty `courseCode` falls back to a stable bucket so a row
// with missing course never disappears silently.
const groupByCourse = (
    results: AcademicResult[],
): Array<{ courseCode: string; results: AcademicResult[] }> => {
    const map = new Map<string, AcademicResult[]>();
    for (const r of results) {
        const key = r.courseCode || 'Unknown';
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(r);
    }
    return Array.from(map, ([courseCode, list]) => ({ courseCode, results: list }))
        .sort((a, b) => a.courseCode.localeCompare(b.courseCode));
};

// Generic read-only result table for Exams / Board tabs
const ResultTable: React.FC<{
    results: AcademicResult[];
    actionLabel: string;
    actionColor: string;
    onApprove: (id: string) => void;
    onReturn: (id: string) => void;
    approvedStatus: ResultStatus;
    onHistory?: (id: string) => void;
}> = ({ results, actionLabel, actionColor, onApprove, onReturn, approvedStatus, onHistory }) => (
    <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
            <thead className="bg-[#f1f8f7] dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                <tr>
                    <th className="px-6 py-4">Student</th>
                    <th className="px-6 py-4">Course</th>
                    <th className="px-4 py-4 text-center">Score</th>
                    <th className="px-4 py-4 text-center">Grade</th>
                    <th className="px-4 py-4 text-center">Status</th>
                    <th className="px-6 py-4 text-right">Actions</th>
                </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {results.map(result => (
                    <tr key={result.id} className="hover:bg-[#f1f8f7]/70 dark:hover:bg-slate-800/50">
                        <td className="px-6 py-4">
                            <p className="font-medium text-slate-900 dark:text-white">{result.studentName}</p>
                            <p className="text-xs text-slate-500">{result.studentId}</p>
                        </td>
                        <td className="px-6 py-4 font-mono text-slate-600 dark:text-slate-400">{result.courseCode}</td>
                        <td className="px-4 py-4 text-center font-bold text-slate-900 dark:text-white">{result.score}</td>
                        <td className="px-4 py-4 text-center">
                            <span className={`font-bold ${
                                result.grade?.startsWith('A') ? 'text-emerald-600' :
                                result.grade?.startsWith('B') ? 'text-blue-600' :
                                result.grade === 'F' ? 'text-red-600' : 'text-slate-700 dark:text-slate-300'
                            }`}>{result.grade}</span>
                        </td>
                        <td className="px-4 py-4 text-center">
                            <Badge variant={result.status === approvedStatus ? 'success' : 'info'}>
                                {result.status.replace(/_/g, ' ')}
                            </Badge>
                        </td>
                        <td className="px-6 py-4 text-right">
                            <div className="flex justify-end items-center gap-2">
                                {onHistory && (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => onHistory(result.id)}
                                        title="View audit history"
                                        icon="fa-solid fa-clock-rotate-left"
                                    />
                                )}
                                {result.status !== approvedStatus ? (
                                    <>
                                        <Button
                                            variant="primary"
                                            size="sm"
                                            onClick={() => onApprove(result.id)}
                                            icon="fa-solid fa-check"
                                            className={actionColor}
                                        >
                                            {actionLabel}
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => onReturn(result.id)}
                                            icon="fa-solid fa-rotate-left"
                                            className="border-amber-200 text-amber-700 hover:bg-amber-100 bg-amber-50"
                                        >
                                            Return
                                        </Button>
                                    </>
                                ) : (
                                    <span className="text-xs text-emerald-600 font-medium flex items-center gap-1">
                                        <i className="fa-solid fa-circle-check"></i> Done
                                    </span>
                                )}
                            </div>
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    </div>
);

const Approvals: React.FC = () => {
    const { user } = useAuth();
    const { showToast } = useToast();

    const isAdmin = user?.role === UserRole.ADMIN;
    const isHOD = user?.role === UserRole.HOD;
    const isPrincipal = user?.role === UserRole.PRINCIPAL;
    const canPublish = isAdmin;

    // Determine visible tabs based on role
    const visibleTabs: ResultTab[] = isAdmin
        ? ['dept', 'principal', 'requests']
        : isHOD
        ? ['dept', 'requests']
        : isPrincipal
        ? ['principal']
        : ['requests'];

    const [activeTab, setActiveTab] = useState<ResultTab>(visibleTabs[0]);
    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [isPublishing, setIsPublishing] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedDepartment, setSelectedDepartment] = useState('');
    const [selectedCourse, setSelectedCourse] = useState('');

    // Result lists per tier
    const [deptResults, setDeptResults] = useState<AcademicResult[]>([]);
    const [principalResults, setPrincipalResults] = useState<AcademicResult[]>([]);
    const [pendingRequests, setPendingRequests] = useState<ServiceRequest[]>([]);

    // Inline score editing (for dept tab — HOD can adjust scores)
    const [scoreErrors, setScoreErrors] = useState<Record<string, string>>({});

    // Return modal — supports single-row return AND per-course bulk return.
    // Single-row callers pass [id]; the array shape lets the same modal serve both.
    const [showReturnModal, setShowReturnModal] = useState(false);
    const [returnTargetIds, setReturnTargetIds] = useState<string[]>([]);
    const [returnReason, setReturnReason] = useState('');
    const [isReturning, setIsReturning] = useState(false);

    // Publish confirmation modal (principal tab) — accepts a single row
    // or an array of rows for the currently selected course.
    const [showPublishModal, setShowPublishModal] = useState(false);
    const [publishTarget, setPublishTarget] = useState<AcademicResult | AcademicResult[] | null>(null);

    // Audit history modal
    const [historyResultId, setHistoryResultId] = useState<string | null>(null);

    // --- Load data when tab changes ---
    useEffect(() => {
        if (activeTab === 'dept' && (isAdmin || isHOD)) loadDept();
        if (activeTab === 'principal' && (isAdmin || isPrincipal)) loadPrincipal();
    }, [activeTab, isAdmin, isHOD, isPrincipal]);

    useEffect(() => {
        if (activeTab !== 'requests') return;
        const unsub = subscribeToAllRequests(reqs => {
            setPendingRequests(reqs.filter(r => r.status === RequestStatus.PENDING));
        });
        return () => unsub();
    }, [activeTab]);

    useEffect(() => {
        setSelectedCourse('');
        if (!isAdmin) setSelectedDepartment('');
    }, [activeTab, selectedDepartment, isAdmin]);

    const loadDept = async () => {
        setLoading(true); setLoadError(null);
        try { setDeptResults(await fetchDeptPendingResults()); }
        catch (e) { console.error('Failed to load dept results:', e); setLoadError('Failed to load pending results. Please refresh the page.'); }
        finally { setLoading(false); }
    };

    const loadPrincipal = async () => {
        setLoading(true); setLoadError(null);
        try {
            const results = await fetchPrincipalPendingResults();
            setPrincipalResults(isPrincipal && !isAdmin
                ? results.filter(r => normalizeStatus(r.status) === ResultStatus.DEPT_APPROVED)
                : results,
            );
        }
        catch (e) { console.error('Failed to load principal results:', e); setLoadError('Failed to load principal results. Please refresh the page.'); }
        finally { setLoading(false); }
    };

    // --- Dept tab inline score editing ---
    const handleComponentChange = (id: string, field: 'quizScore' | 'midsemScore' | 'examScore', valueStr: string) => {
        const value = valueStr === '' ? 0 : parseFloat(valueStr);
        const errorKey = `${id}_${field}`;
        const result = deptResults.find(r => r.id === id);
        if (!result) return;
        const isTrail = isResitAttempt(result.registrationType);
        if (isTrail && field !== 'examScore') return;
        const maxForField = isTrail ? 100 : { quizScore: result.quizMax ?? 100, midsemScore: result.midsemMax ?? 100, examScore: result.examMax ?? 100 }[field];
        if (!isNaN(value) && value > maxForField) {
            setScoreErrors(prev => ({ ...prev, [errorKey]: `Max: ${maxForField}` }));
            return;
        }
        setScoreErrors(prev => { const next = { ...prev }; delete next[errorKey]; return next; });
        setDeptResults(prev => prev.map(r => {
            if (r.id !== id) return r;
            const q = field === 'quizScore' ? value : (r.quizScore || 0);
            const m = field === 'midsemScore' ? value : (r.midsemScore || 0);
            const e = field === 'examScore' ? value : (r.examScore || 0);
            const isTrail = isResitAttempt(r.registrationType);
            const { total, grade } = calculateTotalAndGrade(q, m, e, r.quizMax ?? 100, r.midsemMax ?? 100, r.examMax ?? 100, isTrail);
            return { ...r, [field]: value, score: total, grade };
        }));
    };

    // Build an edits[] entry containing only defined numeric fields. Returns
    // null when the row has nothing worth sending so the caller can skip it
    // and let the backend flip status without touching scores.
    const buildEditEntry = (r: AcademicResult): DeptApproveEdit | null => {
        const entry: DeptApproveEdit = { id: r.id };
        let hasField = false;
        if (isResitAttempt(r.registrationType)) {
            if (typeof r.examScore === 'number') { entry.exam_score = r.examScore; hasField = true; }
            return hasField ? entry : null;
        }
        if (typeof r.quizScore === 'number')   { entry.quiz_score   = r.quizScore;   hasField = true; }
        if (typeof r.midsemScore === 'number') { entry.midsem_score = r.midsemScore; hasField = true; }
        if (typeof r.examScore === 'number')   { entry.exam_score   = r.examScore;   hasField = true; }
        return hasField ? entry : null;
    };

    // Reject approval when a required component is missing. Approving an
    // incomplete result would lock a partial grade — it must be returned or
    // filled first.
    const isIncomplete = (r: AcademicResult) => {
        if (isResitAttempt(r.registrationType)) return typeof r.examScore !== 'number';
        return typeof r.quizScore !== 'number' ||
            typeof r.midsemScore !== 'number' ||
            typeof r.examScore !== 'number';
    };

    // --- Dept: approve (single atomic call — edits + status flip in one tx) ---
    const handleDeptApprove = async (id: string) => {
        if (!user) return;
        const result = deptResults.find(r => r.id === id);
        if (!result) return;
        if (isIncomplete(result)) {
            showToast('Cannot approve: missing quiz, midsem, or exam score. Return to tutor or fill the missing component first.', 'error');
            return;
        }
        showToast("Approving result...", 'loading');
        try {
            const edit = buildEditEntry(result);
            await deptApproveResults([id], edit ? [edit] : undefined);
            setDeptResults(prev => prev.filter(r => r.id !== id));
            showToast("Result approved successfully.", 'success');
        } catch (e) {
            console.error('Dept approve failed:', e);
            showToast('Failed to approve. Please try again.', 'error');
        }
    };

    // --- Principal: approve single ---
    const handlePrincipalApprove = async (id: string) => {
        if (!user) return;
        try {
            await principalApproveResults([id]);
            setPrincipalResults(prev => canPublish
                ? prev.map(r => r.id === id ? { ...r, status: ResultStatus.PRINCIPAL_APPROVED } : r)
                : prev.filter(r => r.id !== id),
            );
        } catch (e) {
            console.error('Principal approve failed:', e);
            showToast('Failed to approve. Please try again.', 'error');
        }
    };

    // --- Return modals (single + per-course bulk) ---
    const initiateReturn = (idOrIds: string | string[]) => {
        setReturnTargetIds(Array.isArray(idOrIds) ? idOrIds : [idOrIds]);
        setReturnReason('');
        setShowReturnModal(true);
    };

    const confirmReturn = async () => {
        if (returnTargetIds.length === 0 || !user || isReturning) return;
        const reason = returnReason.trim();
        const ids = [...returnTargetIds];
        setIsReturning(true);
        try {
            let returned: number | undefined;
            try {
                const outcome = await deptReturnResults(ids, reason);
                if (!Number.isInteger(outcome?.returned) || outcome.returned < 0) {
                    throw new Error('Invalid return response');
                }
                returned = outcome.returned;
            } catch (error) {
                console.error('Return failed:', error);
                const status = (error as { status?: number } | null)?.status;
                if (typeof status === 'number' && status >= 400 && status < 500 && status !== 408) {
                    showToast('Failed to return result(s). Please try again.', 'error');
                    return;
                }
            }

            setLoading(true);
            let refreshed = false;
            try {
                const current = await fetchDeptPendingResults();
                setDeptResults(current);
                refreshed = true;
            } catch (error) {
                console.error('Failed to refresh returned results:', error);
            }
            const message = returned === undefined
                ? refreshed ? 'Return not confirmed. List refreshed.' : 'Return not confirmed. Refresh the list.'
                : !refreshed ? `${returned} returned. Refresh to update the list.`
                : returned < ids.length ? `${returned} returned; ${ids.length - returned} were not returned.`
                : `${returned} result(s) returned to tutor.`;
            setLoadError(refreshed ? null : message);
            setShowReturnModal(false);
            showToast(message, returned === undefined || !refreshed || returned < ids.length ? 'warning' : 'success');
        } finally {
            setLoading(false);
            setIsReturning(false);
        }
    };

    // --- Per-course bulk handlers (course-grouped sections) ---
    const handleDeptApproveCourse = async (ids: string[], courseCode?: string) => {
        if (!user || ids.length === 0) return;
        const scoped = courseCode ? filterResultsByCourse(deptResults, ids, courseCode) : deptResults.filter(r => ids.includes(r.id));
        const targets = scoped.filter(r => r.status === ResultStatus.SUBMITTED);
        if (targets.length === 0) return;
        if (!window.confirm(`Approve ${targets.length} submitted result(s) for ${courseCode || targets[0]?.courseCode || 'this course'} only?`)) return;
        const incomplete = targets.filter(isIncomplete);
        if (incomplete.length > 0) {
            showToast(`Cannot approve: ${incomplete.length} row(s) missing component scores. Approve those individually after completing them.`, 'error');
            return;
        }
        showToast('Approving course results...', 'loading');
        try {
            const edits = targets.map(buildEditEntry).filter((e): e is NonNullable<typeof e> => e !== null);
            await deptApproveResults(targets.map(r => r.id), edits.length ? edits : undefined);
            const approvedIds = new Set(targets.map(r => r.id));
            setDeptResults(prev => prev.filter(r => !approvedIds.has(r.id)));
            showToast(`${targets.length} result(s) approved.`, 'success');
        } catch (e) {
            console.error('Course bulk approve failed:', e);
            showToast('Failed to approve. Please try again.', 'error');
        }
    };

    const handlePrincipalApproveCourse = async (ids: string[], courseCode?: string) => {
        if (!user || ids.length === 0) return;
        const scoped = courseCode ? filterResultsByCourse(principalResults, ids, courseCode) : principalResults.filter(r => ids.includes(r.id));
        const targets = scoped.filter(r => r.status === ResultStatus.DEPT_APPROVED);
        if (targets.length === 0) return;
        if (!window.confirm(`Principal approve ${targets.length} result(s) for ${courseCode || targets[0]?.courseCode || 'this course'} only?`)) return;
        showToast('Approving course results...', 'loading');
        try {
            await principalApproveResults(targets.map(r => r.id));
            const flipped = new Set(targets.map(r => r.id));
            setPrincipalResults(prev => canPublish
                ? prev.map(r => flipped.has(r.id) ? { ...r, status: ResultStatus.PRINCIPAL_APPROVED } : r)
                : prev.filter(r => !flipped.has(r.id)),
            );
            showToast(`${targets.length} result(s) principal-approved.`, 'success');
        } catch (e) {
            console.error('Course principal approve failed:', e);
            showToast('Failed to approve. Please try again.', 'error');
        }
    };

    const handlePublishCourse = (ids: string[]) => {
        const targets = principalResults.filter(r => ids.includes(r.id) && r.status === ResultStatus.PRINCIPAL_APPROVED);
        if (targets.length === 0) return;
        initiatePublish(targets);
    };

    // --- Publish (board tab) ---
    const initiatePublish = (target: AcademicResult | AcademicResult[]) => {
        setPublishTarget(target);
        setShowPublishModal(true);
    };

    const confirmPublish = async () => {
        if (!publishTarget || !user) return;
        setShowPublishModal(false);
        setIsPublishing(true);
        try {
            if (Array.isArray(publishTarget)) {
                const ids = new Set(publishTarget.map(r => r.id));
                setPrincipalResults(prev => prev.filter(r => !ids.has(r.id)));
                await publishResults(publishTarget.map(r => String(r.id)));
            } else {
                setPrincipalResults(prev => prev.filter(r => r.id !== publishTarget.id));
                await publishResults([String(publishTarget.id)]);
            }
        } catch (e) {
            console.error('Publish failed:', e);
            showToast('Publish failed. No changes were made. Please try again.', 'error');
            await loadPrincipal();
        } finally {
            setIsPublishing(false);
            setPublishTarget(null);
        }
    };

    // --- Requests ---
    const handleApproveRequest = async (id: string) => {
        try { await updateRequestStatus(id, RequestStatus.PROCESSING); }
        catch (e) { console.error('Failed to approve request:', e); showToast('Failed to approve request. Please try again.', 'error'); }
    };

    const handleRejectRequest = async (id: string) => {
        try { await updateRequestStatus(id, RequestStatus.REJECTED, undefined, 'Rejected from approvals review.'); }
        catch (e) { console.error('Failed to reject request:', e); showToast('Failed to reject request. Please try again.', 'error'); }
    };

    const TAB_LABELS: Record<ResultTab, string> = {
        dept: 'Department',
        principal: 'Principal',
        requests: 'Requests',
    };

    const tabCount = (tab: ResultTab) => {
        if (tab === 'dept') return deptResults.length;
        if (tab === 'principal') return principalResults.length;
        if (tab === 'requests') return pendingRequests.length;
        return 0;
    };

    const filter = (arr: AcademicResult[]) =>
        arr.filter(r =>
            r.studentName.toLowerCase().includes(searchTerm.toLowerCase()) ||
            r.studentId.toLowerCase().includes(searchTerm.toLowerCase()) ||
            r.courseCode.toLowerCase().includes(searchTerm.toLowerCase())
        );

    const departmentLabel = (r: AcademicResult) => r.courseDepartment || 'Unassigned';
    const departmentFilter = (arr: AcademicResult[]) =>
        isAdmin && selectedDepartment
            ? arr.filter(r => departmentLabel(r) === selectedDepartment)
            : arr;
    const selectedCourseFilter = (arr: AcademicResult[]) =>
        selectedCourse ? arr.filter(r => r.courseCode === selectedCourse) : [];

    const filteredDeptBase = departmentFilter(filter(deptResults));
    const filteredPrincipalBase = departmentFilter(filter(principalResults));
    const filteredDept = selectedCourseFilter(filteredDeptBase);
    const filteredPrincipal = selectedCourseFilter(filteredPrincipalBase);
    const filteredRequests = pendingRequests.filter(r =>
        r.studentId.toLowerCase().includes(searchTerm.toLowerCase()) ||
        r.type.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const activeResultsForPicker = activeTab === 'dept' ? filteredDeptBase : activeTab === 'principal' ? filteredPrincipalBase : [];
    const departmentsForPicker = Array.from(new Set(
        (activeTab === 'dept' ? deptResults : principalResults).map(departmentLabel).filter(Boolean)
    )).sort();
    const courseOptions = groupByCourse(activeResultsForPicker);
    const principalQueueHasRows = principalResults.length > 0;
    const hasDeptApprovedRows = principalResults.some(r => r.status === ResultStatus.DEPT_APPROVED);
    const hasPrincipalApprovedRows = principalResults.some(r => r.status === ResultStatus.PRINCIPAL_APPROVED);
    const approvalPipelineStep =
        activeTab === 'dept'
            ? 'submitted'
            : activeTab === 'principal'
            ? (!loading && !principalQueueHasRows ? 'published' : hasPrincipalApprovedRows && !hasDeptApprovedRows ? 'principal_approved' : 'dept_approved')
            : 'published';
    const handlePipelineStepClick = (stepKey: string) => {
        if (stepKey === 'submitted' && visibleTabs.includes('dept')) {
            setActiveTab('dept');
            return;
        }
        if (
            (stepKey === 'dept_approved' || stepKey === 'principal_approved' || stepKey === 'published') &&
            visibleTabs.includes('principal')
        ) {
            setActiveTab('principal');
        }
    };
    const isPipelineStepClickable = (stepKey: string) => {
        if (stepKey === 'submitted') return visibleTabs.includes('dept');
        if (stepKey === 'dept_approved' || stepKey === 'principal_approved' || stepKey === 'published') return visibleTabs.includes('principal');
        return false;
    };

    return (
        <div className="relative space-y-5 pb-20">
            {historyResultId && (
                <ResultHistoryModal resultId={historyResultId} onClose={() => setHistoryResultId(null)} />
            )}
            {loadError && (
                <div className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 text-sm">
                    <i className="fa-solid fa-triangle-exclamation mr-2"></i>{loadError}
                </div>
            )}
            <PageHeader
                title="Approvals"
                subtitle="Review results, service requests, and publication readiness."
                icon="fa-solid fa-clipboard-check"
            />

            {/* Approval Pipeline Visualization */}
            <Card padding="sm" variant="panel">
                <StatusPipeline
                    steps={[
                        { key: 'draft', label: 'Draft', icon: 'fa-solid fa-pencil' },
                        { key: 'submitted', label: 'Submitted', icon: 'fa-solid fa-paper-plane' },
                        { key: 'dept_approved', label: 'HOD Approved', icon: 'fa-solid fa-user-check' },
                        { key: 'principal_approved', label: 'Principal Approved', icon: 'fa-solid fa-shield-check' },
                        { key: 'published', label: 'Published', icon: 'fa-solid fa-globe' },
                    ]}
                    currentStep={approvalPipelineStep}
                    onStepClick={handlePipelineStepClick}
                    isStepClickable={isPipelineStepClickable}
                    size="sm"
                />
            </Card>

            {/* Tabs + Search */}
            <div className="flex flex-col items-start justify-between gap-4 rounded-[24px] border border-[#bec9c5]/70 bg-white/90 p-2 shadow-soft dark:border-slate-700 dark:bg-slate-800 md:flex-row md:items-center">
                <Tabs
                    tabs={visibleTabs.map(tab => ({
                        key: tab,
                        label: TAB_LABELS[tab],
                        count: tabCount(tab) > 0 ? tabCount(tab) : undefined,
                    }))}
                    activeKey={activeTab}
                    onChange={(key) => setActiveTab(key as ResultTab)}
                    variant="pills"
                />
                <div className="relative w-full md:w-64">
                    <i className="fa-solid fa-magnifying-glass absolute left-3 top-3 text-slate-400 text-sm"></i>
                    <input
                        type="text"
                        placeholder="Search items..."
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-600 bg-[#f1f8f7] dark:bg-slate-900/50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-600/20 dark:text-white"
                    />
                </div>
            </div>

            {(activeTab === 'dept' || activeTab === 'principal') && (
                <Card padding="sm" variant="panel" className="space-y-4">
                    <div className="flex flex-col gap-3 md:flex-row md:items-end">
                        {isAdmin && (
                            <label className="w-full text-xs font-bold uppercase text-slate-500 md:w-64">
                                Department
                                <select
                                    value={selectedDepartment}
                                    onChange={e => setSelectedDepartment(e.target.value)}
                                    className="mt-1 w-full rounded-xl border border-[#bec9c5] bg-white px-3 py-2 text-sm normal-case dark:border-slate-700 dark:bg-slate-900"
                                >
                                    <option value="">All departments</option>
                                    {departmentsForPicker.map(department => (
                                        <option key={department} value={department}>{department}</option>
                                    ))}
                                </select>
                            </label>
                        )}
                        <div className="flex-1">
                            <p className="text-xs font-bold uppercase tracking-widest text-slate-500">Select One Course</p>
                            <p className="text-xs text-slate-400">Approval actions below load only the selected course.</p>
                        </div>
                    </div>
                    {courseOptions.length === 0 ? (
                        <EmptyState icon="fa-solid fa-clipboard-check" title="No courses pending" description="No course has pending rows for the current tab and filters." />
                    ) : (
                        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                            {courseOptions.map(option => (
                                <button
                                    key={option.courseCode}
                                    type="button"
                                    onClick={() => setSelectedCourse(option.courseCode)}
                                    className={`rounded-xl border px-4 py-3 text-left transition ${
                                        selectedCourse === option.courseCode
                                            ? 'border-brand-600 bg-brand-50 text-brand-900 dark:bg-brand-900/20 dark:text-brand-100'
                                            : 'border-[#bec9c5] bg-white hover:border-brand-300 dark:border-slate-700 dark:bg-slate-900'
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-mono text-sm font-black">{option.courseCode}</span>
                                        <Badge variant={selectedCourse === option.courseCode ? 'success' : 'neutral'} size="sm">
                                            {option.results.length}
                                        </Badge>
                                    </div>
                                    <p className="mt-1 text-xs text-slate-500">{departmentLabel(option.results[0])}</p>
                                </button>
                            ))}
                        </div>
                    )}
                </Card>
            )}

            {/* Content area */}
            <div className="overflow-hidden rounded-[24px] border border-[#bec9c5]/70 bg-white shadow-soft dark:border-slate-700 dark:bg-slate-800">
                {loading ? (
                    <div className="p-12 text-center text-slate-500">
                        <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-3 text-brand-600"></i>
                        <p>Loading...</p>
                    </div>
                ) : activeTab === 'dept' ? (
                    !selectedCourse ? (
                        <EmptyState icon="fa-solid fa-hand-pointer" title="Select a course" description="Choose one course above to review, return, or approve submitted results." />
                    ) : filteredDept.length === 0 ? (
                        <EmptyState icon="fa-solid fa-clipboard-check" title="All clear" description="No results pending department approval for the selected course." />
                    ) : (
                        <div>
                            {groupByCourse(filteredDept).map(group => {
                                const submittedIds = group.results
                                    .filter(r => r.status === ResultStatus.SUBMITTED)
                                    .map(r => r.id);
                                const allIds = group.results.map(r => r.id);
                                return (
                                    <div key={group.courseCode} className="border-b border-[#bec9c5]/60 dark:border-slate-700 last:border-b-0">
                                        {/* Course header — sticks above this group's table */}
                                        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 px-6 py-3 bg-[#f1f8f7] dark:bg-slate-900/30 border-b border-[#bec9c5]/60 dark:border-slate-700">
                                            <div className="flex items-center gap-3">
                                                <span className="font-mono font-bold text-slate-900 dark:text-white">{group.courseCode}</span>
                                                <span className="text-xs text-slate-500">
                                                    {group.results.length} student{group.results.length !== 1 ? 's' : ''}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <Button
                                                    variant="primary" size="sm"
                                                    icon="fa-solid fa-check-double"
                                                    className="bg-emerald-600 hover:bg-emerald-700"
                                                    onClick={() => handleDeptApproveCourse(submittedIds, group.courseCode)}
                                                    disabled={submittedIds.length === 0}
                                                >
                                                    Approve all {group.courseCode} results
                                                </Button>
                                                <Button
                                                    variant="outline" size="sm"
                                                    icon="fa-solid fa-rotate-left"
                                                    className="border-amber-200 text-amber-700 hover:bg-amber-100 bg-amber-50"
                                                    onClick={() => initiateReturn(allIds)}
                                                >
                                                    Return all {group.courseCode} results
                                                </Button>
                                            </div>
                                        </div>
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-left text-sm">
                                                <thead className="bg-[#f1f8f7] dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                                                    <tr>
                                                        <th className="px-6 py-4">Student</th>
                                                        <th className="px-4 py-4 w-20 text-center">Quiz (15%)</th>
                                                        <th className="px-4 py-4 w-20 text-center">Mid (25%)</th>
                                                        <th className="px-4 py-4 w-20 text-center">Exam (60%)</th>
                                                        <th className="px-4 py-4 w-16 text-center">Total</th>
                                                        <th className="px-4 py-4 w-16 text-center">Grade</th>
                                                        <th className="px-6 py-4 text-right">Actions</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                                    {group.results.map(result => {
                                                        const isTrail = isResitAttempt(result.registrationType);
                                                        return (
                                                            <tr key={result.id} className={`hover:bg-[#f1f8f7]/70 dark:hover:bg-slate-800/50 ${isTrail ? 'bg-amber-50/30' : ''}`}>
                                                                <td className="px-6 py-4">
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="font-medium text-slate-900 dark:text-white">{result.studentName}</span>
                                                                        {isTrail && <Badge variant="warning" size="sm">RESIT</Badge>}
                                                                    </div>
                                                                    <div className="text-xs text-slate-500">{result.studentId}</div>
                                                                </td>
                                                                {isTrail ? (
                                                                    <td className="px-4 py-4 text-center bg-amber-50/50 dark:bg-amber-900/10" colSpan={3}>
                                                                        <div className="flex flex-col items-center gap-1">
                                                                            <span className="text-[10px] font-bold uppercase tracking-wide text-amber-700">Resit Score (100%)</span>
                                                                            <input type="number" min="0" max={100}
                                                                                value={result.examScore ?? ''}
                                                                                onChange={e => handleComponentChange(result.id, 'examScore', e.target.value)}
                                                                                className={`w-20 px-1 py-1 text-center border rounded-xl bg-white dark:bg-slate-900 focus:ring-2 focus:ring-brand-600/20 outline-none text-slate-900 dark:text-white no-spinner text-xs font-bold ${scoreErrors[`${result.id}_examScore`] ? 'border-red-500' : 'border-amber-300 dark:border-amber-700'}`}
                                                                                placeholder="0" title={scoreErrors[`${result.id}_examScore`] || 'Max: 100'}
                                                                            />
                                                                            {scoreErrors[`${result.id}_examScore`] && <p className="text-red-500 text-[10px]">{scoreErrors[`${result.id}_examScore`]}</p>}
                                                                        </div>
                                                                    </td>
                                                                ) : (
                                                                    <>
                                                                        <td className="px-4 py-4 text-center">
                                                                            <input type="number" min="0" max={result.quizMax ?? 100}
                                                                                value={result.quizScore ?? ''}
                                                                                onChange={e => handleComponentChange(result.id, 'quizScore', e.target.value)}
                                                                                className={`w-16 px-1 py-1 text-center border rounded-xl bg-white dark:bg-slate-900 focus:ring-2 focus:ring-brand-600/20 outline-none text-slate-900 dark:text-white no-spinner text-xs ${scoreErrors[`${result.id}_quizScore`] ? 'border-red-500' : 'border-[#bec9c5] dark:border-slate-600'}`}
                                                                                placeholder="0" title={scoreErrors[`${result.id}_quizScore`] || `Max: ${result.quizMax ?? 100}`}
                                                                            />
                                                                            {scoreErrors[`${result.id}_quizScore`] && <p className="text-red-500 text-[10px]">{scoreErrors[`${result.id}_quizScore`]}</p>}
                                                                        </td>
                                                                        <td className="px-4 py-4 text-center">
                                                                            <input type="number" min="0" max={result.midsemMax ?? 100}
                                                                                value={result.midsemScore ?? ''}
                                                                                onChange={e => handleComponentChange(result.id, 'midsemScore', e.target.value)}
                                                                                className={`w-16 px-1 py-1 text-center border rounded-xl bg-white dark:bg-slate-900 focus:ring-2 focus:ring-brand-600/20 outline-none text-slate-900 dark:text-white no-spinner text-xs ${scoreErrors[`${result.id}_midsemScore`] ? 'border-red-500' : 'border-[#bec9c5] dark:border-slate-600'}`}
                                                                                placeholder="0" title={scoreErrors[`${result.id}_midsemScore`] || `Max: ${result.midsemMax ?? 100}`}
                                                                            />
                                                                            {scoreErrors[`${result.id}_midsemScore`] && <p className="text-red-500 text-[10px]">{scoreErrors[`${result.id}_midsemScore`]}</p>}
                                                                        </td>
                                                                        <td className="px-4 py-4 text-center">
                                                                            <input type="number" min="0" max={result.examMax ?? 100}
                                                                                value={result.examScore ?? ''}
                                                                                onChange={e => handleComponentChange(result.id, 'examScore', e.target.value)}
                                                                                className={`w-16 px-1 py-1 text-center border rounded-xl bg-white dark:bg-slate-900 focus:ring-2 focus:ring-brand-600/20 outline-none text-slate-900 dark:text-white no-spinner text-xs font-bold ${scoreErrors[`${result.id}_examScore`] ? 'border-red-500' : 'border-[#bec9c5] dark:border-slate-600'}`}
                                                                                placeholder="0" title={scoreErrors[`${result.id}_examScore`] || `Max: ${result.examMax ?? 100}`}
                                                                            />
                                                                            {scoreErrors[`${result.id}_examScore`] && <p className="text-red-500 text-[10px]">{scoreErrors[`${result.id}_examScore`]}</p>}
                                                                        </td>
                                                                    </>
                                                                )}
                                                                <td className="px-4 py-4 text-center font-bold text-slate-900 dark:text-white">{result.score}</td>
                                                                <td className="px-4 py-4 text-center">
                                                                    <span className={`font-bold ${result.grade?.startsWith('A') ? 'text-emerald-600' : result.grade?.startsWith('B') ? 'text-blue-600' : result.grade === 'F' ? 'text-red-600' : 'text-slate-700 dark:text-slate-300'}`}>
                                                                        {result.grade}
                                                                    </span>
                                                                </td>
                                                                <td className="px-6 py-4 text-right">
                                                                    <div className="flex justify-end items-center gap-2">
                                                                        <Button variant="ghost" size="sm" onClick={() => setHistoryResultId(result.id)} title="View audit history" icon="fa-solid fa-clock-rotate-left" />
                                                                        <Button variant="primary" size="sm" onClick={() => handleDeptApprove(result.id)} icon="fa-solid fa-check" className="bg-emerald-600 hover:bg-emerald-700">
                                                                            Approve
                                                                        </Button>
                                                                        <Button variant="outline" size="sm" onClick={() => initiateReturn(result.id)} icon="fa-solid fa-rotate-left" className="border-amber-200 text-amber-700 hover:bg-amber-100 bg-amber-50">
                                                                            Return
                                                                        </Button>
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
                            })}
                        </div>
                    )
                ) : activeTab === 'principal' ? (
                    !selectedCourse ? (
                        <EmptyState icon="fa-solid fa-hand-pointer" title="Select a course" description="Choose one course above to review, principal-approve, or publish results." />
                    ) : filteredPrincipal.length === 0 ? (
                        <EmptyState icon="fa-solid fa-clipboard-check" title="All clear" description="No results pending Principal review for the selected course." />
                    ) : (
                        <div>
                            {groupByCourse(filteredPrincipal).map(group => {
                                const deptApprovedIds = group.results
                                    .filter(r => r.status === ResultStatus.DEPT_APPROVED)
                                    .map(r => r.id);
                                const principalApprovedIds = group.results
                                    .filter(r => r.status === ResultStatus.PRINCIPAL_APPROVED)
                                    .map(r => r.id);
                                return (
                                    <div key={group.courseCode} className="border-b border-[#bec9c5]/60 dark:border-slate-700 last:border-b-0">
                                        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 px-6 py-3 bg-[#f1f8f7] dark:bg-slate-900/30 border-b border-[#bec9c5]/60 dark:border-slate-700">
                                            <div className="flex items-center gap-3">
                                                <span className="font-mono font-bold text-slate-900 dark:text-white">{group.courseCode}</span>
                                                <span className="text-xs text-slate-500">
                                                    {group.results.length} student{group.results.length !== 1 ? 's' : ''}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <Button
                                                    variant="primary" size="sm"
                                                    icon="fa-solid fa-gavel"
                                                    className="bg-indigo-600 hover:bg-indigo-700"
                                                    onClick={() => handlePrincipalApproveCourse(deptApprovedIds, group.courseCode)}
                                                    disabled={deptApprovedIds.length === 0}
                                                >
                                                    Approve all {group.courseCode} results
                                                </Button>
                                                {canPublish && principalApprovedIds.length > 0 && (
                                                    <Button
                                                        variant="primary" size="sm"
                                                        icon="fa-solid fa-globe"
                                                        onClick={() => handlePublishCourse(principalApprovedIds)}
                                                    >
                                                        Publish all {group.courseCode} results
                                                    </Button>
                                                )}
                                            </div>
                                        </div>
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-left text-sm">
                                                <thead className="bg-[#f1f8f7] dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                                                    <tr>
                                                        <th className="px-6 py-4">Student</th>
                                                        <th className="px-4 py-4 text-center">Score</th>
                                                        <th className="px-4 py-4 text-center">Grade</th>
                                                        <th className="px-4 py-4 text-center">Status</th>
                                                        <th className="px-6 py-4 text-right">Actions</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                                    {group.results.map(result => (
                                                        <tr key={result.id} className="hover:bg-[#f1f8f7]/70 dark:hover:bg-slate-800/50">
                                                            <td className="px-6 py-4">
                                                                <p className="font-medium text-slate-900 dark:text-white">{result.studentName}</p>
                                                                <p className="text-xs text-slate-500">{result.studentId}</p>
                                                            </td>
                                                            <td className="px-4 py-4 text-center font-bold text-slate-900 dark:text-white">{result.score}</td>
                                                            <td className="px-4 py-4 text-center">
                                                                <span className={`font-bold ${result.grade?.startsWith('A') ? 'text-emerald-600' : result.grade?.startsWith('B') ? 'text-blue-600' : result.grade === 'F' ? 'text-red-600' : 'text-slate-700 dark:text-slate-300'}`}>
                                                                    {result.grade}
                                                                </span>
                                                            </td>
                                                            <td className="px-4 py-4 text-center">
                                                                <Badge variant={result.status === ResultStatus.PRINCIPAL_APPROVED ? 'success' : 'info'}>
                                                                    {result.status === ResultStatus.PRINCIPAL_APPROVED ? 'Principal Approved' : 'Dept Approved'}
                                                                </Badge>
                                                            </td>
                                                            <td className="px-6 py-4 text-right">
                                                                <div className="flex justify-end items-center gap-2">
                                                                    <Button variant="ghost" size="sm" onClick={() => setHistoryResultId(result.id)} title="View audit history" icon="fa-solid fa-clock-rotate-left" />
                                                                    {result.status !== ResultStatus.PRINCIPAL_APPROVED ? (
                                                                        <Button variant="primary" size="sm" onClick={() => handlePrincipalApprove(result.id)} icon="fa-solid fa-gavel" className="bg-indigo-600 hover:bg-indigo-700">
                                                                            Principal Approve
                                                                        </Button>
                                                                    ) : canPublish ? (
                                                                        <Button variant="primary" size="sm" onClick={() => initiatePublish(result)} icon="fa-solid fa-globe">
                                                                            Publish
                                                                        </Button>
                                                                    ) : (
                                                                        <span className="text-xs text-emerald-600 font-medium flex items-center gap-1">
                                                                            <i className="fa-solid fa-circle-check"></i> Principal approved
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )
                ) : (
                    /* REQUESTS TAB */
                    filteredRequests.length === 0 ? (
                        <EmptyState icon="fa-solid fa-file-lines" title="No pending requests" description="No pending requests found." />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                                <thead className="bg-[#f1f8f7] dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                                    <tr>
                                        <th className="px-6 py-4">Request ID</th>
                                        <th className="px-6 py-4">Type</th>
                                        <th className="px-6 py-4">Date</th>
                                        <th className="px-6 py-4">Notes</th>
                                        <th className="px-6 py-4 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                    {filteredRequests.map(req => (
                                        <tr key={req.id} className="hover:bg-[#f1f8f7]/70 dark:hover:bg-slate-800/50">
                                            <td className="px-6 py-4 font-medium text-slate-900 dark:text-white">{req.id}</td>
                                            <td className="px-6 py-4 text-slate-600 dark:text-slate-400">{req.type.replace('_', ' ')}</td>
                                            <td className="px-6 py-4 text-slate-600 dark:text-slate-400">{req.dateRequested}</td>
                                            <td className="px-6 py-4 text-slate-500 max-w-xs truncate">{req.notes || '-'}</td>
                                            <td className="px-6 py-4 text-right">
                                                <div className="flex justify-end gap-2">
                                                    <Button variant="outline" size="sm" onClick={() => handleApproveRequest(req.id)} icon="fa-solid fa-check" className="border-emerald-200 text-emerald-600 hover:bg-emerald-100 bg-emerald-50">
                                                        Approve
                                                    </Button>
                                                    <Button variant="danger" size="sm" onClick={() => handleRejectRequest(req.id)} icon="fa-solid fa-xmark">
                                                        Reject
                                                    </Button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )
                )}
            </div>

            {/* RETURN MODAL */}
            <Modal
                isOpen={showReturnModal}
                onClose={() => setShowReturnModal(false)}
                title={returnTargetIds.length > 1 ? `Return ${returnTargetIds.length} Results to Tutor` : 'Return to Tutor'}
                size="md"
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setShowReturnModal(false)}>Cancel</Button>
                        <Button
                            variant="primary"
                            onClick={confirmReturn}
                            loading={isReturning}
                            disabled={!returnReason.trim()}
                            iconRight="fa-solid fa-paper-plane"
                            className="bg-amber-600 hover:bg-amber-700"
                        >
                            Confirm Return
                        </Button>
                    </>
                }
            >
                <div className="flex items-start gap-4 mb-4">
                    <div className="bg-amber-100 text-amber-600 rounded-full p-3 shrink-0">
                        <i className="fa-solid fa-triangle-exclamation text-xl"></i>
                    </div>
                    <p className="text-sm text-slate-500">
                        {returnTargetIds.length > 1
                            ? `${returnTargetIds.length} results will be returned to the tutor with your feedback.`
                            : 'This result will be returned to the tutor with your feedback.'}
                    </p>
                </div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Quick Reasons</label>
                <div className="flex flex-wrap gap-2 mb-3">
                    {['Scores don\'t match marking scheme', 'Missing exam scores', 'Incorrect student records', 'Recheck CA calculations', 'Data entry errors detected'].map(reason => (
                        <button
                            key={reason}
                            type="button"
                            onClick={() => setReturnReason(prev => prev ? `${prev}. ${reason}` : reason)}
                            className="px-3 py-1.5 text-xs rounded-full border border-[#bec9c5] dark:border-slate-700 hover:bg-amber-50 hover:border-amber-300 dark:hover:bg-amber-900/20 dark:hover:border-amber-700 text-slate-600 dark:text-slate-300 transition-colors"
                        >
                            {reason}
                        </button>
                    ))}
                </div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Reason for Return</label>
                <textarea
                    className="w-full p-3 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-600/20 outline-none text-sm min-h-[100px]"
                    placeholder="E.g., Scores don't match the marking scheme..."
                    value={returnReason}
                    onChange={e => setReturnReason(e.target.value)}
                    autoFocus
                />
            </Modal>

            {/* PUBLISH CONFIRMATION MODAL */}
            <Modal
                isOpen={showPublishModal && !!publishTarget}
                onClose={() => setShowPublishModal(false)}
                title={
                    Array.isArray(publishTarget)
                        ? `Publish ${publishTarget[0]?.courseCode ?? 'selected'} results?`
                        : 'Publish Result?'
                }
                size="md"
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setShowPublishModal(false)}>Cancel</Button>
                        <Button variant="primary" onClick={confirmPublish} icon="fa-solid fa-globe">
                            {Array.isArray(publishTarget)
                                ? `Publish ${publishTarget[0]?.courseCode ?? 'selected'}`
                                : 'Confirm Publish'}
                        </Button>
                    </>
                }
            >
                <div className="flex items-start gap-4">
                    <div className="bg-brand-100 dark:bg-brand-900/50 text-brand-600 dark:text-brand-400 rounded-full p-3 shrink-0">
                        <i className="fa-solid fa-globe text-xl"></i>
                    </div>
                    <p className="text-sm text-slate-500">
                        {Array.isArray(publishTarget)
                            ? `This will publish ${publishTarget.length} result(s) for ${publishTarget[0]?.courseCode ?? ''}. Other courses will not be changed. Students will immediately see final grades, credits, and GPA updates.`
                            : publishTarget
                                ? `Students will immediately see their grade for ${publishTarget.courseCode}.`
                                : ''
                        }
                    </p>
                </div>
            </Modal>
        </div>
    );
};

export default Approvals;
