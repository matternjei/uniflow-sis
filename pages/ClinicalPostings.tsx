import React, { useState, useEffect } from 'react';
import {
  ClinicalPosting, ClinicalPostingStatus, UserRole, Student,
  ClinicalAllocation, ClinicalAllocationStatus
} from '../types';
import {
  fetchClinicalPostings, fetchStudentClinicalPostings,
  saveClinicalPosting, deleteClinicalPosting, fetchStudents,
  updatePostingStatus, getPostingAllocations,
  allocateStudentsToPosting, updateAllocationStatus, removeAllocation
} from '../services/firebaseService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';

type FilterTab = 'ALL' | ClinicalPostingStatus;

const STATUS_COLORS: Record<ClinicalPostingStatus, string> = {
  UPCOMING:  'bg-blue-100 text-blue-700',
  ACTIVE:    'bg-emerald-100 text-emerald-700',
  COMPLETED: 'bg-slate-100 text-slate-600',
  CANCELLED: 'bg-red-100 text-red-700',
};

const EMPTY_POSTING: Omit<ClinicalPosting, 'id' | 'createdBy' | 'createdAt'> = {
  cohortLabel: '',
  hospitalName: '',
  wardName: '',
  wardLocation: '',
  supervisorName: '',
  startDate: '',
  endDate: '',
  status: 'UPCOMING',
  studentIds: [],
  notes: '',
};

const ALLOC_STATUS_COLORS: Record<ClinicalAllocationStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-700',
  CONFIRMED: 'bg-emerald-100 text-emerald-700',
  WITHDRAWN: 'bg-red-100 text-red-700',
};

const ClinicalPostings: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isStudent = user?.role === UserRole.STUDENT;
  const canWrite = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD;

  const [postings, setPostings] = useState<ClinicalPosting[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterTab, setFilterTab] = useState<FilterTab>('ALL');

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editingPosting, setEditingPosting] = useState<ClinicalPosting | null>(null);
  const [form, setForm] = useState<Omit<ClinicalPosting, 'id' | 'createdBy' | 'createdAt'>>(EMPTY_POSTING);
  const [saving, setSaving] = useState(false);

  // Delete confirm
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Allocation panel
  const [allocationPosting, setAllocationPosting] = useState<ClinicalPosting | null>(null);
  const [allocations, setAllocations] = useState<ClinicalAllocation[]>([]);
  const [allocLoading, setAllocLoading] = useState(false);
  const [allocStudentSearch, setAllocStudentSearch] = useState('');
  const [allocSaving, setAllocSaving] = useState(false);
  const [allocLevelFilter, setAllocLevelFilter] = useState<number | ''>('');
  const [allocProgFilter, setAllocProgFilter] = useState('');
  const [selectedForAlloc, setSelectedForAlloc] = useState<Set<string>>(new Set());

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      if (isStudent) {
        const data = await fetchStudentClinicalPostings(user!.id);
        setPostings(data.sort((a, b) => a.startDate.localeCompare(b.startDate)));
      } else {
        const [data, studentList] = await Promise.all([
          fetchClinicalPostings(),
          fetchStudents(),
        ]);
        setPostings(data.sort((a, b) => a.startDate.localeCompare(b.startDate)));
        setStudents(studentList);
      }
    } catch (e) {
      console.error('Failed to load clinical postings:', e);
    } finally {
      setLoading(false);
    }
  };

  const openAddModal = () => {
    setEditingPosting(null);
    setForm(EMPTY_POSTING);
    setShowModal(true);
  };

  const openEditModal = (posting: ClinicalPosting) => {
    setEditingPosting(posting);
    const { id: _id, createdBy: _cb, createdAt: _ca, ...rest } = posting;
    setForm(rest);
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!form.hospitalName || !form.wardName || !form.startDate || !form.endDate) {
      showToast('Please fill in all required fields.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const id = editingPosting?.id || `cp_${Date.now()}`;
      await saveClinicalPosting({
        ...form,
        id,
        createdBy: editingPosting?.createdBy || user!.id,
        createdAt: editingPosting?.createdAt || new Date().toISOString(),
      });
      setShowModal(false);
      await loadData();
    } catch (e) {
      console.error('Failed to save posting:', e);
      showToast('Failed to save. Please try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await deleteClinicalPosting(deleteId);
      setDeleteId(null);
      await loadData();
    } catch (e) {
      console.error('Failed to delete posting:', e);
    } finally {
      setDeleting(false);
    }
  };

  const openAllocationPanel = async (posting: ClinicalPosting) => {
    setAllocationPosting(posting);
    setAllocStudentSearch('');
    setAllocLevelFilter('');
    setAllocProgFilter('');
    setSelectedForAlloc(new Set());
    setAllocLoading(true);
    try {
      const data = await getPostingAllocations(posting.id);
      setAllocations(data);
    } catch (e) {
      console.error('Failed to load allocations:', e);
    } finally {
      setAllocLoading(false);
    }
  };

  const handleAllocateStudent = async (s: Student) => {
    if (!allocationPosting || !user) return;
    const alreadyAllocated = allocations.some(a => a.studentId === s.id);
    if (alreadyAllocated) return;
    setAllocSaving(true);
    try {
      await allocateStudentsToPosting(
        allocationPosting.id,
        [{ studentId: s.id, studentName: s.name }],
        user.id
      );
      const updated = await getPostingAllocations(allocationPosting.id);
      setAllocations(updated);
    } catch (e) {
      console.error('Failed to allocate student:', e);
    } finally {
      setAllocSaving(false);
    }
  };

  const handleBulkAllocate = async () => {
    if (!allocationPosting || !user || selectedForAlloc.size === 0) return;
    setAllocSaving(true);
    try {
      const toAllocate = students
        .filter(s => selectedForAlloc.has(s.id) && !allocations.some(a => a.studentId === s.id))
        .map(s => ({ studentId: s.id, studentName: s.name }));
      if (toAllocate.length > 0) {
        await allocateStudentsToPosting(allocationPosting.id, toAllocate, user.id);
        const updated = await getPostingAllocations(allocationPosting.id);
        setAllocations(updated);
      }
      setSelectedForAlloc(new Set());
    } catch (e) {
      console.error('Failed to bulk allocate students:', e);
    } finally {
      setAllocSaving(false);
    }
  };

  const handleUpdateAllocStatus = async (allocId: string, status: ClinicalAllocationStatus) => {
    try {
      await updateAllocationStatus(allocId, status);
      setAllocations(prev => prev.map(a => a.id === allocId ? { ...a, status } : a));
    } catch (e) {
      console.error('Failed to update allocation status:', e);
    }
  };

  const handleRemoveAlloc = async (allocId: string) => {
    try {
      await removeAllocation(allocId);
      setAllocations(prev => prev.filter(a => a.id !== allocId));
    } catch (e) {
      console.error('Failed to remove allocation:', e);
    }
  };

  const handleQuickStatusChange = async (postingId: string, status: ClinicalPostingStatus) => {
    try {
      await updatePostingStatus(postingId, status);
      setPostings(prev => prev.map(p => p.id === postingId ? { ...p, status } : p));
    } catch (e) {
      console.error('Failed to update status:', e);
    }
  };

  const allocSearchFiltered = students.filter(s => {
    if (s.status !== 'Active') return false;
    if (allocations.some(a => a.studentId === s.id)) return false;
    if (allocLevelFilter !== '' && s.level !== allocLevelFilter) return false;
    if (allocProgFilter && s.program !== allocProgFilter) return false;
    const search = allocStudentSearch.toLowerCase();
    if (search && !s.name.toLowerCase().includes(search) && !s.id.toLowerCase().includes(search)) return false;
    return true;
  });

  const allocUniquePrograms = Array.from(new Set(students.filter(s => s.status === 'Active' && s.program).map(s => s.program!))).sort();
  const allocSelectAllChecked = allocSearchFiltered.length > 0 && allocSearchFiltered.every(s => selectedForAlloc.has(s.id));
  const allocSelectAllIndeterminate = !allocSelectAllChecked && allocSearchFiltered.some(s => selectedForAlloc.has(s.id));

  const filtered = filterTab === 'ALL' ? postings : postings.filter(p => p.status === filterTab);

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
      <p className="text-slate-500 font-medium">Loading clinical postings...</p>
    </div>
  );

  // ── Student View ────────────────────────────────────────────────────────────
  if (isStudent) {
    return (
      <div className="space-y-6 pb-20">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Clinical Postings</h1>
          <p className="text-slate-500">Your assigned ward postings for this programme.</p>
        </div>

        {postings.length === 0 ? (
          <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-12 text-center">
            <i className="fa-solid fa-hospital text-4xl text-slate-300 mb-4"></i>
            <h3 className="font-semibold text-slate-700 dark:text-slate-300 mb-1">No Postings Assigned</h3>
            <p className="text-slate-400 text-sm">You have no clinical ward postings yet. Check back after your coordinator assigns placements.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {postings.map(p => (
              <div key={p.id} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <h3 className="font-bold text-slate-900 dark:text-white">{p.hospitalName}</h3>
                    <p className="text-sm text-slate-500">{p.wardName}{p.wardLocation ? ` · ${p.wardLocation}` : ''}</p>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${STATUS_COLORS[p.status]}`}>
                    {p.status}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <p className="text-xs text-slate-400">Supervisor</p>
                    <p className="font-medium text-slate-700 dark:text-slate-300">{p.supervisorName}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Cohort</p>
                    <p className="font-medium text-slate-700 dark:text-slate-300">{p.cohortLabel}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Start Date</p>
                    <p className="font-medium text-slate-700 dark:text-slate-300">{p.startDate}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">End Date</p>
                    <p className="font-medium text-slate-700 dark:text-slate-300">{p.endDate}</p>
                  </div>
                </div>
                {p.notes && <p className="text-xs text-slate-500 italic border-t border-slate-100 dark:border-slate-700 pt-2">{p.notes}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ── Staff / Admin View ──────────────────────────────────────────────────────
  const FILTER_TABS: FilterTab[] = ['ALL', 'UPCOMING', 'ACTIVE', 'COMPLETED', 'CANCELLED'];

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Clinical Postings</h1>
          <p className="text-slate-500">Manage ward placements for student cohorts.</p>
        </div>
        {canWrite && (
          <button
            onClick={openAddModal}
            className="flex items-center gap-2 bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 rounded-lg font-medium transition"
          >
            <i className="fa-solid fa-plus"></i>
            Add Posting
          </button>
        )}
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1 border-b border-slate-200 dark:border-slate-700">
        {FILTER_TABS.map(tab => (
          <button
            key={tab}
            onClick={() => setFilterTab(tab)}
            className={`px-4 py-2 text-sm font-semibold transition ${filterTab === tab ? 'border-b-2 border-brand-600 text-brand-600' : 'text-slate-500 hover:text-slate-700'}`}
          >
            {tab}
            {tab !== 'ALL' && (
              <span className="ml-1.5 text-[10px] bg-slate-100 dark:bg-slate-700 text-slate-500 px-1.5 py-0.5 rounded-full">
                {postings.filter(p => p.status === tab).length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Postings table */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-12 text-center">
          <i className="fa-solid fa-hospital-user text-4xl text-slate-300 mb-4"></i>
          <p className="text-slate-500">No postings found for this filter.</p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/50">
                <tr>
                  <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Cohort</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Hospital / Ward</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Dates</th>
                  <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Students</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Supervisor</th>
                  <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Status</th>
                  {canWrite && <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Actions</th>}
                  {canWrite && <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Allocations</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {filtered.map(p => (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{p.cohortLabel}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900 dark:text-white">{p.hospitalName}</p>
                      <p className="text-xs text-slate-500">{p.wardName}{p.wardLocation ? ` · ${p.wardLocation}` : ''}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{p.startDate} → {p.endDate}</td>
                    <td className="px-4 py-3 text-center">
                      <span className="font-bold text-slate-700 dark:text-slate-300">{p.studentIds.length}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{p.supervisorName}</td>
                    <td className="px-4 py-3 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${STATUS_COLORS[p.status]}`}>
                        {p.status}
                      </span>
                    </td>
                    {canWrite && (
                      <td className="px-4 py-3 text-center">
                        <div className="flex justify-center gap-2">
                          <button onClick={() => openEditModal(p)} className="text-slate-400 hover:text-brand-600 transition" title="Edit">
                            <i className="fa-solid fa-pen-to-square"></i>
                          </button>
                          <button onClick={() => setDeleteId(p.id)} className="text-slate-400 hover:text-red-500 transition" title="Delete">
                            <i className="fa-solid fa-trash"></i>
                          </button>
                        </div>
                      </td>
                    )}
                    {canWrite && (
                      <td className="px-4 py-3 text-center">
                        <button
                          onClick={() => openAllocationPanel(p)}
                          className="text-brand-600 hover:text-brand-800 dark:text-brand-400 text-xs font-medium underline underline-offset-2 transition"
                        >
                          Manage
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700 flex justify-between items-center">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {editingPosting ? 'Edit Posting' : 'New Clinical Posting'}
              </h2>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-600 transition">
                <i className="fa-solid fa-xmark text-xl"></i>
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Cohort Label *</label>
                  <input value={form.cohortLabel} onChange={e => setForm(f => ({ ...f, cohortLabel: e.target.value }))}
                    placeholder="e.g. Level 200 — Sem 1 2024/2025"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Hospital Name *</label>
                  <input value={form.hospitalName} onChange={e => setForm(f => ({ ...f, hospitalName: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Ward Name *</label>
                  <input value={form.wardName} onChange={e => setForm(f => ({ ...f, wardName: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Ward Location</label>
                  <input value={form.wardLocation || ''} onChange={e => setForm(f => ({ ...f, wardLocation: e.target.value }))}
                    placeholder="Building / Floor"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Supervisor Name *</label>
                  <input value={form.supervisorName} onChange={e => setForm(f => ({ ...f, supervisorName: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Start Date *</label>
                  <input type="date" value={form.startDate} onChange={e => setForm(f => ({ ...f, startDate: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">End Date *</label>
                  <input type="date" value={form.endDate} onChange={e => setForm(f => ({ ...f, endDate: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Status</label>
                  <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value as ClinicalPostingStatus }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none">
                    {(['UPCOMING', 'ACTIVE', 'COMPLETED', 'CANCELLED'] as ClinicalPostingStatus[]).map(s => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Students multi-select */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                  Assigned Students ({form.studentIds.length} selected)
                </label>
                <div className="max-h-40 overflow-y-auto border border-slate-200 dark:border-slate-600 rounded-lg divide-y divide-slate-100 dark:divide-slate-700">
                  {students.map(s => (
                    <label key={s.id} className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-700/50 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.studentIds.includes(s.id)}
                        onChange={e => {
                          setForm(f => ({
                            ...f,
                            studentIds: e.target.checked
                              ? [...f.studentIds, s.id]
                              : f.studentIds.filter(id => id !== s.id)
                          }));
                        }}
                        className="rounded"
                      />
                      <span className="text-sm text-slate-700 dark:text-slate-300">{s.name}</span>
                      <span className="text-xs text-slate-400">{s.id}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Notes</label>
                <textarea value={form.notes || ''} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                  rows={3} placeholder="Any additional instructions..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none resize-none" />
              </div>
            </div>

            <div className="p-6 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-3">
              <button onClick={() => setShowModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-400 hover:bg-slate-50 transition">
                Cancel
              </button>
              <button onClick={handleSave} disabled={saving} className="px-6 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-medium transition disabled:opacity-50">
                {saving ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : null}
                {editingPosting ? 'Save Changes' : 'Create Posting'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Allocation Panel */}
      {allocationPosting && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700 flex justify-between items-center">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">Allocate Students</h2>
                <p className="text-sm text-slate-500">{allocationPosting.hospitalName} — {allocationPosting.wardName}</p>
              </div>
              <button onClick={() => setAllocationPosting(null)} className="text-slate-400 hover:text-slate-600 transition">
                <i className="fa-solid fa-xmark text-xl"></i>
              </button>
            </div>
            <div className="p-6 space-y-5">
              {/* Quick status change */}
              <div className="flex items-center gap-3">
                <span className="text-xs font-bold text-slate-500 uppercase">Posting Status:</span>
                <select
                  value={allocationPosting.status}
                  onChange={e => {
                    const newStatus = e.target.value as ClinicalPostingStatus;
                    handleQuickStatusChange(allocationPosting.id, newStatus);
                    setAllocationPosting(prev => prev ? { ...prev, status: newStatus } : null);
                  }}
                  className="px-2 py-1 text-sm rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                >
                  {(['UPCOMING', 'ACTIVE', 'COMPLETED', 'CANCELLED'] as ClinicalPostingStatus[]).map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              {/* Current allocations */}
              <div>
                <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">
                  Allocated Students ({allocations.length})
                </h3>
                {allocLoading ? (
                  <p className="text-slate-400 text-sm text-center py-4">Loading allocations...</p>
                ) : allocations.length === 0 ? (
                  <p className="text-slate-400 text-sm italic">No students allocated yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                    {allocations.map(a => (
                      <div key={a.id} className="flex items-center justify-between px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-700/50">
                        <div>
                          <p className="text-sm font-medium text-slate-900 dark:text-white">{a.studentName}</p>
                          <p className="text-xs text-slate-400">{a.studentId}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            value={a.status}
                            onChange={e => handleUpdateAllocStatus(a.id, e.target.value as ClinicalAllocationStatus)}
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border-0 cursor-pointer ${ALLOC_STATUS_COLORS[a.status]}`}
                          >
                            {(['PENDING', 'CONFIRMED', 'WITHDRAWN'] as ClinicalAllocationStatus[]).map(s => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                          <button
                            onClick={() => handleRemoveAlloc(a.id)}
                            className="text-slate-300 hover:text-red-500 transition"
                            title="Remove"
                          >
                            <i className="fa-solid fa-xmark text-xs"></i>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add student */}
              <div>
                <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">Add Students</h3>

                {/* Search input */}
                <div className="relative mb-2">
                  <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
                  <input
                    value={allocStudentSearch}
                    onChange={e => setAllocStudentSearch(e.target.value)}
                    placeholder="Search by name or ID..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none text-sm"
                  />
                </div>

                {/* Level and Programme filter dropdowns */}
                <div className="flex gap-2 mb-2">
                  <select
                    value={allocLevelFilter}
                    onChange={e => {
                      setAllocLevelFilter(e.target.value === '' ? '' : Number(e.target.value));
                      setSelectedForAlloc(new Set());
                    }}
                    className="flex-1 px-2 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  >
                    <option value="">All Levels</option>
                    {[100, 200, 300, 400].map(lvl => (
                      <option key={lvl} value={lvl}>Level {lvl}</option>
                    ))}
                  </select>
                  <select
                    value={allocProgFilter}
                    onChange={e => {
                      setAllocProgFilter(e.target.value);
                      setSelectedForAlloc(new Set());
                    }}
                    className="flex-1 px-2 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  >
                    <option value="">All Programmes</option>
                    {allocUniquePrograms.map(prog => (
                      <option key={prog} value={prog}>{prog}</option>
                    ))}
                  </select>
                </div>

                {/* Student list with multi-select */}
                <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                  {/* Select All header row */}
                  <div className="flex items-center justify-between px-3 py-2 bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={allocSelectAllChecked}
                        ref={el => { if (el) el.indeterminate = allocSelectAllIndeterminate; }}
                        onChange={e => {
                          if (e.target.checked) {
                            setSelectedForAlloc(prev => {
                              const next = new Set(prev);
                              allocSearchFiltered.forEach(s => next.add(s.id));
                              return next;
                            });
                          } else {
                            setSelectedForAlloc(prev => {
                              const next = new Set(prev);
                              allocSearchFiltered.forEach(s => next.delete(s.id));
                              return next;
                            });
                          }
                        }}
                        className="rounded"
                      />
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                        Select All Visible ({allocSearchFiltered.length})
                      </span>
                    </label>
                    {selectedForAlloc.size > 0 && (
                      <button
                        onClick={handleBulkAllocate}
                        disabled={allocSaving}
                        className="flex items-center gap-1.5 px-3 py-1 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg transition disabled:opacity-50"
                      >
                        {allocSaving ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-user-plus"></i>}
                        Allocate Selected ({selectedForAlloc.size})
                      </button>
                    )}
                  </div>

                  {/* Student rows */}
                  <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700">
                    {allocSearchFiltered.length === 0 ? (
                      <p className="text-slate-400 text-sm text-center py-4">
                        {students.filter(s => s.status === 'Active').length === 0
                          ? 'No active students found.'
                          : 'No matching students (not already allocated).'}
                      </p>
                    ) : (
                      allocSearchFiltered.map(s => (
                        <div
                          key={s.id}
                          className="flex items-center gap-2 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-700/50"
                        >
                          <input
                            type="checkbox"
                            checked={selectedForAlloc.has(s.id)}
                            onChange={e => {
                              setSelectedForAlloc(prev => {
                                const next = new Set(prev);
                                e.target.checked ? next.add(s.id) : next.delete(s.id);
                                return next;
                              });
                            }}
                            className="rounded flex-shrink-0"
                          />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{s.name}</p>
                            <p className="text-xs text-slate-400">{s.id}{s.program ? ` · ${s.program}` : ''}{s.level ? ` · Lvl ${s.level}` : ''}</p>
                          </div>
                          <button
                            onClick={() => handleAllocateStudent(s)}
                            disabled={allocSaving}
                            title="Add individually"
                            className="text-brand-500 hover:text-brand-700 transition flex-shrink-0 disabled:opacity-50"
                          >
                            <i className="fa-solid fa-plus text-xs"></i>
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
            <div className="p-6 border-t border-slate-200 dark:border-slate-700 flex justify-end">
              <button
                onClick={() => setAllocationPosting(null)}
                className="px-6 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-medium transition"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm */}
      {deleteId && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-sm p-6 text-center space-y-4">
            <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center mx-auto">
              <i className="fa-solid fa-trash text-red-600"></i>
            </div>
            <h3 className="font-bold text-slate-900 dark:text-white">Delete Posting?</h3>
            <p className="text-sm text-slate-500">This will permanently remove the posting. Students assigned to it will no longer see it.</p>
            <div className="flex gap-3">
              <button onClick={() => setDeleteId(null)} className="flex-1 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-600 text-slate-600 hover:bg-slate-50 transition">
                Cancel
              </button>
              <button onClick={handleDelete} disabled={deleting} className="flex-1 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium transition disabled:opacity-50">
                {deleting ? <i className="fa-solid fa-spinner fa-spin"></i> : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ClinicalPostings;
