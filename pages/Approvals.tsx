
import React, { useState, useEffect } from 'react';
import { ResultStatus, RequestStatus, AcademicResult, UserRole, RegistrationType, AuditAction, ServiceRequest, AuditLog } from '../types';
import {
    fetchDeptPendingResults,
    fetchExamsPendingResults,
    fetchBoardPendingResults,
    deptApproveResults,
    deptReturnResult,
    examsApproveResults,
    examsReturnResult,
    boardApproveResults,
    updateResult,
    publishResultsWithGPAUpdate,
    subscribeToAllRequests,
    updateRequestStatus,
    getAuditLogsForDocument,
} from '../services/firebaseService';
import { logAudit } from '../services/auditService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';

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
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[80vh] overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                    <div>
                        <h2 className="text-base font-bold text-slate-900 dark:text-white">Result Audit Trail</h2>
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

type ResultTab = 'dept' | 'exams' | 'board' | 'requests';

const WEIGHT_QUIZ = 15;
const WEIGHT_MIDSEM = 25;
const WEIGHT_EXAM = 60;

const calculateTotalAndGrade = (
    quiz: number, midsem: number, exam: number,
    quizMax = 100, midsemMax = 100, examMax = 100,
    trail = false
) => {
    const qW = (quiz / (quizMax || 100)) * WEIGHT_QUIZ;
    const mW = (midsem / (midsemMax || 100)) * WEIGHT_MIDSEM;
    const eW = (exam / (examMax || 100)) * WEIGHT_EXAM;
    let roundedTotal = Math.round(qW + mW + eW);
    if (trail) roundedTotal = Math.min(roundedTotal, 50);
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
            <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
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
                    <tr key={result.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="px-6 py-4">
                            <p className="font-medium text-slate-900 dark:text-white">{result.studentName}</p>
                            <p className="text-xs text-slate-500">{result.studentId}</p>
                        </td>
                        <td className="px-6 py-4 font-mono text-slate-600 dark:text-slate-400">{result.courseCode}</td>
                        <td className="px-4 py-4 text-center font-bold text-slate-900 dark:text-white">{result.score}</td>
                        <td className="px-4 py-4 text-center">
                            <span className={`font-bold ${
                                result.grade.startsWith('A') ? 'text-emerald-600' :
                                result.grade.startsWith('B') ? 'text-blue-600' :
                                result.grade === 'F' ? 'text-red-600' : 'text-slate-700 dark:text-slate-300'
                            }`}>{result.grade}</span>
                        </td>
                        <td className="px-4 py-4 text-center">
                            <span className={`px-2 py-1 rounded-full text-xs font-semibold ${
                                result.status === approvedStatus
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                                    : 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                            }`}>
                                {result.status.replace(/_/g, ' ')}
                            </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                            <div className="flex justify-end items-center gap-2">
                                {onHistory && (
                                    <button
                                        onClick={() => onHistory(result.id)}
                                        title="View audit history"
                                        className="text-slate-300 hover:text-brand-500 transition p-1"
                                    >
                                        <i className="fa-solid fa-clock-rotate-left text-xs"></i>
                                    </button>
                                )}
                                {result.status !== approvedStatus ? (
                                    <>
                                        <button
                                            onClick={() => onApprove(result.id)}
                                            className={`px-3 py-1.5 text-white rounded hover:opacity-90 font-medium text-xs flex items-center gap-1 ${actionColor}`}
                                        >
                                            <i className="fa-solid fa-check"></i> {actionLabel}
                                        </button>
                                        <button
                                            onClick={() => onReturn(result.id)}
                                            className="px-3 py-1.5 bg-amber-50 text-amber-700 border border-amber-200 rounded hover:bg-amber-100 font-medium text-xs flex items-center gap-1"
                                        >
                                            <i className="fa-solid fa-rotate-left"></i> Return
                                        </button>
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
    const isRegistrar = user?.role === UserRole.REGISTRAR;

    // Determine visible tabs based on role
    const visibleTabs: ResultTab[] = isAdmin
        ? ['dept', 'exams', 'board', 'requests']
        : isHOD
        ? ['dept', 'requests']
        : isRegistrar
        ? ['exams', 'board', 'requests']
        : ['requests'];

    const [activeTab, setActiveTab] = useState<ResultTab>(visibleTabs[0]);
    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [isPublishing, setIsPublishing] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');

    // Result lists per tier
    const [deptResults, setDeptResults] = useState<AcademicResult[]>([]);
    const [examsResults, setExamsResults] = useState<AcademicResult[]>([]);
    const [boardResults, setBoardResults] = useState<AcademicResult[]>([]);
    const [pendingRequests, setPendingRequests] = useState<ServiceRequest[]>([]);

    // Inline score editing (for dept tab — HOD can adjust scores)
    const [scoreErrors, setScoreErrors] = useState<Record<string, string>>({});

    // Return modal
    const [showReturnModal, setShowReturnModal] = useState(false);
    const [returnTargetId, setReturnTargetId] = useState<string | null>(null);
    const [returnReason, setReturnReason] = useState('');
    const [returnTier, setReturnTier] = useState<'dept' | 'exams'>('dept');

    // Publish confirmation modal (board tab)
    const [showPublishModal, setShowPublishModal] = useState(false);
    const [publishTarget, setPublishTarget] = useState<AcademicResult | 'all' | null>(null);

    // Audit history modal
    const [historyResultId, setHistoryResultId] = useState<string | null>(null);

    // --- Load data when tab changes ---
    useEffect(() => {
        if (activeTab === 'dept' && (isAdmin || isHOD)) loadDept();
        if (activeTab === 'exams' && (isAdmin || isRegistrar)) loadExams();
        if (activeTab === 'board' && (isAdmin || isRegistrar)) loadBoard();
    }, [activeTab]);

    useEffect(() => {
        if (activeTab !== 'requests') return;
        const unsub = subscribeToAllRequests(reqs => {
            setPendingRequests(reqs.filter(r => r.status === RequestStatus.PENDING));
        });
        return () => unsub();
    }, [activeTab]);

    const loadDept = async () => {
        setLoading(true); setLoadError(null);
        try { setDeptResults(await fetchDeptPendingResults()); }
        catch (e) { console.error('Failed to load dept results:', e); setLoadError('Failed to load pending results. Please refresh the page.'); }
        finally { setLoading(false); }
    };

    const loadExams = async () => {
        setLoading(true); setLoadError(null);
        try { setExamsResults(await fetchExamsPendingResults()); }
        catch (e) { console.error('Failed to load exams results:', e); setLoadError('Failed to load results. Please refresh the page.'); }
        finally { setLoading(false); }
    };

    const loadBoard = async () => {
        setLoading(true); setLoadError(null);
        try { setBoardResults(await fetchBoardPendingResults()); }
        catch (e) { console.error('Failed to load board results:', e); setLoadError('Failed to load board results. Please refresh the page.'); }
        finally { setLoading(false); }
    };

    // --- Dept tab inline score editing ---
    const handleComponentChange = (id: string, field: 'quizScore' | 'midsemScore' | 'examScore', valueStr: string) => {
        const value = valueStr === '' ? 0 : parseFloat(valueStr);
        const errorKey = `${id}_${field}`;
        const result = deptResults.find(r => r.id === id);
        if (!result) return;
        const maxForField = { quizScore: result.quizMax ?? 100, midsemScore: result.midsemMax ?? 100, examScore: result.examMax ?? 100 }[field];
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
            const isTrail = r.registrationType === RegistrationType.TRAIL;
            const { total, grade } = calculateTotalAndGrade(q, m, e, r.quizMax ?? 100, r.midsemMax ?? 100, r.examMax ?? 100, isTrail);
            return { ...r, [field]: value, score: total, grade };
        }));
    };

    // --- Dept: approve (save edited scores, then set DEPT_APPROVED) ---
    const handleDeptApprove = async (id: string) => {
        if (!user) return;
        const result = deptResults.find(r => r.id === id);
        if (!result) return;
        try {
            // Save any score edits first
            await updateResult(result);
            await deptApproveResults([id], user.id);
            setDeptResults(prev => prev.filter(r => r.id !== id));
        } catch (e) {
            console.error('Dept approve failed:', e);
            showToast('Failed to approve. Please try again.', 'error');
        }
    };

    // --- Dept: approve all submitted ---
    const handleDeptApproveAll = async () => {
        if (!user) return;
        const submitted = deptResults.filter(r => r.status === ResultStatus.SUBMITTED);
        if (submitted.length === 0) return;
        try {
            // Save edits for each
            await Promise.all(submitted.map(r => updateResult(r)));
            await deptApproveResults(submitted.map(r => r.id), user.id);
            setDeptResults(prev => prev.filter(r => r.status !== ResultStatus.SUBMITTED));
        } catch (e) {
            console.error('Bulk dept approve failed:', e);
            showToast('Failed to approve all. Please try again.', 'error');
        }
    };

    // --- Exams: approve single ---
    const handleExamsApprove = async (id: string) => {
        if (!user) return;
        try {
            await examsApproveResults([id], user.id);
            setExamsResults(prev => prev.filter(r => r.id !== id));
        } catch (e) {
            console.error('Exams approve failed:', e);
            showToast('Failed to approve. Please try again.', 'error');
        }
    };

    // --- Board: approve single ---
    const handleBoardApprove = async (id: string) => {
        if (!user) return;
        try {
            await boardApproveResults([id], user.id);
            setBoardResults(prev => prev.map(r => r.id === id ? { ...r, status: ResultStatus.BOARD_APPROVED } : r));
        } catch (e) {
            console.error('Board approve failed:', e);
            showToast('Failed to approve. Please try again.', 'error');
        }
    };

    // --- Return modals ---
    const initiateReturn = (id: string, tier: 'dept' | 'exams') => {
        setReturnTargetId(id);
        setReturnReason('');
        setReturnTier(tier);
        setShowReturnModal(true);
    };

    const confirmReturn = async () => {
        if (!returnTargetId || !user) return;
        try {
            if (returnTier === 'dept') {
                await deptReturnResult(returnTargetId, user.id, returnReason.trim());
                setDeptResults(prev => prev.filter(r => r.id !== returnTargetId));
            } else {
                await examsReturnResult(returnTargetId, user.id, returnReason.trim());
                setExamsResults(prev => prev.filter(r => r.id !== returnTargetId));
            }
            setShowReturnModal(false);
        } catch (e) {
            console.error('Return failed:', e);
            showToast('Failed to return result. Please try again.', 'error');
        }
    };

    // --- Publish (board tab) ---
    const initiatePublish = (target: AcademicResult | 'all') => {
        setPublishTarget(target);
        setShowPublishModal(true);
    };

    const confirmPublish = async () => {
        if (!publishTarget || !user) return;
        setShowPublishModal(false);
        setIsPublishing(true);
        try {
            if (publishTarget === 'all') {
                const approved = boardResults.filter(r => r.status === ResultStatus.BOARD_APPROVED);
                if (approved.length === 0) return;
                setBoardResults(prev => prev.filter(r => r.status !== ResultStatus.BOARD_APPROVED));
                await publishResultsWithGPAUpdate(approved, user.id);
            } else {
                setBoardResults(prev => prev.filter(r => r.id !== (publishTarget as AcademicResult).id));
                await publishResultsWithGPAUpdate([publishTarget as AcademicResult], user.id);
            }
        } catch (e) {
            console.error('Publish failed:', e);
            showToast('Publish failed. No changes were made. Please try again.', 'error');
            await loadBoard();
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
        try { await updateRequestStatus(id, RequestStatus.REJECTED); }
        catch (e) { console.error('Failed to reject request:', e); showToast('Failed to reject request. Please try again.', 'error'); }
    };

    const TAB_LABELS: Record<ResultTab, string> = {
        dept: 'Department',
        exams: 'Exams Office',
        board: 'Academic Board',
        requests: 'Requests',
    };

    const tabCount = (tab: ResultTab) => {
        if (tab === 'dept') return deptResults.length;
        if (tab === 'exams') return examsResults.length;
        if (tab === 'board') return boardResults.length;
        if (tab === 'requests') return pendingRequests.length;
        return 0;
    };

    const filter = (arr: AcademicResult[]) =>
        arr.filter(r =>
            r.studentName.toLowerCase().includes(searchTerm.toLowerCase()) ||
            r.studentId.toLowerCase().includes(searchTerm.toLowerCase()) ||
            r.courseCode.toLowerCase().includes(searchTerm.toLowerCase())
        );

    const filteredDept = filter(deptResults);
    const filteredExams = filter(examsResults);
    const filteredBoard = filter(boardResults);
    const filteredRequests = pendingRequests.filter(r =>
        r.studentId.toLowerCase().includes(searchTerm.toLowerCase()) ||
        r.type.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const boardApproved = boardResults.filter(r => r.status === ResultStatus.BOARD_APPROVED);

    return (
        <div className="space-y-6 relative">
            {historyResultId && (
                <ResultHistoryModal resultId={historyResultId} onClose={() => setHistoryResultId(null)} />
            )}
            {loadError && (
                <div className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 text-sm">
                    <i className="fa-solid fa-triangle-exclamation mr-2"></i>{loadError}
                </div>
            )}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Approvals</h1>
                    <p className="text-slate-500">Three-tier result approval workflow.</p>
                </div>
                {activeTab === 'board' && boardApproved.length > 0 && (
                    <button
                        onClick={() => initiatePublish('all')}
                        disabled={isPublishing}
                        className="flex items-center gap-2 px-5 py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg shadow transition disabled:opacity-50"
                    >
                        {isPublishing
                            ? <><i className="fa-solid fa-spinner fa-spin"></i> Publishing…</>
                            : <><i className="fa-solid fa-globe"></i> Publish All Board-Approved ({boardApproved.length})</>
                        }
                    </button>
                )}
                {activeTab === 'dept' && (isAdmin || isHOD) && (
                    <button
                        onClick={handleDeptApproveAll}
                        disabled={deptResults.filter(r => r.status === ResultStatus.SUBMITTED).length === 0}
                        className="flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg shadow transition disabled:opacity-50"
                    >
                        <i className="fa-solid fa-check-double"></i>
                        Approve All ({deptResults.filter(r => r.status === ResultStatus.SUBMITTED).length})
                    </button>
                )}
            </div>

            {/* Tabs + Search */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white dark:bg-slate-800 p-2 rounded-xl border border-slate-100 dark:border-slate-700">
                <div className="flex flex-wrap gap-1 bg-slate-100 dark:bg-slate-700 p-1 rounded-lg">
                    {visibleTabs.map(tab => (
                        <button
                            key={tab}
                            onClick={() => setActiveTab(tab)}
                            className={`px-4 py-2 text-sm font-medium rounded-md transition-all ${
                                activeTab === tab
                                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                                    : 'text-slate-500 dark:text-slate-300 hover:text-slate-700'
                            }`}
                        >
                            {TAB_LABELS[tab]}
                            {tabCount(tab) > 0 && (
                                <span className="ml-2 px-1.5 py-0.5 rounded-full bg-brand-100 text-brand-700 text-[10px] font-bold">
                                    {tabCount(tab)}
                                </span>
                            )}
                        </button>
                    ))}
                </div>
                <div className="relative w-full md:w-64">
                    <i className="fa-solid fa-magnifying-glass absolute left-3 top-3 text-slate-400 text-sm"></i>
                    <input
                        type="text"
                        placeholder="Search items..."
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900/50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 dark:text-white"
                    />
                </div>
            </div>

            {/* Content area */}
            <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
                {loading ? (
                    <div className="p-12 text-center text-slate-500">
                        <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-3 text-brand-600"></i>
                        <p>Loading...</p>
                    </div>
                ) : activeTab === 'dept' ? (
                    filteredDept.length === 0 ? (
                        <div className="p-12 text-center text-slate-500">
                            <i className="fa-solid fa-clipboard-check text-4xl mb-3 text-slate-300"></i>
                            <p>No results pending department approval.</p>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                                    <tr>
                                        <th className="px-6 py-4">Student</th>
                                        <th className="px-6 py-4">Course</th>
                                        <th className="px-4 py-4 w-20 text-center">Quiz (15%)</th>
                                        <th className="px-4 py-4 w-20 text-center">Mid (25%)</th>
                                        <th className="px-4 py-4 w-20 text-center">Exam (60%)</th>
                                        <th className="px-4 py-4 w-16 text-center">Total</th>
                                        <th className="px-4 py-4 w-16 text-center">Grade</th>
                                        <th className="px-6 py-4 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                    {filteredDept.map(result => {
                                        const isTrail = result.registrationType === RegistrationType.TRAIL;
                                        return (
                                            <tr key={result.id} className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 ${isTrail ? 'bg-amber-50/30' : ''}`}>
                                                <td className="px-6 py-4">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-medium text-slate-900 dark:text-white">{result.studentName}</span>
                                                        {isTrail && <span className="px-1.5 py-0.5 bg-amber-100 text-amber-700 text-[8px] font-black uppercase rounded">RESIT</span>}
                                                    </div>
                                                    <div className="text-xs text-slate-500">{result.studentId}</div>
                                                </td>
                                                <td className="px-6 py-4 text-slate-600 dark:text-slate-400 font-mono">{result.courseCode}</td>
                                                <td className="px-4 py-4 text-center">
                                                    <input type="number" min="0" max={result.quizMax ?? 100}
                                                        value={result.quizScore ?? ''}
                                                        onChange={e => handleComponentChange(result.id, 'quizScore', e.target.value)}
                                                        className={`w-16 px-1 py-1 text-center border rounded bg-white dark:bg-slate-900 focus:ring-2 focus:ring-brand-500 outline-none text-slate-900 dark:text-white no-spinner text-xs ${scoreErrors[`${result.id}_quizScore`] ? 'border-red-500' : 'border-slate-300 dark:border-slate-600'}`}
                                                        placeholder="0" title={scoreErrors[`${result.id}_quizScore`] || `Max: ${result.quizMax ?? 100}`}
                                                    />
                                                    {scoreErrors[`${result.id}_quizScore`] && <p className="text-red-500 text-[10px]">{scoreErrors[`${result.id}_quizScore`]}</p>}
                                                </td>
                                                <td className="px-4 py-4 text-center">
                                                    <input type="number" min="0" max={result.midsemMax ?? 100}
                                                        value={result.midsemScore ?? ''}
                                                        onChange={e => handleComponentChange(result.id, 'midsemScore', e.target.value)}
                                                        className={`w-16 px-1 py-1 text-center border rounded bg-white dark:bg-slate-900 focus:ring-2 focus:ring-brand-500 outline-none text-slate-900 dark:text-white no-spinner text-xs ${scoreErrors[`${result.id}_midsemScore`] ? 'border-red-500' : 'border-slate-300 dark:border-slate-600'}`}
                                                        placeholder="0" title={scoreErrors[`${result.id}_midsemScore`] || `Max: ${result.midsemMax ?? 100}`}
                                                    />
                                                    {scoreErrors[`${result.id}_midsemScore`] && <p className="text-red-500 text-[10px]">{scoreErrors[`${result.id}_midsemScore`]}</p>}
                                                </td>
                                                <td className="px-4 py-4 text-center">
                                                    <input type="number" min="0" max={result.examMax ?? 100}
                                                        value={result.examScore ?? ''}
                                                        onChange={e => handleComponentChange(result.id, 'examScore', e.target.value)}
                                                        className={`w-16 px-1 py-1 text-center border rounded bg-white dark:bg-slate-900 focus:ring-2 focus:ring-brand-500 outline-none text-slate-900 dark:text-white no-spinner text-xs font-bold ${scoreErrors[`${result.id}_examScore`] ? 'border-red-500' : 'border-slate-300 dark:border-slate-600'}`}
                                                        placeholder="0" title={scoreErrors[`${result.id}_examScore`] || `Max: ${result.examMax ?? 100}`}
                                                    />
                                                    {scoreErrors[`${result.id}_examScore`] && <p className="text-red-500 text-[10px]">{scoreErrors[`${result.id}_examScore`]}</p>}
                                                </td>
                                                <td className="px-4 py-4 text-center font-bold text-slate-900 dark:text-white">{result.score}</td>
                                                <td className="px-4 py-4 text-center">
                                                    <span className={`font-bold ${result.grade.startsWith('A') ? 'text-emerald-600' : result.grade.startsWith('B') ? 'text-blue-600' : result.grade === 'F' ? 'text-red-600' : 'text-slate-700 dark:text-slate-300'}`}>
                                                        {result.grade}
                                                    </span>
                                                </td>
                                                <td className="px-6 py-4 text-right">
                                                    <div className="flex justify-end items-center gap-2">
                                                        <button onClick={() => setHistoryResultId(result.id)} title="View audit history"
                                                            className="text-slate-300 hover:text-brand-500 transition p-1">
                                                            <i className="fa-solid fa-clock-rotate-left text-xs"></i>
                                                        </button>
                                                        <button onClick={() => handleDeptApprove(result.id)}
                                                            className="px-3 py-1.5 bg-emerald-600 text-white rounded hover:bg-emerald-700 font-medium text-xs flex items-center gap-1">
                                                            <i className="fa-solid fa-check"></i> Approve
                                                        </button>
                                                        <button onClick={() => initiateReturn(result.id, 'dept')}
                                                            className="px-3 py-1.5 bg-amber-50 text-amber-700 border border-amber-200 rounded hover:bg-amber-100 font-medium text-xs flex items-center gap-1">
                                                            <i className="fa-solid fa-rotate-left"></i> Return
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )
                ) : activeTab === 'exams' ? (
                    filteredExams.length === 0 ? (
                        <div className="p-12 text-center text-slate-500">
                            <i className="fa-solid fa-clipboard-check text-4xl mb-3 text-slate-300"></i>
                            <p>No results pending Exams Office approval.</p>
                        </div>
                    ) : (
                        <ResultTable
                            results={filteredExams}
                            actionLabel="Exams Approve"
                            actionColor="bg-blue-600"
                            approvedStatus={ResultStatus.EXAMS_APPROVED}
                            onApprove={handleExamsApprove}
                            onReturn={id => initiateReturn(id, 'exams')}
                            onHistory={setHistoryResultId}
                        />
                    )
                ) : activeTab === 'board' ? (
                    filteredBoard.length === 0 ? (
                        <div className="p-12 text-center text-slate-500">
                            <i className="fa-solid fa-clipboard-check text-4xl mb-3 text-slate-300"></i>
                            <p>No results pending Academic Board review.</p>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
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
                                    {filteredBoard.map(result => (
                                        <tr key={result.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                            <td className="px-6 py-4">
                                                <p className="font-medium text-slate-900 dark:text-white">{result.studentName}</p>
                                                <p className="text-xs text-slate-500">{result.studentId}</p>
                                            </td>
                                            <td className="px-6 py-4 font-mono text-slate-600 dark:text-slate-400">{result.courseCode}</td>
                                            <td className="px-4 py-4 text-center font-bold text-slate-900 dark:text-white">{result.score}</td>
                                            <td className="px-4 py-4 text-center">
                                                <span className={`font-bold ${result.grade.startsWith('A') ? 'text-emerald-600' : result.grade.startsWith('B') ? 'text-blue-600' : result.grade === 'F' ? 'text-red-600' : 'text-slate-700 dark:text-slate-300'}`}>
                                                    {result.grade}
                                                </span>
                                            </td>
                                            <td className="px-4 py-4 text-center">
                                                <span className={`px-2 py-1 rounded-full text-xs font-semibold ${
                                                    result.status === ResultStatus.BOARD_APPROVED
                                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                                                        : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300'
                                                }`}>
                                                    {result.status === ResultStatus.BOARD_APPROVED ? 'Board Approved' : 'Exams Approved'}
                                                </span>
                                            </td>
                                            <td className="px-6 py-4 text-right">
                                                <div className="flex justify-end items-center gap-2">
                                                    <button onClick={() => setHistoryResultId(result.id)} title="View audit history"
                                                        className="text-slate-300 hover:text-brand-500 transition p-1">
                                                        <i className="fa-solid fa-clock-rotate-left text-xs"></i>
                                                    </button>
                                                    {result.status !== ResultStatus.BOARD_APPROVED ? (
                                                        <button onClick={() => handleBoardApprove(result.id)}
                                                            className="px-3 py-1.5 bg-indigo-600 text-white rounded hover:bg-indigo-700 font-medium text-xs flex items-center gap-1">
                                                            <i className="fa-solid fa-gavel"></i> Board Approve
                                                        </button>
                                                    ) : (
                                                        <button onClick={() => initiatePublish(result)}
                                                            className="px-3 py-1.5 bg-brand-600 text-white rounded hover:bg-brand-700 font-medium text-xs flex items-center gap-1">
                                                            <i className="fa-solid fa-globe"></i> Publish
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )
                ) : (
                    /* REQUESTS TAB */
                    filteredRequests.length === 0 ? (
                        <div className="p-12 text-center text-slate-500">No pending requests found.</div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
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
                                        <tr key={req.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                            <td className="px-6 py-4 font-medium text-slate-900 dark:text-white">{req.id}</td>
                                            <td className="px-6 py-4 text-slate-600 dark:text-slate-400">{req.type.replace('_', ' ')}</td>
                                            <td className="px-6 py-4 text-slate-600 dark:text-slate-400">{req.dateRequested}</td>
                                            <td className="px-6 py-4 text-slate-500 max-w-xs truncate">{req.notes || '-'}</td>
                                            <td className="px-6 py-4 text-right flex justify-end gap-2">
                                                <button onClick={() => handleApproveRequest(req.id)} className="px-3 py-1 bg-emerald-50 text-emerald-600 rounded hover:bg-emerald-100 font-medium transition">Approve</button>
                                                <button onClick={() => handleRejectRequest(req.id)} className="px-3 py-1 bg-red-50 text-red-600 rounded hover:bg-red-100 font-medium transition">Reject</button>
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
            {showReturnModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in">
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowReturnModal(false)} />
                    <div className="relative bg-white dark:bg-slate-900 rounded-xl w-full max-w-md shadow-2xl p-6 animate-zoom-in">
                        <div className="flex items-start gap-4 mb-4">
                            <div className="bg-amber-100 text-amber-600 rounded-full p-3">
                                <i className="fa-solid fa-triangle-exclamation text-xl"></i>
                            </div>
                            <div>
                                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Return to Tutor</h3>
                                <p className="text-sm text-slate-500">
                                    This result will be returned to the tutor with your feedback.
                                    {returnTier === 'exams' && ' (Returned from Exams Office)'}
                                </p>
                            </div>
                        </div>
                        <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Reason for Return</label>
                        <textarea
                            className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none text-sm min-h-[100px]"
                            placeholder="E.g., Scores don't match the marking scheme..."
                            value={returnReason}
                            onChange={e => setReturnReason(e.target.value)}
                            autoFocus
                        />
                        <div className="flex gap-3 mt-6 justify-end">
                            <button onClick={() => setShowReturnModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-300 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition">
                                Cancel
                            </button>
                            <button
                                onClick={confirmReturn}
                                disabled={!returnReason.trim()}
                                className="px-4 py-2 bg-amber-600 text-white font-bold rounded-lg hover:bg-amber-700 transition disabled:opacity-50 shadow-sm flex items-center gap-2"
                            >
                                Confirm Return <i className="fa-solid fa-paper-plane text-xs"></i>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* PUBLISH CONFIRMATION MODAL */}
            {showPublishModal && publishTarget && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in">
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowPublishModal(false)} />
                    <div className="relative bg-white dark:bg-slate-900 rounded-xl w-full max-w-md shadow-2xl p-6 animate-zoom-in">
                        <div className="flex items-start gap-4 mb-5">
                            <div className="bg-brand-100 dark:bg-brand-900/50 text-brand-600 dark:text-brand-400 rounded-full p-3 shrink-0">
                                <i className="fa-solid fa-globe text-xl"></i>
                            </div>
                            <div>
                                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                                    {publishTarget === 'all' ? 'Publish All Board-Approved Results?' : 'Publish Result?'}
                                </h3>
                                <p className="text-sm text-slate-500 mt-1">
                                    {publishTarget === 'all'
                                        ? `This will publish ${boardApproved.length} result(s). Students will immediately see their final grades.`
                                        : `Students will immediately see their grade for ${(publishTarget as AcademicResult).courseCode}.`
                                    }
                                </p>
                            </div>
                        </div>
                        <div className="flex gap-3 justify-end">
                            <button onClick={() => setShowPublishModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-300 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition">
                                Cancel
                            </button>
                            <button onClick={confirmPublish} className="px-5 py-2 bg-brand-600 text-white font-bold rounded-lg hover:bg-brand-700 transition shadow-sm flex items-center gap-2">
                                <i className="fa-solid fa-globe"></i>
                                {publishTarget === 'all' ? 'Publish All' : 'Confirm Publish'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Approvals;
