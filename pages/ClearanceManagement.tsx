
import React, { useState, useEffect, useCallback } from 'react';
import { ClearanceRecord, ClearanceItem, ClearanceOffice, ClearanceItemStatus, UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { Navigate } from 'react-router-dom';
import {
    initiateClearance,
    updateClearanceItem,
    searchStudents,
    getStudentsClearanceStatus,
} from '../services/dataService';
import { PageHeader, Badge, Button, Card, Modal, Tabs, EmptyState } from '../components/ui';
import Confetti from '../components/Confetti';
import {
    bulkInitiateClearance,
    type BulkClearanceResponse,
} from '../services/api/automationService';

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

    // Confetti celebration
    const [showConfetti, setShowConfetti] = useState(false);
    const handleConfettiDone = useCallback(() => setShowConfetti(false), []);

    const isAdmin = user?.role === UserRole.ADMIN;
    const isHOD = user?.role === UserRole.HOD;

    // PR 5 / B2 — bulk auto-initiation
    const [bulkPreview, setBulkPreview] = useState<BulkClearanceResponse | null>(null);
    const [bulkResult, setBulkResult] = useState<BulkClearanceResponse | null>(null);
    const [bulkBusy, setBulkBusy] = useState(false);

    const runBulkPreview = async () => {
        setBulkBusy(true);
        setBulkResult(null);
        try {
            const r = await bulkInitiateClearance({ dryRun: true });
            setBulkPreview(r);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'Preview failed.', 'error');
        } finally {
            setBulkBusy(false);
        }
    };

    const commitBulk = async () => {
        setBulkBusy(true);
        try {
            const r = await bulkInitiateClearance({ dryRun: false });
            setBulkResult(r);
            setBulkPreview(null);
            showToast(`Initiated clearance for ${(r.initiated ?? []).length} student(s).`, 'success');
            await loadRecords();
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'Commit failed.', 'error');
        } finally {
            setBulkBusy(false);
        }
    };

    if (!isAdmin && !isHOD) {
        return <Navigate to="/" replace />;
    }

    useEffect(() => {
        loadRecords();
    }, []);

    const loadRecords = async () => {
        setLoading(true); setLoadError(null);
        try {
            const data = await getStudentsClearanceStatus();
            setRecords(data as unknown as ClearanceRecord[]);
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
            // Celebrate when student is newly fully cleared
            if (updateStatus === 'CLEARED') {
                const refreshed = await getStudentsClearanceStatus();
                const rec = refreshed.find(r => r.studentId === updateModal.record.studentId);
                if (rec?.isFullyCleared) setShowConfetti(true);
            }
        } catch (e: unknown) {
            console.error('Failed to update clearance item:', e);
            showToast(e instanceof Error ? e.message : 'Failed to update. Please try again.', 'error');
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
            <Confetti active={showConfetti} onComplete={handleConfettiDone} />
            {loadError && (
                <div className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 text-sm">
                    <i className="fa-solid fa-triangle-exclamation mr-2"></i>{loadError}
                </div>
            )}
            <PageHeader
                title="Clearance Management"
                subtitle="Manage student clearance status across all offices."
                icon="fa-solid fa-clipboard-check"
                actions={
                    (isAdmin || isHOD) ? (
                        <div className="flex gap-2">
                            <Button variant="secondary" icon="fa-solid fa-robot" onClick={runBulkPreview} loading={bulkBusy && !bulkPreview}>
                                Auto-Initiate Graduates
                            </Button>
                            <Button icon="fa-solid fa-plus" onClick={() => setShowInitiateModal(true)}>
                                Initiate Clearance
                            </Button>
                        </div>
                    ) : undefined
                }
            />

            {/* Bulk-clearance preview banner (PR 5 / B2) */}
            {(isAdmin || isHOD) && bulkPreview && !bulkResult && (
                <Card padding="md" className="border-l-4 border-brand-500">
                    <div className="flex items-center justify-between gap-4 flex-wrap">
                        <div className="text-sm text-slate-700 dark:text-slate-300">
                            <span className="font-semibold">Bulk-init preview:</span>{' '}
                            {bulkPreview.eligibleCount} graduating student(s) eligible · {bulkPreview.initiateCount} to initiate · {bulkPreview.skipCount} already initiated.
                        </div>
                        <div className="flex gap-2">
                            <Button variant="ghost" onClick={() => setBulkPreview(null)}>Cancel</Button>
                            <Button onClick={commitBulk} loading={bulkBusy} disabled={bulkPreview.initiateCount === 0}>
                                Initiate {bulkPreview.initiateCount}
                            </Button>
                        </div>
                    </div>
                </Card>
            )}
            {bulkResult && (
                <Card padding="md" className="border-l-4 border-emerald-500">
                    <p className="text-sm text-emerald-700 dark:text-emerald-400">
                        Initiated clearance for {(bulkResult.initiated ?? []).length} student(s). Audit log entry written.
                    </p>
                </Card>
            )}

            {/* Stats */}
            <div className="grid grid-cols-3 gap-4">
                <Card padding="sm" className="text-center">
                    <p className="text-3xl font-black text-slate-900 dark:text-white">{records.length}</p>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mt-1">Total</p>
                </Card>
                <Card padding="sm" className="text-center">
                    <p className="text-3xl font-black text-emerald-600">{records.filter(r => r.isFullyCleared).length}</p>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mt-1">Fully Cleared</p>
                </Card>
                <Card padding="sm" className="text-center">
                    <p className="text-3xl font-black text-amber-500">{records.filter(r => !r.isFullyCleared).length}</p>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mt-1">Pending</p>
                </Card>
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
                <Tabs
                    variant="pills"
                    tabs={[
                        { key: 'ALL', label: 'ALL' },
                        { key: 'CLEARED', label: 'CLEARED' },
                        { key: 'PENDING', label: 'PENDING' },
                    ]}
                    activeKey={filterCleared}
                    onChange={(key) => setFilterCleared(key as 'ALL' | 'CLEARED' | 'PENDING')}
                />
            </div>

            {/* Records */}
            {loading ? (
                <div className="p-12 text-center text-slate-500">
                    <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-3 text-brand-600"></i>
                    <p>Loading clearance records...</p>
                </div>
            ) : filteredRecords.length === 0 ? (
                <Card>
                    <EmptyState
                        icon="fa-solid fa-clipboard-check"
                        title="No clearance records found"
                    />
                </Card>
            ) : (
                <div className="space-y-4">
                    {filteredRecords.map(record => (
                        <Card key={record.id} padding="none" header={
                            <div className="flex items-center justify-between">
                                <div>
                                    <p className="font-bold text-slate-900 dark:text-white">{record.studentName || record.studentId}</p>
                                    <p className="text-sm text-slate-500 font-mono">{record.studentId}</p>
                                </div>
                                <Badge variant={record.isFullyCleared ? 'success' : 'warning'} size="md">
                                    {record.isFullyCleared ? 'Fully Cleared' : 'Pending'}
                                </Badge>
                            </div>
                        }>
                            <div className="p-4 grid grid-cols-2 md:grid-cols-5 gap-3">
                                {record.items.map(item => (
                                    <div
                                        key={item.office}
                                        className="flex flex-col items-center p-3 rounded-lg bg-slate-50 dark:bg-slate-900/40 border border-slate-100 dark:border-slate-700 gap-2"
                                    >
                                        <i className={`${OFFICE_ICONS[item.office]} text-lg text-slate-500`}></i>
                                        <span className="text-xs font-bold text-slate-700 dark:text-slate-300 text-center">{OFFICE_LABELS[item.office]}</span>
                                        <Badge variant={item.status === 'CLEARED' ? 'success' : item.status === 'BLOCKED' ? 'danger' : 'warning'} size="sm">
                                            {item.status}
                                        </Badge>
                                        <Button variant="ghost" size="sm" onClick={() => openUpdateModal(record, item)} className="text-[10px]">
                                            Update
                                        </Button>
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
                        </Card>
                    ))}
                </div>
            )}

            {/* Initiate Clearance Modal */}
            <Modal
                isOpen={showInitiateModal}
                onClose={() => setShowInitiateModal(false)}
                title="Initiate Clearance"
                size="md"
            >
                <div className="space-y-4">
                    <div className="flex gap-2">
                        <input
                            type="text"
                            placeholder="Search student by name or ID..."
                            value={initiateSearch}
                            onChange={e => setInitiateSearch(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && handleInitiateSearch()}
                            className="flex-1 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                        />
                        <Button
                            onClick={handleInitiateSearch}
                            loading={initiateSearching}
                            icon="fa-solid fa-search"
                        />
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
                                    <Button
                                        size="sm"
                                        onClick={() => handleInitiateClearance(student)}
                                        loading={processing}
                                    >
                                        Initiate
                                    </Button>
                                </div>
                            ))}
                        </div>
                    )}
                    {initiateResults.length === 0 && initiateSearch && !initiateSearching && (
                        <p className="text-sm text-slate-500 text-center py-2">No students found.</p>
                    )}
                </div>
            </Modal>

            {/* Update Clearance Item Modal */}
            <Modal
                isOpen={!!updateModal}
                onClose={() => setUpdateModal(null)}
                title={updateModal ? `Update — ${OFFICE_LABELS[updateModal.item.office]}` : ''}
                size="sm"
                footer={
                    <>
                        <Button variant="secondary" onClick={() => setUpdateModal(null)}>Cancel</Button>
                        <Button onClick={handleUpdateItem} loading={processing}>Save</Button>
                    </>
                }
            >
                {updateModal && (
                    <div className="space-y-4">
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
                    </div>
                )}
            </Modal>
        </div>
    );
};

export default ClearanceManagement;
