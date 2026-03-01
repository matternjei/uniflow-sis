import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';
import type { FeeItem } from '../types';
import { Navigate } from 'react-router-dom';
import {
    getFeeItems, addFeeItem, updateFeeItem, deactivateFeeItem,
    copyFeeItemsFromSemester, generateBillsForAllStudents,
    fetchAcademicConfig
} from '../services/firebaseService';
import { useToast } from '../components/Toast';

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

    // Generate bills
    const [generating, setGenerating] = useState(false);

    if (user?.role !== UserRole.ADMIN && user?.role !== UserRole.HOD) {
        return <Navigate to="/" replace />;
    }

    const deriveSemesterId = (academicYear: string, semester: string) =>
        academicYear.replace(/\//g, '_') + '_' + semester;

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
            try {
                const cfg = await fetchAcademicConfig();
                const sid = deriveSemesterId(cfg.academicYear, cfg.semester);
                setSemesterId(sid);
                loadItems(sid);
            } catch {
                setLoading(false);
            }
        };
        loadConfig();
    }, [loadItems]);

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
        if (!copySource.trim()) return;
        setCopying(true);
        try {
            const count = await copyFeeItemsFromSemester(copySource.trim(), semesterId, user?.id || '');
            showToast(`Copied ${count} fee item(s) from ${copySource}.`);
            setShowCopyModal(false);
            setCopySource('');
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
    const total = activeItems.reduce((sum, f) => sum + f.amount, 0);

    return (
        <div className="space-y-6 pb-20">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Fee Management</h1>
                    <p className="text-slate-500 text-sm">
                        Semester: <span className="font-mono font-bold text-brand-600">{semesterId || '…'}</span>
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <button
                        onClick={() => setShowCopyModal(true)}
                        className="px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition text-sm font-medium flex items-center gap-2"
                    >
                        <i className="fa-solid fa-copy"></i> Copy from Previous Year
                    </button>
                    <button
                        onClick={openAdd}
                        className="px-4 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 transition text-sm font-medium flex items-center gap-2"
                    >
                        <i className="fa-solid fa-plus"></i> Add Fee Item
                    </button>
                    <button
                        onClick={handleGenerateBills}
                        disabled={generating || activeItems.length === 0}
                        className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition text-sm font-bold flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                        {generating
                            ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Generating…</>
                            : <><i className="fa-solid fa-file-invoice-dollar"></i> Generate Bills for All Students</>}
                    </button>
                </div>
            </div>

            {/* Active Fee Items */}
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
                <div className="p-6 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">Active Fee Items</h3>
                    <span className="text-sm font-mono font-bold text-brand-600">Total: GH₵{total.toFixed(2)}</span>
                </div>
                {loading ? (
                    <div className="p-10 text-center text-slate-400 text-sm">
                        <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-3 block"></i>Loading…
                    </div>
                ) : activeItems.length === 0 ? (
                    <div className="p-10 text-center text-slate-400 text-sm">
                        <i className="fa-solid fa-tags text-3xl mb-3 block opacity-30"></i>
                        No active fee items for this semester. Add one or copy from a previous year.
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 font-medium">
                                <tr>
                                    <th className="px-6 py-4">Fee Name</th>
                                    <th className="px-6 py-4">Description</th>
                                    <th className="px-6 py-4 text-right">Amount (GH₵)</th>
                                    <th className="px-6 py-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                {activeItems.map(item => (
                                    <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                        <td className="px-6 py-4 font-medium text-slate-900 dark:text-white">{item.name}</td>
                                        <td className="px-6 py-4 text-slate-500">{item.description || '—'}</td>
                                        <td className="px-6 py-4 text-right font-bold text-slate-900 dark:text-white">{item.amount.toFixed(2)}</td>
                                        <td className="px-6 py-4 text-right">
                                            <div className="flex items-center justify-end gap-2">
                                                <button
                                                    onClick={() => openEdit(item)}
                                                    className="px-3 py-1 text-xs rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-brand-50 hover:text-brand-700 transition font-medium"
                                                >
                                                    Edit
                                                </button>
                                                <button
                                                    onClick={() => handleDeactivate(item)}
                                                    className="px-3 py-1 text-xs rounded-lg bg-red-50 dark:bg-red-900/20 text-red-600 hover:bg-red-600 hover:text-white transition font-medium"
                                                >
                                                    Deactivate
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot>
                                <tr className="bg-slate-50 dark:bg-slate-900/50 font-bold">
                                    <td className="px-6 py-4 text-slate-900 dark:text-white" colSpan={2}>Total</td>
                                    <td className="px-6 py-4 text-right text-brand-600">GH₵{total.toFixed(2)}</td>
                                    <td />
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                )}
            </div>

            {/* Inactive Items (collapsed) */}
            {inactiveItems.length > 0 && (
                <details className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
                    <summary className="px-6 py-4 cursor-pointer text-sm font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300">
                        <i className="fa-solid fa-eye-slash mr-2"></i>
                        {inactiveItems.length} inactive fee item(s)
                    </summary>
                    <div className="overflow-x-auto border-t border-slate-100 dark:border-slate-700">
                        <table className="w-full text-sm text-left">
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                {inactiveItems.map(item => (
                                    <tr key={item.id} className="opacity-60 hover:opacity-100 transition-opacity">
                                        <td className="px-6 py-3 text-slate-500 line-through">{item.name}</td>
                                        <td className="px-6 py-3 text-slate-400">{item.description || '—'}</td>
                                        <td className="px-6 py-3 text-right text-slate-500">{item.amount.toFixed(2)}</td>
                                        <td className="px-6 py-3 text-right">
                                            <button
                                                onClick={() => handleReactivate(item)}
                                                className="px-3 py-1 text-xs rounded-lg bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 hover:bg-emerald-600 hover:text-white transition font-medium"
                                            >
                                                Reactivate
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </details>
            )}

            {/* Add / Edit Modal */}
            {showModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => !saving && setShowModal(false)} />
                    <div className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md shadow-2xl p-6">
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-5">
                            {editingItem ? 'Edit Fee Item' : 'Add Fee Item'}
                        </h3>
                        <form onSubmit={handleSave} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Fee Name</label>
                                <input
                                    type="text"
                                    value={formName}
                                    onChange={e => setFormName(e.target.value)}
                                    placeholder="e.g. Tuition Fee"
                                    required
                                    className="w-full px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Amount (GH₵)</label>
                                <input
                                    type="number"
                                    value={formAmount}
                                    onChange={e => setFormAmount(e.target.value)}
                                    placeholder="0.00"
                                    min="0.01"
                                    step="0.01"
                                    required
                                    className="w-full px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Description <span className="text-slate-400">(optional)</span></label>
                                <input
                                    type="text"
                                    value={formDescription}
                                    onChange={e => setFormDescription(e.target.value)}
                                    placeholder="Brief description"
                                    className="w-full px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                                />
                            </div>
                            <div className="flex gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowModal(false)}
                                    disabled={saving}
                                    className="flex-1 py-2.5 text-slate-500 font-medium hover:text-slate-700 transition disabled:opacity-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={saving}
                                    className="flex-[2] py-2.5 bg-brand-600 text-white rounded-xl font-bold hover:bg-brand-700 transition disabled:opacity-60 flex items-center justify-center gap-2"
                                >
                                    {saving ? <i className="fa-solid fa-circle-notch fa-spin"></i> : null}
                                    {editingItem ? 'Save Changes' : 'Add Fee Item'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Copy from Previous Year Modal */}
            {showCopyModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => !copying && setShowCopyModal(false)} />
                    <div className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md shadow-2xl p-6">
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-2">Copy from Previous Year</h3>
                        <p className="text-sm text-slate-500 mb-5">
                            Enter the semester ID to copy active fee items from. All active items from that semester will be duplicated for <span className="font-mono font-bold text-brand-600">{semesterId}</span>.
                        </p>
                        <form onSubmit={handleCopy} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                                    Source Semester ID
                                </label>
                                <input
                                    type="text"
                                    value={copySource}
                                    onChange={e => setCopySource(e.target.value)}
                                    placeholder="e.g. 2023_2024_1"
                                    required
                                    className="w-full px-4 py-2.5 rounded-lg font-mono border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                                />
                            </div>
                            <div className="flex gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowCopyModal(false)}
                                    disabled={copying}
                                    className="flex-1 py-2.5 text-slate-500 font-medium hover:text-slate-700 transition disabled:opacity-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={copying}
                                    className="flex-[2] py-2.5 bg-brand-600 text-white rounded-xl font-bold hover:bg-brand-700 transition disabled:opacity-60 flex items-center justify-center gap-2"
                                >
                                    {copying ? <i className="fa-solid fa-circle-notch fa-spin"></i> : <i className="fa-solid fa-copy"></i>}
                                    Copy Items
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default FeeManagement;
