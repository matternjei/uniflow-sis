import React, { useState, useEffect } from 'react';
import { ClinicalFacility, ClinicalFacilityType, UserRole } from '../types';
import {
  getClinicalFacilities,
  addClinicalFacility,
  updateClinicalFacility,
  deleteClinicalFacility,
} from '../services/firebaseService';
import { useAuth } from '../context/AuthContext';

const FACILITY_TYPES: ClinicalFacilityType[] = ['HOSPITAL', 'CLINIC', 'HEALTH_CENTER', 'OTHER'];

const TYPE_LABELS: Record<ClinicalFacilityType, string> = {
  HOSPITAL: 'Hospital',
  CLINIC: 'Clinic',
  HEALTH_CENTER: 'Health Center',
  OTHER: 'Other',
};

const TYPE_COLORS: Record<ClinicalFacilityType, string> = {
  HOSPITAL: 'bg-blue-100 text-blue-700',
  CLINIC: 'bg-emerald-100 text-emerald-700',
  HEALTH_CENTER: 'bg-purple-100 text-purple-700',
  OTHER: 'bg-slate-100 text-slate-600',
};

type FormData = Omit<ClinicalFacility, 'id' | 'createdAt'>;

const EMPTY_FORM: FormData = {
  name: '',
  type: 'HOSPITAL',
  location: '',
  address: '',
  contactName: '',
  contactPhone: '',
  contactEmail: '',
  wards: [],
  isActive: true,
};

const ClinicalFacilities: React.FC = () => {
  const { user } = useAuth();
  const canWrite = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD;

  const [facilities, setFacilities] = useState<ClinicalFacility[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterActive, setFilterActive] = useState<'all' | 'active' | 'inactive'>('all');

  // Modal
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormData>(EMPTY_FORM);
  const [wardInput, setWardInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Delete
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    loadFacilities();
  }, []);

  const loadFacilities = async () => {
    setLoading(true);
    try {
      const data = await getClinicalFacilities();
      setFacilities(data.sort((a, b) => a.name.localeCompare(b.name)));
    } catch (e) {
      console.error('Failed to load facilities:', e);
    } finally {
      setLoading(false);
    }
  };

  const openAdd = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setWardInput('');
    setError('');
    setShowModal(true);
  };

  const openEdit = (f: ClinicalFacility) => {
    setEditingId(f.id);
    const { id: _id, createdAt: _ca, ...rest } = f;
    setForm(rest);
    setWardInput('');
    setError('');
    setShowModal(true);
  };

  const addWard = () => {
    const w = wardInput.trim();
    if (!w) return;
    if (!form.wards.includes(w)) {
      setForm(f => ({ ...f, wards: [...f.wards, w] }));
    }
    setWardInput('');
  };

  const removeWard = (ward: string) => {
    setForm(f => ({ ...f, wards: f.wards.filter(w => w !== ward) }));
  };

  const handleSave = async () => {
    if (!form.name.trim() || !form.location.trim()) {
      setError('Facility name and location are required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (editingId) {
        await updateClinicalFacility(editingId, form);
      } else {
        await addClinicalFacility(form);
      }
      setShowModal(false);
      await loadFacilities();
    } catch (e) {
      setError('Failed to save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (f: ClinicalFacility) => {
    try {
      await updateClinicalFacility(f.id, { isActive: !f.isActive });
      setFacilities(prev => prev.map(x => x.id === f.id ? { ...x, isActive: !x.isActive } : x));
    } catch (e) {
      console.error('Failed to toggle active state:', e);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await deleteClinicalFacility(deleteId);
      setDeleteId(null);
      await loadFacilities();
    } catch (e) {
      console.error('Failed to delete facility:', e);
    } finally {
      setDeleting(false);
    }
  };

  const filtered = facilities.filter(f => {
    const matchesSearch = f.name.toLowerCase().includes(search.toLowerCase()) ||
      f.location.toLowerCase().includes(search.toLowerCase());
    const matchesActive =
      filterActive === 'all' ? true :
      filterActive === 'active' ? f.isActive :
      !f.isActive;
    return matchesSearch && matchesActive;
  });

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
      <p className="text-slate-500 font-medium">Loading clinical facilities...</p>
    </div>
  );

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Clinical Facilities</h1>
          <p className="text-slate-500">Manage hospitals, clinics, and health centers used for clinical postings.</p>
        </div>
        {canWrite && (
          <button
            onClick={openAdd}
            className="flex items-center gap-2 bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 rounded-lg font-medium transition"
          >
            <i className="fa-solid fa-plus"></i>
            Add Facility
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-sm">
          <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search facilities..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none text-sm"
          />
        </div>
        <select
          value={filterActive}
          onChange={e => setFilterActive(e.target.value as 'all' | 'active' | 'inactive')}
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 focus:ring-2 focus:ring-brand-500 focus:outline-none text-sm"
        >
          <option value="all">All Status</option>
          <option value="active">Active Only</option>
          <option value="inactive">Inactive Only</option>
        </select>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {FACILITY_TYPES.map(t => {
          const count = facilities.filter(f => f.type === t && f.isActive).length;
          return (
            <div key={t} className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4">
              <p className="text-xs font-bold text-slate-400 uppercase">{TYPE_LABELS[t]}</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{count}</p>
              <p className="text-xs text-slate-400">active</p>
            </div>
          );
        })}
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-12 text-center">
          <i className="fa-solid fa-hospital text-4xl text-slate-300 mb-4"></i>
          <p className="text-slate-500">No facilities found.</p>
          {canWrite && (
            <button onClick={openAdd} className="mt-3 text-brand-600 text-sm font-medium hover:underline">
              Add the first facility
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/50">
                <tr>
                  <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Facility</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Type</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Location</th>
                  <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Wards</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Contact</th>
                  <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Status</th>
                  {canWrite && <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {filtered.map(f => (
                  <tr key={f.id} className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 ${!f.isActive ? 'opacity-50' : ''}`}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900 dark:text-white">{f.name}</p>
                      {f.address && <p className="text-xs text-slate-400">{f.address}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${TYPE_COLORS[f.type]}`}>
                        {TYPE_LABELS[f.type]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{f.location}</td>
                    <td className="px-4 py-3 text-center">
                      <span className="font-bold text-slate-700 dark:text-slate-300">{f.wards.length}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-500 text-xs">
                      {f.contactName && <p>{f.contactName}</p>}
                      {f.contactPhone && <p>{f.contactPhone}</p>}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {canWrite ? (
                        <button
                          onClick={() => handleToggleActive(f)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            f.isActive
                              ? 'bg-emerald-100 text-emerald-700 hover:bg-red-100 hover:text-red-700'
                              : 'bg-slate-100 text-slate-500 hover:bg-emerald-100 hover:text-emerald-700'
                          } transition`}
                        >
                          {f.isActive ? 'Active' : 'Inactive'}
                        </button>
                      ) : (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${f.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                          {f.isActive ? 'Active' : 'Inactive'}
                        </span>
                      )}
                    </td>
                    {canWrite && (
                      <td className="px-4 py-3 text-center">
                        <div className="flex justify-center gap-2">
                          <button onClick={() => openEdit(f)} className="text-slate-400 hover:text-brand-600 transition" title="Edit">
                            <i className="fa-solid fa-pen-to-square"></i>
                          </button>
                          <button onClick={() => setDeleteId(f.id)} className="text-slate-400 hover:text-red-500 transition" title="Delete">
                            <i className="fa-solid fa-trash"></i>
                          </button>
                        </div>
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
                {editingId ? 'Edit Facility' : 'Add Clinical Facility'}
              </h2>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-600 transition">
                <i className="fa-solid fa-xmark text-xl"></i>
              </button>
            </div>

            <div className="p-6 space-y-4">
              {error && (
                <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 rounded-lg px-4 py-2 text-sm">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Facility Name *</label>
                  <input
                    value={form.name}
                    onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                    placeholder="e.g. Korle Bu Teaching Hospital"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Type *</label>
                  <select
                    value={form.type}
                    onChange={e => setForm(f => ({ ...f, type: e.target.value as ClinicalFacilityType }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  >
                    {FACILITY_TYPES.map(t => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Location / Region *</label>
                  <input
                    value={form.location}
                    onChange={e => setForm(f => ({ ...f, location: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                    placeholder="e.g. Accra, Greater Accra Region"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Address</label>
                  <input
                    value={form.address || ''}
                    onChange={e => setForm(f => ({ ...f, address: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Contact Person</label>
                  <input
                    value={form.contactName || ''}
                    onChange={e => setForm(f => ({ ...f, contactName: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Phone</label>
                  <input
                    value={form.contactPhone || ''}
                    onChange={e => setForm(f => ({ ...f, contactPhone: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Email</label>
                  <input
                    type="email"
                    value={form.contactEmail || ''}
                    onChange={e => setForm(f => ({ ...f, contactEmail: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Wards */}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Wards / Units</label>
                <div className="flex gap-2 mb-2">
                  <input
                    value={wardInput}
                    onChange={e => setWardInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addWard(); } }}
                    placeholder="Type a ward name and press Enter or Add"
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none text-sm"
                  />
                  <button
                    type="button"
                    onClick={addWard}
                    className="px-3 py-2 bg-brand-100 text-brand-700 rounded-lg hover:bg-brand-200 transition text-sm font-medium"
                  >
                    Add
                  </button>
                </div>
                {form.wards.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">No wards added yet.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {form.wards.map(w => (
                      <span key={w} className="flex items-center gap-1 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 px-2 py-1 rounded-full text-xs font-medium">
                        {w}
                        <button onClick={() => removeWard(w)} className="text-slate-400 hover:text-red-500 transition ml-1">
                          <i className="fa-solid fa-xmark text-[10px]"></i>
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Active toggle */}
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={e => setForm(f => ({ ...f, isActive: e.target.checked }))}
                  className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300 font-medium">Facility is active (available for postings)</span>
              </label>
            </div>

            <div className="p-6 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-3">
              <button
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-400 hover:bg-slate-50 transition"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="px-6 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-medium transition disabled:opacity-50"
              >
                {saving ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : null}
                {editingId ? 'Save Changes' : 'Add Facility'}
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
            <h3 className="font-bold text-slate-900 dark:text-white">Delete Facility?</h3>
            <p className="text-sm text-slate-500">This will permanently remove the facility record. Existing postings referencing this facility will not be affected.</p>
            <div className="flex gap-3">
              <button
                onClick={() => setDeleteId(null)}
                className="flex-1 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-600 text-slate-600 hover:bg-slate-50 transition"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="flex-1 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium transition disabled:opacity-50"
              >
                {deleting ? <i className="fa-solid fa-spinner fa-spin"></i> : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ClinicalFacilities;
