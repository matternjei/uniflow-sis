import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';
import type { AcademicSession, FeeItem, Semester } from '../types';
import { Navigate } from 'react-router-dom';
import {
    getFeeItems,
    addFeeItem,
    updateFeeItem,
    deactivateFeeItem,
    fetchAcademicConfig,
    fetchAcademicSessions,
    fetchSemesters,
    copyFeeItemsFromSemester,
    generateBillsForAllStudents,
} from '../services/dataService';
import { useToast } from '../components/Toast';
import { PageHeader, Button, Card, Modal, DataTable, Input, Select } from '../components/ui';

const money = (value: unknown): number => {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n : 0;
};

interface SourcePeriodOption {
    value: string;
    label: string;
    sortKey: number;
}

const deriveSemesterId = (academicYear: string, semester: string | number, semesterType?: string) => {
    const base = academicYear.replace(/\//g, '_') + '_' + semester;
    return semesterType === 'RESIT' ? `${base}_RESIT` : base;
};

const deriveSemesterIdFromRows = (session: AcademicSession, semester: Semester) =>
    deriveSemesterId(session.label || `${session.startYear}/${session.startYear + 1}`, semester.semesterNumber, semester.semesterType);

const sourcePeriodLabel = (session: AcademicSession, semester: Semester, value: string) => {
    void value;
    const semesterLabel = semester.label || `Semester ${semester.semesterNumber}`;
    return `${session.label} - ${semesterLabel}`;
};

const FeeManagement: React.FC = () => {
    const { user } = useAuth();
    const { showToast } = useToast();

    const [semesterId, setSemesterId] = useState('');
    const [feeItems, setFeeItems] = useState<FeeItem[]>([]);
    const [loading, setLoading] = useState(true);

    // Add / Edit modal state
    const [showModal, setShowModal] = useState(false);
    const [editingItem, setEditingItem] = useState<FeeItem | null>(null);
    const [formName, setFormName] = useState('');
    const [formAmount, setFormAmount] = useState('');
    const [formDescription, setFormDescription] = useState('');
    const [saving, setSaving] = useState(false);

    // Copy from previous semester
    const [showCopyModal, setShowCopyModal] = useState(false);
    const [copySource, setCopySource] = useState('');
    const [copying, setCopying] = useState(false);
    const [sourcePeriodOptions, setSourcePeriodOptions] = useState<SourcePeriodOption[]>([]);
    const [loadingSourcePeriods, setLoadingSourcePeriods] = useState(false);

    // Generate bills
    const [generating, setGenerating] = useState(false);

    if (user?.role !== UserRole.ADMIN && user?.role !== UserRole.HOD) {
        return <Navigate to="/" replace />;
    }

    const loadItems = useCallback(async (sid: string) => {
        if (!sid) return;
        setLoading(true);
        try {
            const items = await getFeeItems(sid);
            setFeeItems(items);
        } catch {
            showToast('Failed to load fee items.', 'error');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const loadConfig = async () => {
            setLoadingSourcePeriods(true);
            try {
                const [cfg, sessions, semesters] = await Promise.all([
                    fetchAcademicConfig(),
                    fetchAcademicSessions(),
                    fetchSemesters(),
                ]);
                if (!cfg) {
                    setLoading(false);
                    setSourcePeriodOptions([]);
                    return;
                }

                const sid = deriveSemesterId(cfg.academicYear, cfg.semester);
                setSemesterId(sid);
                loadItems(sid);
                const sessionsById = new Map(sessions.map(session => [String(session.id), session]));
                const seenPeriodIds = new Set<string>();
                const options = semesters
                    .map((semester): SourcePeriodOption | null => {
                        const session = sessionsById.get(String(semester.academicSession));
                        if (!session) return null;
                        const value = deriveSemesterIdFromRows(session, semester);
                        if (value === sid) return null;
                        if (seenPeriodIds.has(value)) return null;
                        seenPeriodIds.add(value);
                        return {
                            value,
                            label: sourcePeriodLabel(session, semester, value),
                            sortKey: (Number(session.startYear) || 0) * 10 + Number(semester.semesterNumber || 0) + (semester.semesterType === 'RESIT' ? 0.5 : 0),
                        };
                    })
                    .filter((option): option is SourcePeriodOption => Boolean(option))
                    .sort((a, b) => b.sortKey - a.sortKey);
                setSourcePeriodOptions(options);
                setCopySource(current => options.some(option => option.value === current) ? current : options[0]?.value || '');
            } catch {
                setLoading(false);
                setSourcePeriodOptions([]);
            } finally {
                setLoadingSourcePeriods(false);
            }
        };
        loadConfig();
    }, [loadItems]);

    const copySelectOptions = useMemo(
        () => sourcePeriodOptions.map(option => ({ value: option.value, label: option.label })),
        [sourcePeriodOptions],
    );

    const openCopy = () => {
        setCopySource(current => sourcePeriodOptions.some(option => option.value === current) ? current : sourcePeriodOptions[0]?.value || '');
        setShowCopyModal(true);
    };

    const openAdd = () => {
        setEditingItem(null);
        setFormName(''); setFormAmount(''); setFormDescription('');
        setShowModal(true);
    };

    const openEdit = (item: FeeItem) => {
        setEditingItem(item);
        setFormName(item.name);
        setFormAmount(String(item.amount));
        setFormDescription(item.description || '');
        setShowModal(true);
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        const amount = parseFloat(formAmount);
        if (!formName.trim() || isNaN(amount) || amount <= 0) return;
        setSaving(true);
        try {
            if (editingItem) {
                await updateFeeItem(editingItem.id, { name: formName.trim(), amount, description: formDescription.trim() });
                showToast('Fee item updated.');
            } else {
                await addFeeItem({
                    name: formName.trim(),
                    amount,
                    description: formDescription.trim(),
                    semesterId,
                    isActive: true,
                    createdBy: user?.id || '',
                });
                showToast('Fee item added.');
            }
            setShowModal(false);
            loadItems(semesterId);
        } catch {
            showToast('Failed to save fee item.', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleDeactivate = async (item: FeeItem) => {
        if (!confirm(`Deactivate "${item.name}"? This will not affect already-generated bills.`)) return;
        try {
            await deactivateFeeItem(item.id);
            showToast(`"${item.name}" deactivated.`);
            loadItems(semesterId);
        } catch {
            showToast('Failed to deactivate.', 'error');
        }
    };

    const handleReactivate = async (item: FeeItem) => {
        try {
            await updateFeeItem(item.id, { isActive: true });
            showToast(`"${item.name}" reactivated.`);
            loadItems(semesterId);
        } catch {
            showToast('Failed to reactivate.', 'error');
        }
    };

    const handleCopy = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!copySource) return;
        setCopying(true);
        try {
            const count = await copyFeeItemsFromSemester(copySource, semesterId, user?.id || '');
            showToast(`Copied ${count} fee item(s) from ${copySource}.`);
            setShowCopyModal(false);
            loadItems(semesterId);
        } catch {
            showToast('Failed to copy fee items.', 'error');
        } finally {
            setCopying(false);
        }
    };

    const handleGenerateBills = async () => {
        if (!confirm(`Generate bills for ALL students for semester "${semesterId}"? Students who already have a bill will be skipped.`)) return;
        setGenerating(true);
        try {
            const result = await generateBillsForAllStudents(semesterId);
            showToast(`Bills generated: ${result.generated} new, ${result.skipped} already existed.`);
        } catch {
            showToast('Bill generation failed.', 'error');
        } finally {
            setGenerating(false);
        }
    };

    const activeItems = feeItems.filter(f => f.isActive);
    const inactiveItems = feeItems.filter(f => !f.isActive);
    const total = activeItems.reduce((sum, f) => sum + money(f.amount), 0);

    return (
        <div className="space-y-5 pb-20">
            {/* Header */}
            <PageHeader
                title="Fee Management"
                subtitle={`Semester: ${semesterId || '…'}`}
                icon="fa-solid fa-money-bill-wave"
                actions={
                    <>
                        <Button variant="outline" icon="fa-solid fa-copy" onClick={openCopy}>
                            Copy from Previous Year
                        </Button>
                        <Button variant="primary" icon="fa-solid fa-plus" onClick={openAdd}>
                            Add Fee Item
                        </Button>
                        <Button
                            variant="primary"
                            icon="fa-solid fa-file-invoice-dollar"
                            loading={generating}
                            disabled={generating || activeItems.length === 0}
                            onClick={handleGenerateBills}
                            className="bg-emerald-600 hover:bg-emerald-700 focus:ring-emerald-500"
                        >
                            {generating ? 'Generating…' : 'Generate Bills for All Students'}
                        </Button>
                    </>
                }
            />

            {/* Active Fee Items */}
            <Card
                padding="none"
                variant="panel"
                header={
                    <div className="flex items-center justify-between">
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white">Active Fee Items</h3>
                        <span className="text-sm font-mono font-bold text-brand-600">Total: GH₵{total.toFixed(2)}</span>
                    </div>
                }
            >
                <DataTable
                    columns={[
                        { key: 'name', header: 'Fee Name', sortable: true, render: (item: FeeItem) => <span className="font-medium text-slate-900 dark:text-white">{item.name}</span> },
                        { key: 'description', header: 'Description', render: (item: FeeItem) => <span className="text-slate-500">{item.description || '—'}</span> },
                        { key: 'amount', header: 'Amount (GH₵)', sortable: true, headerClassName: 'text-right', className: 'text-right font-bold text-slate-900 dark:text-white', render: (item: FeeItem) => money(item.amount).toFixed(2) },
                        {
                            key: 'actions', header: 'Actions', headerClassName: 'text-right', className: 'text-right',
                            render: (item: FeeItem) => (
                                <div className="flex items-center justify-end gap-2">
                                    <Button variant="secondary" size="sm" onClick={() => openEdit(item)}>Edit</Button>
                                    <Button variant="danger" size="sm" onClick={() => handleDeactivate(item)}>Deactivate</Button>
                                </div>
                            ),
                        },
                    ]}
                    data={activeItems}
                    loading={loading}
                    rowKey={(item: FeeItem) => item.id}
                    emptyIcon="fa-solid fa-tags"
                    emptyTitle="No active fee items"
                    emptyDescription="No active fee items for this semester. Add one or copy from a previous year."
                    pageSize={50}
                />
                {!loading && activeItems.length > 0 && (
                    <div className="px-6 py-3 bg-[#f1f8f7] dark:bg-slate-900/50 flex justify-between font-bold border-t border-[#bec9c5]/60 dark:border-slate-700">
                        <span className="text-slate-900 dark:text-white">Total</span>
                        <span className="text-brand-600">GH₵{total.toFixed(2)}</span>
                    </div>
                )}
            </Card>

            {/* Inactive Items (collapsed) */}
            {inactiveItems.length > 0 && (
                <details className="bg-white/95 dark:bg-slate-800 rounded-[24px] border border-[#bec9c5]/70 dark:border-slate-700 shadow-soft">
                    <summary className="px-6 py-4 cursor-pointer text-sm font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300">
                        <i className="fa-solid fa-eye-slash mr-2"></i>
                        {inactiveItems.length} inactive fee item(s)
                    </summary>
                    <div className="overflow-x-auto border-t border-[#bec9c5]/60 dark:border-slate-700">
                        <table className="w-full text-sm text-left">
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                {inactiveItems.map(item => (
                                    <tr key={item.id} className="opacity-60 hover:opacity-100 transition-opacity">
                                        <td className="px-6 py-3 text-slate-500 line-through">{item.name}</td>
                                        <td className="px-6 py-3 text-slate-400">{item.description || '—'}</td>
                                        <td className="px-6 py-3 text-right text-slate-500">{money(item.amount).toFixed(2)}</td>
                                        <td className="px-6 py-3 text-right">
                                            <Button variant="primary" size="sm" onClick={() => handleReactivate(item)} className="bg-emerald-600 hover:bg-emerald-700">
                                                Reactivate
                                            </Button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </details>
            )}

            {/* Add / Edit Modal */}
            <Modal
                isOpen={showModal}
                onClose={() => !saving && setShowModal(false)}
                title={editingItem ? 'Edit Fee Item' : 'Add Fee Item'}
                size="md"
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setShowModal(false)} disabled={saving}>
                            Cancel
                        </Button>
                        <Button type="submit" form="feeItemForm" loading={saving}>
                            {editingItem ? 'Save Changes' : 'Add Fee Item'}
                        </Button>
                    </>
                }
            >
                <form id="feeItemForm" onSubmit={handleSave} className="space-y-4">
                    <Input
                        label="Fee Name"
                        type="text"
                        value={formName}
                        onChange={e => setFormName(e.target.value)}
                        placeholder="e.g. Tuition Fee"
                        required
                    />
                    <Input
                        label="Amount (GH₵)"
                        type="number"
                        value={formAmount}
                        onChange={e => setFormAmount(e.target.value)}
                        placeholder="0.00"
                        min={0.01}
                        step={0.01}
                        required
                    />
                    <Input
                        label="Description (optional)"
                        type="text"
                        value={formDescription}
                        onChange={e => setFormDescription(e.target.value)}
                        placeholder="Brief description"
                    />
                </form>
            </Modal>

            {/* Copy from Previous Year Modal */}
            <Modal
                isOpen={showCopyModal}
                onClose={() => !copying && setShowCopyModal(false)}
                title="Copy from Previous Year"
                size="md"
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setShowCopyModal(false)} disabled={copying}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            form="copyFeeForm"
                            loading={copying}
                            disabled={loadingSourcePeriods || copySelectOptions.length === 0}
                            icon="fa-solid fa-copy"
                        >
                            Copy Items
                        </Button>
                    </>
                }
            >
                <p className="text-sm text-slate-500 mb-5">
                    Select the academic period to copy active fee items from. All active items from that period will be duplicated for <span className="font-mono font-bold text-brand-600">{semesterId}</span>.
                </p>
                <form id="copyFeeForm" onSubmit={handleCopy} className="space-y-4">
                    <Select
                        label="Source Academic Period"
                        value={copySource}
                        onChange={e => setCopySource(e.target.value)}
                        options={copySelectOptions}
                        placeholder={loadingSourcePeriods ? 'Loading academic periods...' : 'Select academic period'}
                        disabled={loadingSourcePeriods || copying || copySelectOptions.length === 0}
                        required
                        className="font-mono"
                        helperText={copySelectOptions.length === 0 && !loadingSourcePeriods ? 'No other academic periods are available to copy from.' : undefined}
                    />
                </form>
            </Modal>
        </div>
    );
};

export default FeeManagement;
