import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, ExamSlot } from '../types';
import {
    getExamTimetable,
    addExamSlot,
    updateExamSlot,
    deleteExamSlot,
    detectClashes,
    getStudentExamTimetable
} from '../services/firebaseService';

const LEVELS = [1, 2, 3, 4];

const blankSlot = (): Omit<ExamSlot, 'id' | 'createdAt'> => ({
    courseCode: '',
    courseTitle: '',
    date: '',
    startTime: '',
    endTime: '',
    venue: '',
    level: undefined,
    semesterId: '',
    invigilators: [],
    notes: '',
    mountId: '',
});

const ExamTimetable: React.FC = () => {
    const { user } = useAuth();
    const isHODOrAdmin = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD;
    const isStudent = user?.role === UserRole.STUDENT;

    const [slots, setSlots] = useState<ExamSlot[]>([]);
    const [loading, setLoading] = useState(true);
    const [clashPairs, setClashPairs] = useState<Array<[string, string]>>([]);

    // Filter state
    const [filterLevel, setFilterLevel] = useState<number | ''>('');
    const [filterDate, setFilterDate] = useState('');
    const [filterSearch, setFilterSearch] = useState('');

    // Modal state
    const [showModal, setShowModal] = useState(false);
    const [editingSlot, setEditingSlot] = useState<ExamSlot | null>(null);
    const [form, setForm] = useState<Omit<ExamSlot, 'id' | 'createdAt'>>(blankSlot());
    const [saving, setSaving] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    // Invigilator input
    const [invigilatorInput, setInvigilatorInput] = useState('');

    // Delete confirm
    const [deleteTarget, setDeleteTarget] = useState<ExamSlot | null>(null);
    const [deleting, setDeleting] = useState(false);

    const loadData = async () => {
        setLoading(true);
        try {
            let loaded: ExamSlot[];
            if (isStudent && user?.id) {
                loaded = await getStudentExamTimetable(user.id);
            } else {
                loaded = await getExamTimetable();
            }
            // Sort by date then startTime
            loaded.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
            setSlots(loaded);
            setClashPairs(detectClashes(loaded));
        } catch (e) {
            console.error('ExamTimetable load failed:', e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { loadData(); }, []);

    const clashIds = useMemo(() => new Set(clashPairs.flat()), [clashPairs]);

    const filtered = useMemo(() => {
        return slots.filter(s => {
            if (filterLevel !== '' && s.level !== filterLevel) return false;
            if (filterDate && s.date !== filterDate) return false;
            const q = filterSearch.toLowerCase();
            if (q && !s.courseCode.toLowerCase().includes(q) && !s.courseTitle.toLowerCase().includes(q) && !s.venue.toLowerCase().includes(q)) return false;
            return true;
        });
    }, [slots, filterLevel, filterDate, filterSearch]);

    // Group by date for display
    const byDate = useMemo(() => {
        const map: Record<string, ExamSlot[]> = {};
        filtered.forEach(s => {
            if (!map[s.date]) map[s.date] = [];
            map[s.date].push(s);
        });
        return Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
    }, [filtered]);

    const openAdd = () => {
        setEditingSlot(null);
        setForm(blankSlot());
        setFormError(null);
        setInvigilatorInput('');
        setShowModal(true);
    };

    const openEdit = (slot: ExamSlot) => {
        setEditingSlot(slot);
        const { id: _id, createdAt: _ca, ...rest } = slot;
        setForm({ ...rest, invigilators: rest.invigilators ? [...rest.invigilators] : [] });
        setFormError(null);
        setInvigilatorInput('');
        setShowModal(true);
    };

    const handleSave = async () => {
        if (!form.courseCode || !form.date || !form.startTime || !form.endTime || !form.venue) {
            setFormError('Course code, date, start/end time, and venue are required.');
            return;
        }
        if (form.startTime >= form.endTime) {
            setFormError('End time must be after start time.');
            return;
        }
        setFormError(null);
        setSaving(true);
        try {
            if (editingSlot) {
                await updateExamSlot(editingSlot.id, form);
                setSlots(prev => {
                    const updated = prev.map(s => s.id === editingSlot.id ? { ...s, ...form } : s);
                    setClashPairs(detectClashes(updated));
                    return updated;
                });
            } else {
                const newId = await addExamSlot(form);
                const newSlot: ExamSlot = { ...form, id: newId, createdAt: new Date().toISOString() };
                setSlots(prev => {
                    const updated = [...prev, newSlot].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
                    setClashPairs(detectClashes(updated));
                    return updated;
                });
            }
            setShowModal(false);
        } catch (e) {
            setFormError('Failed to save. Please try again.');
            console.error(e);
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await deleteExamSlot(deleteTarget.id);
            setSlots(prev => {
                const updated = prev.filter(s => s.id !== deleteTarget.id);
                setClashPairs(detectClashes(updated));
                return updated;
            });
            setDeleteTarget(null);
        } catch (e) {
            console.error(e);
        } finally {
            setDeleting(false);
        }
    };

    const handleCSVExport = () => {
        const header = 'Course Code,Course Title,Date,Start,End,Venue,Level,Notes';
        const rows = filtered.map(s =>
            [s.courseCode, s.courseTitle, s.date, s.startTime, s.endTime, s.venue, s.level ?? '', s.notes ?? '']
                .map(v => `"${String(v).replace(/"/g, '""')}"`)
                .join(',')
        );
        const csv = [header, ...rows].join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `exam_timetable_${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const handlePrint = () => window.print();

    const addInvigilator = () => {
        const name = invigilatorInput.trim();
        if (name && !form.invigilators?.includes(name)) {
            setForm(prev => ({ ...prev, invigilators: [...(prev.invigilators || []), name] }));
        }
        setInvigilatorInput('');
    };

    const removeInvigilator = (name: string) =>
        setForm(prev => ({ ...prev, invigilators: (prev.invigilators || []).filter(n => n !== name) }));

    const formatDate = (d: string) => {
        if (!d) return '';
        const dt = new Date(d + 'T00:00:00');
        return dt.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    };

    if (loading) return (
        <div className="flex flex-col items-center justify-center min-h-[60vh]">
            <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
            <p className="text-slate-500 font-medium">Loading exam timetable...</p>
        </div>
    );

    return (
        <div className="space-y-6 pb-20">
            {/* Delete Confirm Modal */}
            {deleteTarget && (
                <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setDeleteTarget(null)} />
                    <div className="relative bg-white dark:bg-slate-900 rounded-xl max-w-sm w-full p-6 shadow-2xl">
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-2">Delete Exam Slot</h3>
                        <p className="text-sm text-slate-500 mb-6">Delete <strong>{deleteTarget.courseCode}</strong> on {formatDate(deleteTarget.date)}? This cannot be undone.</p>
                        <div className="flex gap-3">
                            <button onClick={() => setDeleteTarget(null)} className="flex-1 py-2.5 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg font-bold">Cancel</button>
                            <button onClick={handleDelete} disabled={deleting} className="flex-1 py-2.5 bg-red-600 text-white rounded-lg font-bold hover:bg-red-700 disabled:opacity-50">
                                {deleting ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : null}Delete
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Add/Edit Modal */}
            {showModal && (
                <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowModal(false)} />
                    <div className="relative bg-white dark:bg-slate-900 rounded-xl max-w-lg w-full p-6 shadow-2xl flex flex-col max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between mb-5">
                            <h3 className="text-lg font-bold text-slate-900 dark:text-white">{editingSlot ? 'Edit Exam Slot' : 'Add Exam Slot'}</h3>
                            <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-700"><i className="fa-solid fa-xmark text-lg"></i></button>
                        </div>

                        <div className="space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Course Code *</label>
                                    <input value={form.courseCode} onChange={e => setForm(p => ({ ...p, courseCode: e.target.value }))}
                                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-sm" placeholder="e.g. NRS 301" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Level</label>
                                    <select value={form.level ?? ''} onChange={e => setForm(p => ({ ...p, level: e.target.value ? parseInt(e.target.value) : undefined }))}
                                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-sm">
                                        <option value="">All Levels</option>
                                        {LEVELS.map(l => <option key={l} value={l}>Level {l}</option>)}
                                    </select>
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Course Title</label>
                                <input value={form.courseTitle} onChange={e => setForm(p => ({ ...p, courseTitle: e.target.value }))}
                                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-sm" placeholder="e.g. Pharmacology I" />
                            </div>
                            <div className="grid grid-cols-3 gap-4">
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Date *</label>
                                    <input type="date" value={form.date} onChange={e => setForm(p => ({ ...p, date: e.target.value }))}
                                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-sm" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Start *</label>
                                    <input type="time" value={form.startTime} onChange={e => setForm(p => ({ ...p, startTime: e.target.value }))}
                                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-sm" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">End *</label>
                                    <input type="time" value={form.endTime} onChange={e => setForm(p => ({ ...p, endTime: e.target.value }))}
                                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-sm" />
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Venue *</label>
                                <input value={form.venue} onChange={e => setForm(p => ({ ...p, venue: e.target.value }))}
                                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-sm" placeholder="e.g. Lecture Hall A" />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Invigilators</label>
                                <div className="flex gap-2 mb-2">
                                    <input value={invigilatorInput} onChange={e => setInvigilatorInput(e.target.value)}
                                        onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), addInvigilator())}
                                        className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-sm" placeholder="Name, press Enter to add" />
                                    <button type="button" onClick={addInvigilator} className="px-3 py-2 bg-brand-600 text-white rounded-lg text-sm font-bold"><i className="fa-solid fa-plus"></i></button>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    {(form.invigilators || []).map(name => (
                                        <span key={name} className="flex items-center gap-1 px-2 py-1 bg-brand-100 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 rounded text-xs font-medium">
                                            {name}
                                            <button onClick={() => removeInvigilator(name)} className="hover:text-red-600"><i className="fa-solid fa-xmark"></i></button>
                                        </span>
                                    ))}
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Notes</label>
                                <textarea value={form.notes ?? ''} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} rows={2}
                                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-sm resize-none" placeholder="Any special instructions..." />
                            </div>
                        </div>

                        {formError && <p className="mt-3 text-xs text-red-600 font-medium">{formError}</p>}

                        <div className="flex gap-3 mt-6">
                            <button onClick={() => setShowModal(false)} className="flex-1 py-2.5 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg font-bold">Cancel</button>
                            <button onClick={handleSave} disabled={saving} className="flex-1 py-2.5 bg-brand-600 text-white rounded-lg font-bold hover:bg-brand-700 disabled:opacity-50">
                                {saving ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : <i className="fa-solid fa-floppy-disk mr-2"></i>}
                                {editingSlot ? 'Update' : 'Add Slot'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Page Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Exam Timetable</h1>
                    <p className="text-slate-500">{isStudent ? 'Your upcoming examinations.' : 'Manage and publish examination schedules.'}</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    {clashPairs.length > 0 && (
                        <span className="flex items-center gap-1.5 px-3 py-1.5 bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 rounded-full text-xs font-bold">
                            <i className="fa-solid fa-triangle-exclamation"></i>
                            {clashPairs.length} Clash{clashPairs.length > 1 ? 'es' : ''} Detected
                        </span>
                    )}
                    <button onClick={handleCSVExport} className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-50 text-sm font-medium flex items-center gap-2">
                        <i className="fa-solid fa-file-csv"></i> CSV
                    </button>
                    <button onClick={handlePrint} className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-50 text-sm font-medium flex items-center gap-2">
                        <i className="fa-solid fa-print"></i> Print
                    </button>
                    {isHODOrAdmin && (
                        <button onClick={openAdd} className="px-4 py-2 bg-brand-600 text-white rounded-lg font-bold hover:bg-brand-700 text-sm flex items-center gap-2 shadow-sm">
                            <i className="fa-solid fa-plus"></i> Add Slot
                        </button>
                    )}
                </div>
            </div>

            {/* Filters */}
            <div className="bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-wrap gap-3 items-end">
                <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Search</label>
                    <input value={filterSearch} onChange={e => setFilterSearch(e.target.value)} placeholder="Course, venue..."
                        className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-sm w-48" />
                </div>
                <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Level</label>
                    <select value={filterLevel} onChange={e => setFilterLevel(e.target.value ? parseInt(e.target.value) : '')}
                        className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-sm">
                        <option value="">All Levels</option>
                        {LEVELS.map(l => <option key={l} value={l}>Level {l}</option>)}
                    </select>
                </div>
                <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Date</label>
                    <input type="date" value={filterDate} onChange={e => setFilterDate(e.target.value)}
                        className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-sm" />
                </div>
                {(filterSearch || filterLevel !== '' || filterDate) && (
                    <button onClick={() => { setFilterSearch(''); setFilterLevel(''); setFilterDate(''); }}
                        className="px-3 py-2 text-xs text-slate-500 hover:text-slate-800 border border-slate-300 rounded-lg">
                        <i className="fa-solid fa-xmark mr-1"></i>Clear
                    </button>
                )}
                <div className="ml-auto text-xs text-slate-400 self-end pb-2">{filtered.length} exam{filtered.length !== 1 ? 's' : ''}</div>
            </div>

            {/* Timetable */}
            {filtered.length === 0 ? (
                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-12 text-center text-slate-400">
                    <i className="fa-solid fa-calendar-xmark text-4xl mb-4"></i>
                    <p className="font-medium">{slots.length === 0 ? 'No exam slots scheduled yet.' : 'No results match your filters.'}</p>
                    {isHODOrAdmin && slots.length === 0 && (
                        <button onClick={openAdd} className="mt-4 px-5 py-2 bg-brand-600 text-white rounded-lg font-bold hover:bg-brand-700 text-sm">
                            <i className="fa-solid fa-plus mr-2"></i>Add First Slot
                        </button>
                    )}
                </div>
            ) : (
                <div className="space-y-6">
                    {byDate.map(([date, dateSlots]) => (
                        <div key={date} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
                            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-700">
                                <h3 className="font-bold text-slate-800 dark:text-white text-sm">{formatDate(date)}</h3>
                            </div>
                            <div className="divide-y divide-slate-100 dark:divide-slate-700">
                                {dateSlots.map(slot => {
                                    const hasClash = clashIds.has(slot.id);
                                    return (
                                        <div key={slot.id} className={`p-4 flex flex-col sm:flex-row sm:items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition ${hasClash ? 'border-l-4 border-red-500' : ''}`}>
                                            <div className="flex items-center gap-3 min-w-[120px]">
                                                <div className="text-center">
                                                    <p className="text-sm font-bold text-brand-600">{slot.startTime}</p>
                                                    <p className="text-xs text-slate-400">–{slot.endTime}</p>
                                                </div>
                                            </div>
                                            <div className="flex-1">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="font-bold text-slate-900 dark:text-white">{slot.courseCode}</span>
                                                    {slot.courseTitle && <span className="text-slate-500 text-sm">{slot.courseTitle}</span>}
                                                    {slot.level && <span className="px-1.5 py-0.5 bg-brand-100 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 rounded text-[10px] font-bold uppercase">Level {slot.level}</span>}
                                                    {hasClash && <span className="px-1.5 py-0.5 bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 rounded text-[10px] font-bold uppercase">CLASH</span>}
                                                </div>
                                                <div className="flex items-center gap-3 mt-1 text-xs text-slate-500 flex-wrap">
                                                    <span><i className="fa-solid fa-location-dot mr-1"></i>{slot.venue}</span>
                                                    {slot.invigilators && slot.invigilators.length > 0 && (
                                                        <span><i className="fa-solid fa-user-tie mr-1"></i>{slot.invigilators.join(', ')}</span>
                                                    )}
                                                    {slot.notes && <span className="text-amber-600 dark:text-amber-400"><i className="fa-solid fa-circle-info mr-1"></i>{slot.notes}</span>}
                                                </div>
                                            </div>
                                            {isHODOrAdmin && (
                                                <div className="flex gap-2 shrink-0">
                                                    <button onClick={() => openEdit(slot)} className="p-2 text-slate-400 hover:text-brand-600 hover:bg-brand-50 rounded-lg transition" title="Edit">
                                                        <i className="fa-solid fa-pen-to-square"></i>
                                                    </button>
                                                    <button onClick={() => setDeleteTarget(slot)} className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition" title="Delete">
                                                        <i className="fa-solid fa-trash-can"></i>
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

export default ExamTimetable;
