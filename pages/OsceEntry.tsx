import React, { useState, useEffect } from 'react';
import { OsceStation, OsceScore, CourseOffering, Student, UserRole } from '../types';
import {
    getAllOsceStations,
    addOsceStation,
    updateOsceStation,
    deleteOsceStation,
    saveOsceScore,
    getOsceScoresForMount,
    fetchStudents,
    calculateOsceTotal,
    fetchActiveCoursesForEntry,
} from '../services/dataService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { PageHeader, Card, Badge, Button, Modal, EmptyState, PageLoader } from '../components/ui';

type Tab = 'entry' | 'stations';

const OsceEntry: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const canManage = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD;
  const canEnter  = canManage || user?.role === UserRole.TUTOR;

  const [activeTab, setActiveTab] = useState<Tab>('entry');

  // Data
  const [stations, setStations]       = useState<OsceStation[]>([]);
  const [courses, setCourses]          = useState<CourseOffering[]>([]);
  const [students, setStudents]        = useState<Student[]>([]);
  const [scores, setScores]            = useState<OsceScore[]>([]);
  const [loading, setLoading]          = useState(true);

  // Selections
  const [selectedMount, setSelectedMount] = useState<string>('');
  const [saving, setSaving]               = useState(false);

  // Local score grid: { [studentId]: { [stationId]: score } }
  const [scoreGrid, setScoreGrid] = useState<Record<string, Record<string, string>>>({});

  // Station modal
  const [showStationModal, setShowStationModal] = useState(false);
  const [editingStationId, setEditingStationId] = useState<string | null>(null);
  const [stationForm, setStationForm] = useState<Omit<OsceStation, 'id' | 'createdAt'>>({
    name: '', description: '', maxScore: 20, isActive: true
  });
  const [stationSaving, setStationSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // OSCE total display
  const [totals, setTotals] = useState<Record<string, number | null>>({});

  useEffect(() => {
    loadInit();
  }, []);

  useEffect(() => {
    if (selectedMount) loadScoresForMount();
  }, [selectedMount]);

  const loadInit = async () => {
    setLoading(true);
    try {
      const [stationData, allStudents, mountedCourses] = await Promise.all([
        getAllOsceStations(),
        fetchStudents(),
        user ? fetchActiveCoursesForEntry(user.role, user.id) : Promise.resolve([]),
      ]);
      setStations(stationData.filter(s => s.isActive));
      setStudents(allStudents);
      setCourses(mountedCourses);
    } catch (e) {
      console.error('OsceEntry init failed:', e);
    } finally {
      setLoading(false);
    }
  };

  const loadScoresForMount = async () => {
    if (!selectedMount) return;
    try {
      const existing = await getOsceScoresForMount(selectedMount);
      setScores(existing);

      // Pre-populate grid
      const grid: Record<string, Record<string, string>> = {};
      for (const score of existing) {
        if (!grid[score.studentId]) grid[score.studentId] = {};
        grid[score.studentId][score.stationId] = String(score.score);
      }
      setScoreGrid(grid);
    } catch (e) {
      console.error('Failed to load OSCE scores:', e);
    }
  };

  const selectedCourse = courses.find(c => c.id === selectedMount);

  // Students enrolled in selected course (all students if no mount selected)
  const enrolledStudentIds = selectedCourse
    ? scores.map(s => s.studentId)  // students who already have scores
    : [];

  const displayStudents = selectedMount
    ? students // show all students; non-scored ones will have empty cells
    : [];

  const handleCellChange = (studentId: string, stationId: string, value: string) => {
    setScoreGrid(prev => ({
      ...prev,
      [studentId]: { ...(prev[studentId] || {}), [stationId]: value },
    }));
  };

  const handleSaveScores = async () => {
    if (!user || !selectedMount) return;
    setSaving(true);
    try {
      const mountStations = stations; // all active stations
      for (const student of displayStudents) {
        for (const station of mountStations) {
          const raw = scoreGrid[student.id]?.[station.id];
          if (raw === undefined || raw === '') continue;
          const scoreVal = parseFloat(raw);
          if (isNaN(scoreVal)) continue;
          const clipped = Math.min(scoreVal, station.maxScore);
          const scoreDoc: Omit<OsceScore, 'createdAt'> = {
            id: `osce_${selectedMount}_${student.id}_${station.id}`,
            studentId: student.id,
            studentName: student.name,
            stationId: station.id,
            stationName: station.name,
            score: clipped,
            maxScore: station.maxScore,
            mountId: selectedMount,
            semesterId: selectedCourse?.semester,
            examinerName: user.name,
          };
          await saveOsceScore(scoreDoc);
        }
      }

      // Recalculate totals
      const newTotals: Record<string, number | null> = {};
      for (const student of displayStudents) {
        newTotals[student.id] = await calculateOsceTotal(student.id, selectedMount);
      }
      setTotals(newTotals);

      showToast('OSCE scores saved successfully.', 'success');
      await loadScoresForMount();
    } catch (e) {
      console.error('Failed to save OSCE scores:', e);
      showToast('Failed to save scores. Please try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Station CRUD
  const openAddStation = () => {
    setEditingStationId(null);
    setStationForm({ name: '', description: '', maxScore: 20, isActive: true });
    setShowStationModal(true);
  };

  const openEditStation = (s: OsceStation) => {
    setEditingStationId(s.id);
    const { id: _id, createdAt: _ca, ...rest } = s;
    setStationForm(rest);
    setShowStationModal(true);
  };

  const handleSaveStation = async () => {
    if (!stationForm.name.trim()) return;
    setStationSaving(true);
    try {
      if (editingStationId) {
        await updateOsceStation(editingStationId, stationForm);
      } else {
        await addOsceStation(stationForm);
      }
      setShowStationModal(false);
      await loadInit();
    } catch (e) {
      console.error('Failed to save station:', e);
    } finally {
      setStationSaving(false);
    }
  };

  const handleDeleteStation = async (id: string) => {
    if (!confirm('Delete this OSCE station?')) return;
    setDeletingId(id);
    try {
      await deleteOsceStation(id);
      await loadInit();
    } catch (e) {
      console.error('Failed to delete station:', e);
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <PageHeader
        title="OSCE Score Entry"
        subtitle="Objective Structured Clinical Examination — manage stations and enter student scores."
        actions={
          canManage ? (
            <Button
              variant="secondary"
              onClick={() => setActiveTab(t => t === 'entry' ? 'stations' : 'entry')}
              icon={<i className={`fa-solid ${activeTab === 'entry' ? 'fa-map-pin' : 'fa-table'}`}></i>}
            >
              {activeTab === 'entry' ? 'Manage Stations' : 'Score Entry'}
            </Button>
          ) : undefined
        }
      />

      {/* ── SCORE ENTRY TAB ──────────────────────────────────────────────────── */}
      {activeTab === 'entry' && (
        <div className="space-y-4">
          {/* Course selector */}
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="flex-1">
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Course / Mount</label>
              <select
                value={selectedMount}
                onChange={e => setSelectedMount(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none text-sm"
              >
                <option value="">— Select a course —</option>
                {courses.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.course.code} — {c.course.title} ({c.semester} {c.year}/{c.year + 1})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!selectedMount ? (
            <EmptyState
              icon={<i className="fa-solid fa-clipboard-list text-4xl text-slate-300"></i>}
              title="No Course Selected"
              description="Select a course above to enter OSCE scores."
            />
          ) : stations.length === 0 ? (
            <EmptyState
              icon={<i className="fa-solid fa-map-pin text-4xl text-slate-300"></i>}
              title="No OSCE Stations Configured"
              actionLabel={canManage ? 'Add stations first' : undefined}
              onAction={canManage ? () => setActiveTab('stations') : undefined}
            />
          ) : (
            <Card padding="none">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-900/50">
                    <tr>
                      <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase sticky left-0 bg-slate-50 dark:bg-slate-900/50 z-10">Student</th>
                      {stations.map(station => (
                        <th key={station.id} className="text-center px-3 py-3 text-xs font-bold text-slate-500 uppercase whitespace-nowrap">
                          {station.name}
                          <span className="block font-normal text-slate-400">/{station.maxScore}</span>
                        </th>
                      ))}
                      <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Total %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {displayStudents.map(student => (
                      <tr key={student.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="px-4 py-2 sticky left-0 bg-white dark:bg-slate-800 z-10">
                          <p className="font-medium text-slate-900 dark:text-white">{student.name}</p>
                          <p className="text-xs text-slate-400">{student.id}</p>
                        </td>
                        {stations.map(station => (
                          <td key={station.id} className="px-2 py-2 text-center">
                            {canEnter ? (
                              <input
                                type="number"
                                min={0}
                                max={station.maxScore}
                                value={scoreGrid[student.id]?.[station.id] ?? ''}
                                onChange={e => handleCellChange(student.id, station.id, e.target.value)}
                                className="w-16 px-2 py-1 text-center text-sm rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-1 focus:ring-brand-500 focus:outline-none"
                              />
                            ) : (
                              <span className="text-slate-700 dark:text-slate-300">
                                {scoreGrid[student.id]?.[station.id] ?? '—'}
                              </span>
                            )}
                          </td>
                        ))}
                        <td className="px-4 py-2 text-center">
                          {totals[student.id] !== undefined && totals[student.id] !== null ? (
                            <span className={`font-bold text-sm ${
                              (totals[student.id] ?? 0) >= 50 ? 'text-emerald-600' : 'text-red-600'
                            }`}>
                              {totals[student.id]}%
                            </span>
                          ) : (
                            <span className="text-slate-300 text-sm">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Footer */}
              {canEnter && (
                <div className="px-4 py-4 border-t border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 flex items-center justify-between">
                  <p className="text-xs text-slate-400">
                    Scores are capped at each station's maximum. Click "Calculate Totals" to refresh the % column.
                  </p>
                  <div className="flex gap-3">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        const newTotals: Record<string, number | null> = {};
                        for (const s of displayStudents) {
                          newTotals[s.id] = await calculateOsceTotal(s.id, selectedMount);
                        }
                        setTotals(newTotals);
                      }}
                      icon={<i className="fa-solid fa-calculator"></i>}
                    >
                      Calculate Totals
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleSaveScores}
                      disabled={saving}
                      loading={saving}
                      icon={saving ? undefined : <i className="fa-solid fa-floppy-disk"></i>}
                    >
                      Save All Scores
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {/* ── STATIONS TAB ─────────────────────────────────────────────────────── */}
      {activeTab === 'stations' && canManage && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button
              variant="primary"
              onClick={openAddStation}
              icon={<i className="fa-solid fa-plus"></i>}
            >
              Add Station
            </Button>
          </div>

          {stations.length === 0 ? (
            <EmptyState
              icon={<i className="fa-solid fa-map-pin text-4xl text-slate-300"></i>}
              title="No OSCE Stations Yet"
              description="Add stations to start scoring."
            />
          ) : (
            <Card padding="none">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-900/50">
                  <tr>
                    <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Station</th>
                    <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Description</th>
                    <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Max Score</th>
                    <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Status</th>
                    <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {stations.map(s => (
                    <tr key={s.id} className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 ${!s.isActive ? 'opacity-50' : ''}`}>
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{s.name}</td>
                      <td className="px-4 py-3 text-slate-500 text-xs max-w-xs truncate">{s.description || '—'}</td>
                      <td className="px-4 py-3 text-center font-bold text-slate-700 dark:text-slate-300">{s.maxScore}</td>
                      <td className="px-4 py-3 text-center">
                        <Badge variant={s.isActive ? 'success' : 'neutral'} size="sm">
                          {s.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex justify-center gap-2">
                          <button onClick={() => openEditStation(s)} className="text-slate-400 hover:text-brand-600 transition">
                            <i className="fa-solid fa-pen-to-square"></i>
                          </button>
                          <button
                            onClick={() => handleDeleteStation(s.id)}
                            disabled={deletingId === s.id}
                            className="text-slate-400 hover:text-red-500 transition disabled:opacity-50"
                          >
                            <i className={deletingId === s.id ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-trash'}></i>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      )}

      {/* Station Modal */}
      <Modal
        isOpen={showStationModal}
        onClose={() => setShowStationModal(false)}
        title={editingStationId ? 'Edit OSCE Station' : 'Add OSCE Station'}
        size="md"
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setShowStationModal(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={handleSaveStation}
              disabled={stationSaving || !stationForm.name.trim()}
              loading={stationSaving}
            >
              {editingStationId ? 'Save Changes' : 'Add Station'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Station Name *</label>
            <input
              value={stationForm.name}
              onChange={e => setStationForm(f => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Hand Hygiene, Physical Assessment"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Description</label>
            <textarea
              value={stationForm.description || ''}
              onChange={e => setStationForm(f => ({ ...f, description: e.target.value }))}
              rows={2}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none resize-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Maximum Score *</label>
            <input
              type="number"
              min={1}
              max={100}
              value={stationForm.maxScore}
              onChange={e => setStationForm(f => ({ ...f, maxScore: parseInt(e.target.value) || 1 }))}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
            />
          </div>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={stationForm.isActive}
              onChange={e => setStationForm(f => ({ ...f, isActive: e.target.checked }))}
              className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300 font-medium">Station is active</span>
          </label>
        </div>
      </Modal>
    </div>
  );
};

export default OsceEntry;
