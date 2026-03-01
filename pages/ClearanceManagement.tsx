
import React, { useState, useEffect } from 'react';
import { ClearanceRecord, ClearanceItem, ClearanceOffice, ClearanceItemStatus, UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { Navigate } from 'react-router-dom';
import {
    getStudentsClearanceStatus,
    initiateClearance,
    updateClearanceItem,
    searchStudents,
} from '../services/firebaseService';

const OFFICE_LABELS: Record<ClearanceOffice, string> = {
    FINANCE: 'Finance',
    LIBRARY: 'Library',
    REGISTRAR: 'Registrar',
    HOD: 'Head of Dept',
    HOSTEL: 'Hostel',
};

const OFFICE_ICONS: Record<ClearanceOffice, string> = {
    FINANCE: 'fa-solid fa-sack-dollar',
    LIBRARY: 'fa-solid fa-book',
    REGISTRAR: 'fa-solid fa-clipboard-list',
    HOD: 'fa-solid fa-user-tie',
    HOSTEL: 'fa-solid fa-building',
};

const STATUS_STYLES: Record<ClearanceItemStatus, string> = {
    PENDING: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
    CLEARED: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
    BLOCKED: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
};

const ClearanceManagement: React.FC = () => {
    const { user } = useAuth();
    const { showToast } = useToast();
    const [records, setRecords] = useState<ClearanceRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [processing, setProcessing] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [filterCleared, setFilterCleared] = useState<'ALL' | 'CLEARED' | 'PENDING'>('ALL');

    // Initiate clearance panel
    const [showInitiateModal, setShowInitiateModal] = useState(false);
    const [initiateSearch, setInitiateSearch] = useState('');
    const [initiateResults, setInitiateResults] = useState<any[]>([]);
    const [initiateSearching, setInitiateSearching] = useState(false);

    // Update item panel
    const [updateModal, setUpdateModal] = useState<{ record: ClearanceRecord; item: ClearanceItem } | null>(null);
    const [updateStatus, setUpdateStatus] = useState<ClearanceItemStatus>('CLEARED');
    const [updateNotes, setUpdateNotes] = useState('');

    const isAdmin = user?.role === UserRole.ADMIN;
    const isHOD = user?.role === UserRole.HOD;

    if (!isAdmin && !isHOD && user?.role !== UserRole.REGISTRAR) {
        return <Navigate to="/" replace />;
    }

    useEffect(() => {
        loadRecords();
    }, []);

    const loadRecords = async () => {
        setLoading(true); setLoadError(null);
        try {
            const data = await getStudentsClearanceStatus();
            setRecords(data);
        } catch (e) {
            console.error('Failed to load clearance records:', e);
            setLoadError('Failed to load clearance records. Please refresh the page.');
        } finally {
            setLoading(false);
        }
    };

    const handleInitiateSearch = async () => {
        if (!initiateSearch.trim()) return;
        setInitiateSearching(true);
        try {
            const results = await searchStudents(initiateSearch.trim());
            setInitiateResults(results);
        } catch (e) {
            console.error('Search failed:', e);
            showToast('Search failed. Please try again.', 'error');
        } finally {
            setInitiateSearching(false);
        }
    };

    const handleInitiateClearance = async (student: any) => {
        if (!user) return;
        setProcessing(true);
        try {
            await initiateClearance(student.id, student.name, user.id);
            setShowInitiateModal(false);
            setInitiateSearch('');
            setInitiateResults([]);
            await loadRecords();
        } catch (e) {
            console.error('Failed to initiate clearance:', e);
            showToast('Failed to initiate clearance. Please try again.', 'error');
        } finally {
            setProcessing(false);
        }
    };

    const openUpdateModal = (record: ClearanceRecord, item: ClearanceItem) => {
        setUpdateModal({ record, item });
        setUpdateStatus(item.status === 'CLEARED' ? 'PENDING' : 'CLEARED');
        setUpdateNotes('');
    };

    const handleUpdateItem = async () => {
        if (!updateModal || !user) return;
        setProcessing(true);
        try {
            await updateClearanceItem(
                updateModal.record.studentId,
                updateModal.item.office,
                updateStatus,
                user.id,
                user.name,
                updateNotes || undefined
            );
            setUpdateModal(null);
            await loadRecords();
        } catch (e: unknown) {
            console.error('Failed to update clearance item:', e);
            showToast(e.message || 'Failed to update. Please try again.', 'error');
        } finally {
            setProcessing(false);
        }
    };

    const filteredRecords = records.filter(r => {
        const nameMatch = (r.studentName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
            r.studentId.toLowerCase().includes(searchTerm.toLowerCase());
        const statusMatch = filterCleared === 'ALL' ||
            (filterCleared === 'CLEARED' && r.isFullyCleared) ||
            (filterCleared === 'PENDING' && !r.isFullyCleared);
        return nameMatch && statusMatch;
    });

    return (
        <div className="space-y-6">
            {loadError && (
                <div className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 text-sm">
                    <i className="fa-solid fa-triangle-exclamation mr-2"></i>{loadError}
                </div>
            )}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Clearance Management</h1>
                    <p className="text-slate-500">Manage student clearance status across all offices.</p>
                </div>
                {(isAdmin || isHOD) && (
                    <button
                        onClick={() => setShowInitiateModal(true)}
                        className="px-4 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 transition shadow-sm flex items-center gap-2"
                    >
                        <i className="fa-solid fa-plus"></i>
                        Initiate Clearance
                    </button>
                )}
            </div>

            {/* Stats */}
            <div className="grid grid-cols-3 gap-4">
                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700 p-4 text-center">
                    <p className="text-3xl font-black text-slate-900 dark:text-white">{records.length}</p>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mt-1">Total</p>
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700 p-4 text-center">
                    <p className="text-3xl font-black text-emerald-600">{records.filter(r => r.isFullyCleared).length}</p>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mt-1">Fully Cleared</p>
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700 p-4 text-center">
                    <p className="text-3xl font-black text-amber-500">{records.filter(r => !r.isFullyCleared).length}</p>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mt-1">Pending</p>
                </div>
            </div>

            {/* Filters */}
            <div className="flex flex-col md:flex-row gap-3">
                <div className="relative flex-1">
                    <i className="fa-solid fa-magnifying-glass absolute left-3 top-3 text-slate-400 text-sm"></i>
                    <input
                        type="text"
                        placeholder="Search by name or ID..."
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                </div>
                <div className="flex gap-2">
                    {(['ALL', 'CLEARED', 'PENDING'] as const).map(f => (
                        <button
                            key={f}
                            onClick={() => setFilterCleared(f)}
                            className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
                                filterCleared === f
                                    ? 'bg-brand-600 text-white'
                                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50'
                            }`}
                        >
                            {f}
                        </button>
                    ))}
                </div>
            </div>

            {/* Records */}
            {loading ? (
                <div className="p-12 text-center text-slate-500">
                    <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-3 text-brand-600"></i>
                    <p>Loading clearance records...</p>
                </div>
            ) : filteredRecords.length === 0 ? (
                <div className="bg-white dark:bg-slate-800 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-16 text-center">
                    <i className="fa-solid fa-clipboard-check text-5xl text-slate-300 mb-4"></i>
                    <p className="text-slate-500">No clearance records found.</p>
                </div>
            ) : (
                <div className="space-y-4">
                    {filteredRecords.map(record => (
                        <div key={record.id} className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
                            <div className="px-6 py-4 flex items-center justify-between border-b border-slate-100 dark:border-slate-700">
                                <div>
                                    <p className="font-bold text-slate-900 dark:text-white">{record.studentName || record.studentId}</p>
                                    <p className="text-sm text-slate-500 font-mono">{record.studentId}</p>
                                </div>
                                <span className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide ${
                                    record.isFullyCleared
                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                                        : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
                                }`}>
                                    {record.isFullyCleared ? 'Fully Cleared' : 'Pending'}
                                </span>
                            </div>
                            <div className="p-4 grid grid-cols-2 md:grid-cols-5 gap-3">
                                {record.items.map(item => (
                                    <div
                                        key={item.office}
                                        className="flex flex-col items-center p-3 rounded-lg bg-slate-50 dark:bg-slate-900/40 border border-slate-100 dark:border-slate-700 gap-2"
                                    >
                                        <i className={`${OFFICE_ICONS[item.office]} text-lg text-slate-500`}></i>
                                        <span className="text-xs font-bold text-slate-700 dark:text-slate-300 text-center">{OFFICE_LABELS[item.office]}</span>
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wide ${STATUS_STYLES[item.status]}`}>
                                            {item.status}
                                        </span>
                                        <button
                                            onClick={() => openUpdateModal(record, item)}
                                            className="text-[10px] text-brand-600 hover:text-brand-800 font-bold"
                                        >
                                            Update
                                        </button>
                                    </div>
                                ))}
                            </div>
                            {record.items.some(i => i.notes) && (
                                <div className="px-6 pb-4 space-y-1">
                                    {record.items.filter(i => i.notes).map(i => (
                                        <p key={i.office} className="text-xs text-slate-500">
                                            <span className="font-bold">{OFFICE_LABELS[i.office]}:</span> {i.notes}
                                        </p>
                                    ))}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {/* Initiate Clearance Modal */}
            {showInitiateModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowInitiateModal(false)} />
                    <div className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Initiate Clearance</h3>
                            <button onClick={() => setShowInitiateModal(false)} className="text-slate-400 hover:text-slate-600">
                                <i className="fa-solid fa-xmark text-xl"></i>
                            </button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    placeholder="Search student by name or ID..."
                                    value={initiateSearch}
                                    onChange={e => setInitiateSearch(e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && handleInitiateSearch()}
                                    className="flex-1 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                                />
                                <button
                                    onClick={handleInitiateSearch}
                                    disabled={initiateSearching}
                                    className="px-4 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 transition disabled:opacity-50"
                                >
                                    {initiateSearching ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-search"></i>}
                                </button>
                            </div>
                            {initiateResults.length > 0 && (
                                <div className="space-y-2 max-h-60 overflow-y-auto">
                                    {initiateResults.map(student => (
                                        <div
                                            key={student.id}
                                            className="flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700"
                                        >
                                            <div>
                                                <p className="font-medium text-slate-900 dark:text-white text-sm">{student.name}</p>
                                                <p className="text-xs text-slate-500 font-mono">{student.id}</p>
                                            </div>
                                            <button
                                                onClick={() => handleInitiateClearance(student)}
                                                disabled={processing}
                                                className="px-3 py-1 bg-brand-600 text-white rounded text-xs font-bold hover:bg-brand-700 transition disabled:opacity-50"
                                            >
                                                {processing ? <i className="fa-solid fa-spinner fa-spin"></i> : 'Initiate'}
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {initiateResults.length === 0 && initiateSearch && !initiateSearching && (
                                <p className="text-sm text-slate-500 text-center py-2">No students found.</p>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Update Clearance Item Modal */}
            {updateModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setUpdateModal(null)} />
                    <div className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                                Update — {OFFICE_LABELS[updateModal.item.office]}
                            </h3>
                            <button onClick={() => setUpdateModal(null)} className="text-slate-400 hover:text-slate-600">
                                <i className="fa-solid fa-xmark text-xl"></i>
                            </button>
                        </div>
                        <div className="p-6 space-y-4">
                            <p className="text-sm text-slate-500">
                                Student: <span className="font-bold text-slate-900 dark:text-white">{updateModal.record.studentName}</span>
                            </p>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Status</label>
                                <div className="grid grid-cols-3 gap-2">
                                    {(['CLEARED', 'PENDING', 'BLOCKED'] as ClearanceItemStatus[]).map(s => (
                                        <button
                                            key={s}
                                            onClick={() => setUpdateStatus(s)}
                                            className={`py-2 rounded-lg text-xs font-bold uppercase tracking-wide transition ${
                                                updateStatus === s
                                                    ? s === 'CLEARED' ? 'bg-emerald-600 text-white'
                                                        : s === 'BLOCKED' ? 'bg-red-600 text-white'
                                                        : 'bg-amber-500 text-white'
                                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                            }`}
                                        >
                                            {s}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Notes (optional)</label>
                                <textarea
                                    value={updateNotes}
                                    onChange={e => setUpdateNotes(e.target.value)}
                                    rows={2}
                                    placeholder="E.g. Library books returned..."
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                                />
                            </div>
                            <div className="flex gap-3">
                                <button onClick={() => setUpdateModal(null)} className="flex-1 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-lg text-sm font-medium">
                                    Cancel
                                </button>
                                <button
                                    onClick={handleUpdateItem}
                                    disabled={processing}
                                    className="flex-1 py-2 bg-brand-600 text-white rounded-lg text-sm font-bold hover:bg-brand-700 transition disabled:opacity-50 flex items-center justify-center gap-2"
                                >
                                    {processing && <i className="fa-solid fa-spinner fa-spin"></i>}
                                    Save
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ClearanceManagement;
