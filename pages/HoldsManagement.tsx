import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';
import type { Hold, HoldType, HoldBlockedAction, Student } from '../types';
import { Navigate } from 'react-router-dom';
import { getActiveHolds, placeHold, liftHold, searchStudents } from '../services/dataService';
import { applyDebarmentHolds, type DebarmentResponse } from '../services/api/automationService';
import { useToast } from '../components/Toast';
import { PageHeader, Badge, Button, Card, Modal, EmptyState } from '../components/ui';

const HOLD_TYPE_LABELS: Record<HoldType, string> = {
    FINANCE: 'Finance',
    ACADEMIC: 'Academic',
    DISCIPLINARY: 'Disciplinary',
    LIBRARY: 'Library',
    OTHER: 'Other',
};

const HOLD_TYPE_COLORS: Record<HoldType, string> = {
    FINANCE: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
    ACADEMIC: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
    DISCIPLINARY: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
    LIBRARY: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400',
    OTHER: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-400',
};

type StudentSearchResult = Pick<Student, 'id' | 'name' | 'email'> & { studentId?: string };

const HoldsManagement: React.FC = () => {
    const { user } = useAuth();
    const { showToast } = useToast();

    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<StudentSearchResult[]>([]);
    const [searching, setSearching] = useState(false);

    const [selectedStudent, setSelectedStudent] = useState<StudentSearchResult | null>(null);
    const [holds, setHolds] = useState<Hold[]>([]);
    const [loadingHolds, setLoadingHolds] = useState(false);

    // Place hold form
    const [showPlaceModal, setShowPlaceModal] = useState(false);
    const [holdType, setHoldType] = useState<HoldType>('FINANCE');
    const [holdReason, setHoldReason] = useState('');
    const [holdBlockedActions, setHoldBlockedActions] = useState<HoldBlockedAction[]>(['REGISTRATION', 'TRANSCRIPT']);
    const [holdCourseCode, setHoldCourseCode] = useState('');
    const [placing, setPlacing] = useState(false);

    // Auto-debarment automation state
    const [debarmentPreview, setDebarmentPreview] = useState<DebarmentResponse | null>(null);
    const [debarmentBusy, setDebarmentBusy] = useState(false);
    const [debarmentResult, setDebarmentResult] = useState<DebarmentResponse | null>(null);

    if (user?.role !== UserRole.ADMIN && user?.role !== UserRole.HOD) {
        return <Navigate to="/" replace />;
    }

    const runDebarmentPreview = async () => {
        setDebarmentBusy(true);
        setDebarmentResult(null);
        try {
            const r = await applyDebarmentHolds({ dryRun: true });
            setDebarmentPreview(r);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'Preview failed.', 'error');
        } finally {
            setDebarmentBusy(false);
        }
    };

    const commitDebarment = async () => {
        setDebarmentBusy(true);
        try {
            const r = await applyDebarmentHolds({ dryRun: false });
            setDebarmentResult(r);
            setDebarmentPreview(null);
            showToast(`Placed ${(r.placed ?? []).length} ACADEMIC hold(s).`, 'success');
            if (selectedStudent) {
                const updated = await getActiveHolds(selectedStudent.id);
                setHolds(updated);
            }
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'Apply failed.', 'error');
        } finally {
            setDebarmentBusy(false);
        }
    };

    const handleSearch = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!searchQuery.trim()) return;
        setSearching(true);
        try {
            const results = await searchStudents(searchQuery.trim());
            setSearchResults(results.slice(0, 10) as StudentSearchResult[]);
        } catch {
            showToast('Search failed.', 'error');
        } finally {
            setSearching(false);
        }
    };

    const selectStudent = async (student: StudentSearchResult) => {
        setSelectedStudent(student);
        setSearchResults([]);
        setSearchQuery('');
        setLoadingHolds(true);
        try {
            const active = await getActiveHolds(student.id);
            setHolds(active);
        } catch {
            showToast('Failed to load holds.', 'error');
        } finally {
            setLoadingHolds(false);
        }
    };

    const handleLift = async (hold: Hold) => {
        if (!confirm(`Lift the ${HOLD_TYPE_LABELS[hold.type]} hold for "${selectedStudent?.name}"?`)) return;
        try {
            await liftHold(hold.id, user!.id, user!.name);
            showToast('Hold lifted successfully.');
            setHolds(prev => prev.filter(h => h.id !== hold.id));
        } catch {
            showToast('Failed to lift hold.', 'error');
        }
    };

    const toggleBlockedAction = (action: HoldBlockedAction) => {
        setHoldBlockedActions(prev =>
            prev.includes(action) ? prev.filter(a => a !== action) : [...prev, action]
        );
    };

    const handlePlaceHold = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedStudent || !holdReason.trim() || holdBlockedActions.length === 0) return;
        setPlacing(true);
        try {
            await placeHold(
                selectedStudent.id,
                holdType,
                holdReason.trim(),
                holdBlockedActions,
                user!.id,
                user!.name,
                selectedStudent.name,
                holdBlockedActions.includes('RESULT') && holdCourseCode.trim() ? holdCourseCode.trim() : undefined
            );
            showToast('Hold placed successfully.');
            setShowPlaceModal(false);
            setHoldReason('');
            setHoldCourseCode('');
            // Reload holds
            const updated = await getActiveHolds(selectedStudent.id);
            setHolds(updated);
        } catch {
            showToast('Failed to place hold.', 'error');
        } finally {
            setPlacing(false);
        }
    };

    const formatTimestamp = (ts: unknown): string => {
        if (!ts) return '—';
        try {
            const d = (ts as { toDate?: () => Date }).toDate
                ? (ts as { toDate: () => Date }).toDate()
                : new Date(ts as string | number);
            return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        } catch { return '—'; }
    };

    return (
        <div className="space-y-5 pb-20">
            {/* Header */}
            <PageHeader
                title="Holds Management"
                subtitle="Search for a student to view, place, or lift holds."
                icon="fa-solid fa-lock"
            />

            {/* Auto-Debarment (A2 — opt-in bulk action) */}
            <Card variant="panel">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div>
                        <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <i className="fa-solid fa-robot text-brand-500" />
                            Apply Debarment Holds
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            Scans clinical attendance and places an ACADEMIC hold on every student
                            whose absences meet or exceed the configured threshold. Idempotent — re-runs
                            skip students who already have an active ACADEMIC hold.
                        </p>
                    </div>
                    <div className="flex gap-2">
                        <Button variant="secondary" onClick={runDebarmentPreview} loading={debarmentBusy && !debarmentPreview}>
                            Preview
                        </Button>
                        <Button
                            variant="danger"
                            onClick={commitDebarment}
                            loading={debarmentBusy && !!debarmentPreview}
                            disabled={!debarmentPreview || debarmentPreview.placeCount === 0}
                        >
                            Apply ({debarmentPreview?.placeCount ?? 0})
                        </Button>
                    </div>
                </div>
                {debarmentPreview && (
                    <div className="mt-3 text-xs text-slate-600 dark:text-slate-300 border-t pt-3">
                        Threshold: <span className="font-mono">{debarmentPreview.threshold}</span> · Eligible:{' '}
                        <span className="font-mono">{debarmentPreview.eligibleCount}</span> · To place:{' '}
                        <span className="font-mono">{debarmentPreview.placeCount}</span> · Already held:{' '}
                        <span className="font-mono">{debarmentPreview.skipCount}</span>
                    </div>
                )}
                {debarmentResult && (
                    <div className="mt-3 text-xs text-emerald-700 dark:text-emerald-400 border-t pt-3">
                        Placed {(debarmentResult.placed ?? []).length} hold(s). Audit log entry written.
                    </div>
                )}
            </Card>

            {/* Student Search */}
            <Card variant="panel">
                <form onSubmit={handleSearch} className="flex gap-3">
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Search by name, student ID, or email…"
                        className="flex-1 px-4 py-2.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/20 text-sm"
                    />
                    <Button type="submit" loading={searching} icon="fa-solid fa-search">
                        Search
                    </Button>
                </form>

                {/* Search Results Dropdown */}
                {searchResults.length > 0 && (
                    <div className="mt-2 border border-[#bec9c5] dark:border-slate-700 rounded-2xl overflow-hidden shadow-soft-lg">
                        {searchResults.map(s => (
                            <button
                                key={s.id}
                                onClick={() => selectStudent(s)}
                                className="w-full text-left px-5 py-3.5 hover:bg-brand-50 dark:hover:bg-slate-700 transition flex items-center justify-between border-b border-[#bec9c5]/60 dark:border-slate-700 last:border-0"
                            >
                                <div>
                                    <p className="font-medium text-slate-900 dark:text-white text-sm">{s.name}</p>
                                    <p className="text-xs text-slate-500">{s.studentId || s.id} · {s.email}</p>
                                </div>
                                <i className="fa-solid fa-chevron-right text-slate-400 text-xs"></i>
                            </button>
                        ))}
                    </div>
                )}
            </Card>

            {/* Selected Student Holds Panel */}
            {selectedStudent && (
                <Card
                    padding="none"
                    variant="panel"
                    header={
                        <div className="flex items-center justify-between">
                            <div>
                                <h3 className="text-lg font-bold text-slate-900 dark:text-white">{selectedStudent.name}</h3>
                                <p className="text-xs text-slate-500">{selectedStudent.studentId || selectedStudent.id} · {selectedStudent.email}</p>
                            </div>
                            <Button
                                icon="fa-solid fa-lock"
                                onClick={() => setShowPlaceModal(true)}
                                className="bg-amber-500 hover:bg-amber-600 focus:ring-amber-500 border-transparent text-white"
                            >
                                Place Hold
                            </Button>
                        </div>
                    }
                >
                    {loadingHolds ? (
                        <div className="p-10 text-center text-slate-400 text-sm">
                            <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-3 block"></i>Loading holds…
                        </div>
                    ) : holds.length === 0 ? (
                        <EmptyState
                            icon="fa-solid fa-lock-open"
                            title="No active holds"
                            description="No active holds on this student."
                        />
                    ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-700">
                            {holds.map(hold => (
                                <div key={hold.id} className="p-5 flex items-start justify-between gap-4">
                                    <div className="flex-1 space-y-1">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <Badge variant={
                                                hold.type === 'FINANCE' ? 'warning' :
                                                hold.type === 'ACADEMIC' ? 'info' :
                                                hold.type === 'DISCIPLINARY' ? 'danger' :
                                                hold.type === 'LIBRARY' ? 'default' : 'neutral'
                                            }>
                                                {HOLD_TYPE_LABELS[hold.type]}
                                            </Badge>
                                            {hold.blockedActions.map(a => (
                                                <Badge key={a} variant="neutral" size="sm">{a}</Badge>
                                            ))}
                                        </div>
                                        <p className="text-sm text-slate-700 dark:text-slate-300">{hold.reason}</p>
                                        <p className="text-xs text-slate-400">
                                            Placed by {hold.placedByName || hold.placedBy} on {formatTimestamp(hold.placedAt)}
                                        </p>
                                    </div>
                                    <Button
                                        variant="primary"
                                        size="sm"
                                        icon="fa-solid fa-lock-open"
                                        onClick={() => handleLift(hold)}
                                        className="bg-emerald-600 hover:bg-emerald-700 focus:ring-emerald-500 shrink-0"
                                    >
                                        Lift
                                    </Button>
                                </div>
                            ))}
                        </div>
                    )}
                </Card>
            )}

            {/* Place Hold Modal */}
            <Modal
                isOpen={showPlaceModal && !!selectedStudent}
                onClose={() => !placing && setShowPlaceModal(false)}
                title="Place Hold"
                size="md"
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setShowPlaceModal(false)} disabled={placing}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            form="placeHoldForm"
                            loading={placing}
                            icon="fa-solid fa-lock"
                            disabled={placing || holdBlockedActions.length === 0}
                            className="bg-amber-500 hover:bg-amber-600 focus:ring-amber-500 border-transparent"
                        >
                            Place Hold
                        </Button>
                    </>
                }
            >
                {selectedStudent && (
                    <>
                        <p className="text-sm text-slate-500 mb-5">Student: <span className="font-medium text-slate-700 dark:text-slate-300">{selectedStudent.name}</span></p>
                        <form id="placeHoldForm" onSubmit={handlePlaceHold} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Hold Type</label>
                                <select
                                    value={holdType}
                                    onChange={e => setHoldType(e.target.value as HoldType)}
                                    className="w-full px-4 py-2.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                                >
                                    {(Object.keys(HOLD_TYPE_LABELS) as HoldType[]).map(t => (
                                        <option key={t} value={t}>{HOLD_TYPE_LABELS[t]}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Reason</label>
                                <textarea
                                    value={holdReason}
                                    onChange={e => setHoldReason(e.target.value)}
                                    placeholder="Describe the reason for this hold…"
                                    rows={3}
                                    required
                                    className="w-full px-4 py-2.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/20 resize-none"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Blocked Actions</label>
                                <div className="flex flex-wrap gap-2">
                                    {(['REGISTRATION', 'TRANSCRIPT', 'GRADUATION', 'RESULT', 'ALL'] as HoldBlockedAction[]).map(action => (
                                        <Button
                                            key={action}
                                            type="button"
                                            size="sm"
                                            variant={holdBlockedActions.includes(action) ? 'primary' : 'outline'}
                                            onClick={() => toggleBlockedAction(action)}
                                            className={holdBlockedActions.includes(action) ? 'bg-amber-500 hover:bg-amber-600 focus:ring-amber-500 border-amber-500' : ''}
                                        >
                                            {action}
                                        </Button>
                                    ))}
                                </div>
                                {holdBlockedActions.length === 0 && (
                                    <p className="text-xs text-red-500 mt-1">Select at least one blocked action.</p>
                                )}
                                {holdBlockedActions.includes('RESULT') && (
                                    <div className="mt-3">
                                        <label className="block text-xs font-medium text-slate-500 mb-1">Course Code (optional — leave blank to hold all results)</label>
                                        <input
                                            value={holdCourseCode}
                                            onChange={e => setHoldCourseCode(e.target.value.toUpperCase())}
                                            placeholder="e.g. NSG 101"
                                            className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 text-slate-900 dark:text-white text-sm font-mono"
                                        />
                                    </div>
                                )}
                            </div>
                        </form>
                    </>
                )}
            </Modal>
        </div>
    );
};

export default HoldsManagement;
