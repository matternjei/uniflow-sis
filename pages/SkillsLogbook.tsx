import React, { useState, useEffect } from 'react';
import {
  ClinicalSkillDefinition, ClinicalSkillLog, ClinicalPosting, UserRole
} from '../types';
import {
    getSkillDefinitions,
    addSkillDefinition,
    updateSkillDefinition,
    deleteSkillDefinition,
    addSkillLog,
    getStudentSkillProgress,
    fetchClinicalPostings,
    signOffSkillLog,
    fetchStudentClinicalPostings,
} from '../services/dataService';
import { useAuth } from '../context/AuthContext';
import { PageHeader, Card, Badge, Button, Modal, EmptyState, PageLoader } from '../components/ui';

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

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <PageHeader
        title="Clinical Skills Logbook"
        subtitle={isStudent ? 'Track your clinical skill performances and sign-offs.' : 'Manage skill definitions and review student logs.'}
        actions={
          <div className="flex gap-2">
            {isStudent && (
              <Button
                variant="primary"
                onClick={() => setShowAddLog(true)}
                icon={<i className="fa-solid fa-plus"></i>}
              >
                Log Performance
              </Button>
            )}
            {canManageDefs && (
              <Button
                variant="secondary"
                onClick={() => setActiveTab(t => t === 'logbook' ? 'definitions' : 'logbook')}
                icon={<i className={`fa-solid ${activeTab === 'logbook' ? 'fa-list-check' : 'fa-book'}`}></i>}
              >
                {activeTab === 'logbook' ? 'Manage Definitions' : 'View Logbook'}
              </Button>
            )}
          </div>
        }
      />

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
            <EmptyState
              icon={<i className="fa-solid fa-stethoscope text-4xl text-slate-300"></i>}
              title="No Skill Definitions Found"
              description={canManageDefs ? undefined : undefined}
              actionLabel={canManageDefs ? 'Add the first skill definition' : undefined}
              onAction={canManageDefs ? openAddDef : undefined}
            />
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
                  <Card
                    key={def.id}
                    className={`p-5 space-y-3 ${
                      isComplete
                        ? '!border-emerald-200 dark:!border-emerald-800'
                        : ''
                    }`}
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="flex items-center gap-2 mb-0.5">
                          <h3 className="font-semibold text-slate-900 dark:text-white">{def.name}</h3>
                          {isComplete && (
                            <Badge variant="success" size="sm">Signed Off</Badge>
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
                                <Badge variant={log.isSignedOff ? 'success' : 'neutral'} size="sm">
                                  {log.isSignedOff ? 'Signed' : 'Pending'}
                                </Badge>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </Card>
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
            <Button
              variant="primary"
              onClick={openAddDef}
              icon={<i className="fa-solid fa-plus"></i>}
            >
              Add Skill
            </Button>
          </div>

          {definitions.length === 0 ? (
            <EmptyState
              icon={<i className="fa-solid fa-stethoscope text-4xl text-slate-300"></i>}
              title="No Skill Definitions Yet"
            />
          ) : (
            <Card padding="none">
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
                          <Badge variant={def.isActive ? 'success' : 'neutral'} size="sm">
                            {def.isActive ? 'Active' : 'Inactive'}
                          </Badge>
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
            </Card>
          )}
        </div>
      )}

      {/* Add Log Modal (student) */}
      <Modal
        isOpen={showAddLog}
        onClose={() => setShowAddLog(false)}
        title="Log Skill Performance"
        size="md"
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setShowAddLog(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={handleAddLog}
              disabled={logSaving || !logForm.skillId || !logForm.postingId || !logForm.supervisorName}
              loading={logSaving}
            >
              Save Log
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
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
      </Modal>

      {/* Definition Add/Edit Modal */}
      <Modal
        isOpen={showDefModal}
        onClose={() => setShowDefModal(false)}
        title={editingDefId ? 'Edit Skill Definition' : 'Add Skill Definition'}
        size="md"
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setShowDefModal(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={handleSaveDef}
              disabled={defSaving || !defForm.name.trim()}
              loading={defSaving}
            >
              {editingDefId ? 'Save Changes' : 'Add Skill'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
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
      </Modal>
    </div>
  );
};

export default SkillsLogbook;
