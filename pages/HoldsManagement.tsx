import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';
import type { Hold, HoldType, HoldBlockedAction, Student } from '../types';
import { Navigate } from 'react-router-dom';
import { getActiveHolds, placeHold, liftHold, searchStudents } from '../services/firebaseService';
import { useToast } from '../components/Toast';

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

    if (user?.role !== UserRole.ADMIN && user?.role !== UserRole.REGISTRAR && user?.role !== UserRole.HOD) {
        return <Navigate to="/" replace />;
    }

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
        <div className="space-y-6 pb-20">
            {/* Header */}
            <div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Holds Management</h1>
                <p className="text-slate-500 text-sm">Search for a student to view, place, or lift holds.</p>
            </div>

            {/* Student Search */}
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-6">
                <form onSubmit={handleSearch} className="flex gap-3">
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Search by name, student ID, or email…"
                        className="flex-1 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500 text-sm"
                    />
                    <button
                        type="submit"
                        disabled={searching}
                        className="px-5 py-2.5 bg-brand-600 text-white rounded-lg hover:bg-brand-700 transition font-medium text-sm flex items-center gap-2 disabled:opacity-60"
                    >
                        {searching ? <i className="fa-solid fa-circle-notch fa-spin"></i> : <i className="fa-solid fa-search"></i>}
                        Search
                    </button>
                </form>

                {/* Search Results Dropdown */}
                {searchResults.length > 0 && (
                    <div className="mt-2 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-lg">
                        {searchResults.map(s => (
                            <button
                                key={s.id}
                                onClick={() => selectStudent(s)}
                                className="w-full text-left px-5 py-3.5 hover:bg-brand-50 dark:hover:bg-slate-700 transition flex items-center justify-between border-b border-slate-100 dark:border-slate-700 last:border-0"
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
            </div>

            {/* Selected Student Holds Panel */}
            {selectedStudent && (
                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
                    <div className="p-6 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
                        <div>
                            <h3 className="text-lg font-bold text-slate-900 dark:text-white">{selectedStudent.name}</h3>
                            <p className="text-xs text-slate-500">{selectedStudent.studentId || selectedStudent.id} · {selectedStudent.email}</p>
                        </div>
                        <button
                            onClick={() => setShowPlaceModal(true)}
                            className="px-4 py-2 bg-amber-500 text-white rounded-lg hover:bg-amber-600 transition text-sm font-bold flex items-center gap-2"
                        >
                            <i className="fa-solid fa-lock"></i> Place Hold
                        </button>
                    </div>

                    {loadingHolds ? (
                        <div className="p-10 text-center text-slate-400 text-sm">
                            <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-3 block"></i>Loading holds…
                        </div>
                    ) : holds.length === 0 ? (
                        <div className="p-10 text-center text-slate-400 text-sm">
                            <i className="fa-solid fa-lock-open text-3xl mb-3 block opacity-30"></i>
                            No active holds on this student.
                        </div>
                    ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-700">
                            {holds.map(hold => (
                                <div key={hold.id} className="p-5 flex items-start justify-between gap-4">
                                    <div className="flex-1 space-y-1">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${HOLD_TYPE_COLORS[hold.type]}`}>
                                                {HOLD_TYPE_LABELS[hold.type]}
                                            </span>
                                            {hold.blockedActions.map(a => (
                                                <span key={a} className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-400">
                                                    {a}
                                                </span>
                                            ))}
                                        </div>
                                        <p className="text-sm text-slate-700 dark:text-slate-300">{hold.reason}</p>
                                        <p className="text-xs text-slate-400">
                                            Placed by {hold.placedByName || hold.placedBy} on {formatTimestamp(hold.placedAt)}
                                        </p>
                                    </div>
                                    <button
                                        onClick={() => handleLift(hold)}
                                        className="px-3 py-1.5 text-xs rounded-lg bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white transition font-bold flex items-center gap-1.5 shrink-0"
                                    >
                                        <i className="fa-solid fa-lock-open"></i> Lift
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Place Hold Modal */}
            {showPlaceModal && selectedStudent && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => !placing && setShowPlaceModal(false)} />
                    <div className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md shadow-2xl p-6">
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Place Hold</h3>
                        <p className="text-sm text-slate-500 mb-5">Student: <span className="font-medium text-slate-700 dark:text-slate-300">{selectedStudent.name}</span></p>
                        <form onSubmit={handlePlaceHold} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Hold Type</label>
                                <select
                                    value={holdType}
                                    onChange={e => setHoldType(e.target.value as HoldType)}
                                    className="w-full px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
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
                                    className="w-full px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Blocked Actions</label>
                                <div className="flex flex-wrap gap-2">
                                    {(['REGISTRATION', 'TRANSCRIPT', 'GRADUATION', 'RESULT', 'ALL'] as HoldBlockedAction[]).map(action => (
                                        <button
                                            key={action}
                                            type="button"
                                            onClick={() => toggleBlockedAction(action)}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${holdBlockedActions.includes(action) ? 'bg-amber-500 text-white border-amber-500' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                                        >
                                            {action}
                                        </button>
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
                                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm font-mono"
                                        />
                                    </div>
                                )}
                            </div>
                            <div className="flex gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowPlaceModal(false)}
                                    disabled={placing}
                                    className="flex-1 py-2.5 text-slate-500 font-medium hover:text-slate-700 transition disabled:opacity-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={placing || holdBlockedActions.length === 0}
                                    className="flex-[2] py-2.5 bg-amber-500 text-white rounded-xl font-bold hover:bg-amber-600 transition disabled:opacity-60 flex items-center justify-center gap-2"
                                >
                                    {placing ? <i className="fa-solid fa-circle-notch fa-spin"></i> : <i className="fa-solid fa-lock"></i>}
                                    Place Hold
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default HoldsManagement;
