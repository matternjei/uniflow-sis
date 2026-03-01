import React, { useState, useEffect } from 'react';
import {
  ClinicalSkillDefinition, ClinicalSkillLog, ClinicalPosting, UserRole
} from '../types';
import {
  getSkillDefinitions, addSkillDefinition, updateSkillDefinition, deleteSkillDefinition,
  addSkillLog, getStudentSkillProgress, fetchStudentClinicalPostings,
  fetchClinicalPostings, signOffSkillLog,
} from '../services/firebaseService';
import { useAuth } from '../context/AuthContext';

type Tab = 'logbook' | 'definitions';

const SKILL_CATEGORIES = [
  'Basic Nursing', 'Midwifery', 'Critical Care', 'Surgical Nursing',
  'Paediatric Nursing', 'Community Health', 'Mental Health', 'Other'
];

const SkillsLogbook: React.FC = () => {
  const { user } = useAuth();
  const isStudent = user?.role === UserRole.STUDENT;
  const canManageDefs = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD;
  const canSignOff = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD || user?.role === UserRole.TUTOR;

  const [activeTab, setActiveTab] = useState<Tab>('logbook');
  const [definitions, setDefinitions] = useState<ClinicalSkillDefinition[]>([]);
  const [skillLogs, setSkillLogs] = useState<ClinicalSkillLog[]>([]);
  const [postings, setPostings] = useState<ClinicalPosting[]>([]);
  const [loading, setLoading] = useState(true);

  // Student view — add log modal
  const [showAddLog, setShowAddLog] = useState(false);
  const [logForm, setLogForm] = useState({
    skillId: '',
    postingId: '',
    date: new Date().toISOString().split('T')[0],
    supervisorName: '',
    notes: '',
  });
  const [logSaving, setLogSaving] = useState(false);

  // Admin view — definition modal
  const [showDefModal, setShowDefModal] = useState(false);
  const [editingDefId, setEditingDefId] = useState<string | null>(null);
  const [defForm, setDefForm] = useState<Omit<ClinicalSkillDefinition, 'id' | 'createdAt'>>({
    name: '',
    category: SKILL_CATEGORIES[0],
    description: '',
    minPerformances: 3,
    isActive: true,
  });
  const [defSaving, setDefSaving] = useState(false);
  const [deletingDefId, setDeletingDefId] = useState<string | null>(null);

  // Category filter
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [defs, studentPostings, allPostings] = await Promise.all([
        getSkillDefinitions(),
        isStudent && user ? fetchStudentClinicalPostings(user.id) : Promise.resolve([]),
        !isStudent ? fetchClinicalPostings() : Promise.resolve([]),
      ]);
      setDefinitions(defs.filter(d => d.isActive).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)));
      setPostings(isStudent ? (studentPostings as ClinicalPosting[]) : (allPostings as ClinicalPosting[]));

      if (user && isStudent) {
        const logs = await getStudentSkillProgress(user.id);
        setSkillLogs(logs);
      }
    } catch (e) {
      console.error('Failed to load skills data:', e);
    } finally {
      setLoading(false);
    }
  };

  // ── Student: Add Skill Log ────────────────────────────────────────────────

  const handleAddLog = async () => {
    if (!user || !logForm.skillId || !logForm.postingId || !logForm.supervisorName) return;
    const skillDef = definitions.find(d => d.id === logForm.skillId);
    if (!skillDef) return;
    setLogSaving(true);
    try {
      const id = `sl_${user.id}_${logForm.skillId}_${Date.now()}`;
      await addSkillLog({
        id,
        studentId: user.id,
        skillId: logForm.skillId,
        skillName: skillDef.name,
        postingId: logForm.postingId,
        date: logForm.date,
        supervisorName: logForm.supervisorName,
        notes: logForm.notes || undefined,
        isSignedOff: false,
      });
      setShowAddLog(false);
      setLogForm({ skillId: '', postingId: '', date: new Date().toISOString().split('T')[0], supervisorName: '', notes: '' });
      const logs = await getStudentSkillProgress(user.id);
      setSkillLogs(logs);
    } catch (e) {
      console.error('Failed to add skill log:', e);
    } finally {
      setLogSaving(false);
    }
  };

  // ── Admin/HOD: Skill Definition CRUD ─────────────────────────────────────

  const openAddDef = () => {
    setEditingDefId(null);
    setDefForm({ name: '', category: SKILL_CATEGORIES[0], description: '', minPerformances: 3, isActive: true });
    setShowDefModal(true);
  };

  const openEditDef = (def: ClinicalSkillDefinition) => {
    setEditingDefId(def.id);
    const { id: _id, createdAt: _ca, ...rest } = def;
    setDefForm(rest);
    setShowDefModal(true);
  };

  const handleSaveDef = async () => {
    if (!defForm.name.trim()) return;
    setDefSaving(true);
    try {
      if (editingDefId) {
        await updateSkillDefinition(editingDefId, defForm);
      } else {
        await addSkillDefinition(defForm);
      }
      setShowDefModal(false);
      await loadData();
    } catch (e) {
      console.error('Failed to save definition:', e);
    } finally {
      setDefSaving(false);
    }
  };

  const handleDeleteDef = async (id: string) => {
    if (!confirm('Delete this skill definition?')) return;
    setDeletingDefId(id);
    try {
      await deleteSkillDefinition(id);
      await loadData();
    } catch (e) {
      console.error('Failed to delete definition:', e);
    } finally {
      setDeletingDefId(null);
    }
  };

  // ── Progress helpers (student) ────────────────────────────────────────────

  const getLogsForSkill = (skillId: string) =>
    skillLogs.filter(l => l.skillId === skillId);

  const getSignedOffCount = (skillId: string) =>
    skillLogs.filter(l => l.skillId === skillId && l.isSignedOff).length;

  const categories = ['ALL', ...Array.from(new Set(definitions.map(d => d.category)))];

  const filteredDefs = categoryFilter === 'ALL'
    ? definitions
    : definitions.filter(d => d.category === categoryFilter);

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
      <p className="text-slate-500 font-medium">Loading skills logbook...</p>
    </div>
  );

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Clinical Skills Logbook</h1>
          <p className="text-slate-500">
            {isStudent ? 'Track your clinical skill performances and sign-offs.' : 'Manage skill definitions and review student logs.'}
          </p>
        </div>
        <div className="flex gap-2">
          {isStudent && (
            <button
              onClick={() => setShowAddLog(true)}
              className="flex items-center gap-2 bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 rounded-lg font-medium transition"
            >
              <i className="fa-solid fa-plus"></i>
              Log Performance
            </button>
          )}
          {canManageDefs && (
            <button
              onClick={() => setActiveTab(t => t === 'logbook' ? 'definitions' : 'logbook')}
              className="flex items-center gap-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 px-4 py-2 rounded-lg font-medium transition"
            >
              <i className={`fa-solid ${activeTab === 'logbook' ? 'fa-list-check' : 'fa-book'}`}></i>
              {activeTab === 'logbook' ? 'Manage Definitions' : 'View Logbook'}
            </button>
          )}
        </div>
      </div>

      {/* Category filter pills */}
      {activeTab === 'logbook' && (
        <div className="flex flex-wrap gap-2">
          {categories.map(cat => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1 text-xs font-semibold rounded-full border transition ${
                categoryFilter === cat
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-brand-400'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {/* ── LOGBOOK TAB ─────────────────────────────────────────────────────── */}
      {activeTab === 'logbook' && (
        <>
          {filteredDefs.length === 0 ? (
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-12 text-center">
              <i className="fa-solid fa-stethoscope text-4xl text-slate-300 mb-4"></i>
              <p className="text-slate-500">No skill definitions found.</p>
              {canManageDefs && (
                <button onClick={openAddDef} className="mt-2 text-brand-600 text-sm font-medium hover:underline">
                  Add the first skill definition
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredDefs.map(def => {
                const logs = getLogsForSkill(def.id);
                const signedOff = getSignedOffCount(def.id);
                const pct = def.minPerformances > 0
                  ? Math.min(100, Math.round((logs.length / def.minPerformances) * 100))
                  : 100;
                const isComplete = signedOff > 0;

                return (
                  <div
                    key={def.id}
                    className={`bg-white dark:bg-slate-800 rounded-xl border p-5 space-y-3 ${
                      isComplete
                        ? 'border-emerald-200 dark:border-emerald-800'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="flex items-center gap-2 mb-0.5">
                          <h3 className="font-semibold text-slate-900 dark:text-white">{def.name}</h3>
                          {isComplete && (
                            <span className="bg-emerald-100 text-emerald-700 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full">
                              Signed Off
                            </span>
                          )}
                        </div>
                        <span className="text-xs text-slate-400 font-medium">{def.category}</span>
                      </div>
                      {isStudent && (
                        <span className="text-xs font-bold text-slate-500">
                          {logs.length}/{def.minPerformances} performed
                        </span>
                      )}
                    </div>

                    {def.description && (
                      <p className="text-xs text-slate-500">{def.description}</p>
                    )}

                    {isStudent && (
                      <>
                        {/* Progress bar */}
                        <div className="space-y-1">
                          <div className="w-full bg-slate-100 dark:bg-slate-700 rounded-full h-2">
                            <div
                              className={`h-2 rounded-full transition-all duration-500 ${
                                isComplete ? 'bg-emerald-500' : pct >= 100 ? 'bg-amber-500' : 'bg-brand-500'
                              }`}
                              style={{ width: `${pct}%` }}
                            ></div>
                          </div>
                          <p className="text-[10px] text-slate-400">
                            {pct}% towards required {def.minPerformances} performance{def.minPerformances !== 1 ? 's' : ''}
                          </p>
                        </div>

                        {/* Logs list */}
                        {logs.length > 0 && (
                          <div className="space-y-1.5 max-h-32 overflow-y-auto">
                            {logs.sort((a, b) => b.date.localeCompare(a.date)).map(log => (
                              <div key={log.id} className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-700/50 rounded-lg px-2 py-1.5">
                                <div>
                                  <span className="text-slate-700 dark:text-slate-300 font-medium">{log.date}</span>
                                  <span className="text-slate-400 mx-1">·</span>
                                  <span className="text-slate-500">{log.supervisorName}</span>
                                </div>
                                <span className={`font-bold uppercase text-[9px] px-1.5 py-0.5 rounded-full ${
                                  log.isSignedOff ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'
                                }`}>
                                  {log.isSignedOff ? 'Signed' : 'Pending'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ── DEFINITIONS TAB (admin) ──────────────────────────────────────────── */}
      {activeTab === 'definitions' && canManageDefs && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={openAddDef}
              className="flex items-center gap-2 bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 rounded-lg font-medium transition"
            >
              <i className="fa-solid fa-plus"></i>
              Add Skill
            </button>
          </div>

          {definitions.length === 0 ? (
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-12 text-center">
              <i className="fa-solid fa-stethoscope text-4xl text-slate-300 mb-4"></i>
              <p className="text-slate-500">No skill definitions yet.</p>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-900/50">
                    <tr>
                      <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Skill Name</th>
                      <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Category</th>
                      <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Min Performances</th>
                      <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Status</th>
                      <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {definitions.concat(
                      // also show inactive defs for admin
                      [] // we already have all defs, just show them
                    ).map(def => (
                      <tr key={def.id} className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 ${!def.isActive ? 'opacity-50' : ''}`}>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900 dark:text-white">{def.name}</p>
                          {def.description && <p className="text-xs text-slate-400 truncate max-w-xs">{def.description}</p>}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{def.category}</td>
                        <td className="px-4 py-3 text-center font-bold text-slate-700 dark:text-slate-300">{def.minPerformances}</td>
                        <td className="px-4 py-3 text-center">
                          <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${def.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                            {def.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <div className="flex justify-center gap-2">
                            <button onClick={() => openEditDef(def)} className="text-slate-400 hover:text-brand-600 transition">
                              <i className="fa-solid fa-pen-to-square"></i>
                            </button>
                            <button
                              onClick={() => handleDeleteDef(def.id)}
                              disabled={deletingDefId === def.id}
                              className="text-slate-400 hover:text-red-500 transition disabled:opacity-50"
                            >
                              <i className={deletingDefId === def.id ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-trash'}></i>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Add Log Modal (student) */}
      {showAddLog && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-lg">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700 flex justify-between items-center">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Log Skill Performance</h2>
              <button onClick={() => setShowAddLog(false)} className="text-slate-400 hover:text-slate-600 transition">
                <i className="fa-solid fa-xmark text-xl"></i>
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Skill *</label>
                <select
                  value={logForm.skillId}
                  onChange={e => setLogForm(f => ({ ...f, skillId: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                >
                  <option value="">— Select skill —</option>
                  {definitions.map(d => (
                    <option key={d.id} value={d.id}>{d.name} ({d.category})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Posting / Placement *</label>
                <select
                  value={logForm.postingId}
                  onChange={e => setLogForm(f => ({ ...f, postingId: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                >
                  <option value="">— Select posting —</option>
                  {postings.map(p => (
                    <option key={p.id} value={p.id}>{p.hospitalName} — {p.wardName}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Date *</label>
                  <input
                    type="date"
                    value={logForm.date}
                    onChange={e => setLogForm(f => ({ ...f, date: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Supervisor Name *</label>
                  <input
                    value={logForm.supervisorName}
                    onChange={e => setLogForm(f => ({ ...f, supervisorName: e.target.value }))}
                    placeholder="Ward supervisor"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Notes</label>
                <textarea
                  value={logForm.notes}
                  onChange={e => setLogForm(f => ({ ...f, notes: e.target.value }))}
                  rows={2}
                  placeholder="Optional reflection or details..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none resize-none"
                />
              </div>
            </div>
            <div className="p-6 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-3">
              <button onClick={() => setShowAddLog(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-400 hover:bg-slate-50 transition">
                Cancel
              </button>
              <button
                onClick={handleAddLog}
                disabled={logSaving || !logForm.skillId || !logForm.postingId || !logForm.supervisorName}
                className="px-6 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-medium transition disabled:opacity-50"
              >
                {logSaving ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : null}
                Save Log
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Definition Add/Edit Modal */}
      {showDefModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-lg">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700 flex justify-between items-center">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {editingDefId ? 'Edit Skill Definition' : 'Add Skill Definition'}
              </h2>
              <button onClick={() => setShowDefModal(false)} className="text-slate-400 hover:text-slate-600 transition">
                <i className="fa-solid fa-xmark text-xl"></i>
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Skill Name *</label>
                <input
                  value={defForm.name}
                  onChange={e => setDefForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. IV Cannulation, Wound Dressing"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Category *</label>
                  <select
                    value={defForm.category}
                    onChange={e => setDefForm(f => ({ ...f, category: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  >
                    {SKILL_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Min Performances *</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={defForm.minPerformances}
                    onChange={e => setDefForm(f => ({ ...f, minPerformances: parseInt(e.target.value) || 1 }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Description</label>
                <textarea
                  value={defForm.description || ''}
                  onChange={e => setDefForm(f => ({ ...f, description: e.target.value }))}
                  rows={2}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none resize-none"
                />
              </div>
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={defForm.isActive}
                  onChange={e => setDefForm(f => ({ ...f, isActive: e.target.checked }))}
                  className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300 font-medium">Skill is active (visible to students)</span>
              </label>
            </div>
            <div className="p-6 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-3">
              <button onClick={() => setShowDefModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-400 hover:bg-slate-50 transition">
                Cancel
              </button>
              <button
                onClick={handleSaveDef}
                disabled={defSaving || !defForm.name.trim()}
                className="px-6 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-medium transition disabled:opacity-50"
              >
                {defSaving ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : null}
                {editingDefId ? 'Save Changes' : 'Add Skill'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SkillsLogbook;
