import React, { useState, useEffect } from 'react';
import { OsceStation, OsceScore, CourseOffering, Student, UserRole } from '../types';
import {
  getAllOsceStations, addOsceStation, updateOsceStation, deleteOsceStation,
  saveOsceScore, getOsceScoresForMount, calculateOsceTotal,
  fetchStudents, fetchActiveCoursesForEntry,
} from '../services/firebaseService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';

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

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
      <p className="text-slate-500 font-medium">Loading OSCE data...</p>
    </div>
  );

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">OSCE Score Entry</h1>
          <p className="text-slate-500">Objective Structured Clinical Examination — manage stations and enter student scores.</p>
        </div>
        {canManage && (
          <button
            onClick={() => setActiveTab(t => t === 'entry' ? 'stations' : 'entry')}
            className="flex items-center gap-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 px-4 py-2 rounded-lg font-medium transition"
          >
            <i className={`fa-solid ${activeTab === 'entry' ? 'fa-map-pin' : 'fa-table'}`}></i>
            {activeTab === 'entry' ? 'Manage Stations' : 'Score Entry'}
          </button>
        )}
      </div>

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
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-12 text-center">
              <i className="fa-solid fa-clipboard-list text-4xl text-slate-300 mb-4"></i>
              <p className="text-slate-500">Select a course above to enter OSCE scores.</p>
            </div>
          ) : stations.length === 0 ? (
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-12 text-center">
              <i className="fa-solid fa-map-pin text-4xl text-slate-300 mb-4"></i>
              <p className="text-slate-500">No OSCE stations configured.</p>
              {canManage && (
                <button onClick={() => setActiveTab('stations')} className="mt-2 text-brand-600 text-sm font-medium hover:underline">
                  Add stations first
                </button>
              )}
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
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
                    <button
                      onClick={async () => {
                        const newTotals: Record<string, number | null> = {};
                        for (const s of displayStudents) {
                          newTotals[s.id] = await calculateOsceTotal(s.id, selectedMount);
                        }
                        setTotals(newTotals);
                      }}
                      className="flex items-center gap-2 px-4 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 rounded-lg font-medium transition text-sm"
                    >
                      <i className="fa-solid fa-calculator"></i>
                      Calculate Totals
                    </button>
                    <button
                      onClick={handleSaveScores}
                      disabled={saving}
                      className="flex items-center gap-2 bg-brand-600 hover:bg-brand-700 text-white px-6 py-2 rounded-lg font-medium transition disabled:opacity-50 text-sm"
                    >
                      {saving ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-floppy-disk"></i>}
                      Save All Scores
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── STATIONS TAB ─────────────────────────────────────────────────────── */}
      {activeTab === 'stations' && canManage && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={openAddStation}
              className="flex items-center gap-2 bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 rounded-lg font-medium transition"
            >
              <i className="fa-solid fa-plus"></i>
              Add Station
            </button>
          </div>

          {stations.length === 0 ? (
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-12 text-center">
              <i className="fa-solid fa-map-pin text-4xl text-slate-300 mb-4"></i>
              <p className="text-slate-500">No OSCE stations yet. Add stations to start scoring.</p>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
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
                        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${s.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                          {s.isActive ? 'Active' : 'Inactive'}
                        </span>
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
            </div>
          )}
        </div>
      )}

      {/* Station Modal */}
      {showStationModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-lg">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700 flex justify-between items-center">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {editingStationId ? 'Edit OSCE Station' : 'Add OSCE Station'}
              </h2>
              <button onClick={() => setShowStationModal(false)} className="text-slate-400 hover:text-slate-600 transition">
                <i className="fa-solid fa-xmark text-xl"></i>
              </button>
            </div>
            <div className="p-6 space-y-4">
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
            <div className="p-6 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-3">
              <button onClick={() => setShowStationModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-400 hover:bg-slate-50 transition">
                Cancel
              </button>
              <button
                onClick={handleSaveStation}
                disabled={stationSaving || !stationForm.name.trim()}
                className="px-6 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-medium transition disabled:opacity-50"
              >
                {stationSaving ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : null}
                {editingStationId ? 'Save Changes' : 'Add Station'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default OsceEntry;
