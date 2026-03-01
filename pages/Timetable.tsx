import React, { useState, useEffect } from 'react';
import { ClassSchedule, CourseOffering, MountedCourse, UserRole } from '../types';
import {
  fetchFullSchedule, fetchSchedulesForCourses, saveSchedule,
  deleteSchedule, fetchMountedCourses,
  fetchStudentRegisteredCourseIds, fetchAcademicConfig
} from '../services/firebaseService';
import { useAuth } from '../context/AuthContext';
import { COURSE_CATALOG_MOCK, STAFF_LIST_MOCK } from '../services/mockData';
import { useToast } from '../components/Toast';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const TIME_SLOTS = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00'];

const DAY_SHORT: Record<string, string> = {
  Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri'
};

const TODAY_DAY = DAYS[new Date().getDay() - 1] ?? ''; // '' on Sat/Sun

const EMPTY_FORM: Omit<ClassSchedule, 'id'> = {
  courseId: '', courseCode: '', courseTitle: '',
  dayOfWeek: 'Monday', startTime: '08:00', endTime: '10:00',
  venue: '', tutorId: ''
};

const Timetable: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isStudent = user?.role === UserRole.STUDENT;
  const isTutor = user?.role === UserRole.TUTOR;
  const canWrite = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD;

  const [schedules, setSchedules] = useState<ClassSchedule[]>([]);
  const [mountedCourses, setMountedCourses] = useState<CourseOffering[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<ClassSchedule | null>(null);
  const [form, setForm] = useState<Omit<ClassSchedule, 'id'>>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [conflictWarning, setConflictWarning] = useState<string | null>(null);

  // Delete confirm
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    loadData();
  }, [user]);

  const loadData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      let data: ClassSchedule[];
      if (isStudent) {
        const config = await fetchAcademicConfig();
        const courseIds = await fetchStudentRegisteredCourseIds(user.id, config?.academicYear, config?.semester);
        data = courseIds.length > 0 ? await fetchSchedulesForCourses(courseIds) : [];
      } else if (isTutor) {
        const all = await fetchFullSchedule();
        data = all.filter(s => s.tutorId === user.id);
      } else {
        data = await fetchFullSchedule();
      }
      setSchedules(data);

      if (canWrite) {
        const mounted = await fetchMountedCourses();
        const offerings: CourseOffering[] = mounted.raw.map((mount: MountedCourse) => {
          const catalog = COURSE_CATALOG_MOCK.find(c => c.id === mount.courseId);
          if (!catalog) return null;
          const tutor = STAFF_LIST_MOCK.find(s => s.id === mount.tutorId);
          return {
            ...catalog,
            id: mount.mountId || mount.courseId,
            tutorId: mount.tutorId || '',
            tutorName: tutor?.name || 'Unassigned',
          };
        }).filter(Boolean) as CourseOffering[];
        setMountedCourses(offerings);
      }
    } catch (e) {
      console.error('Failed to load timetable:', e);
    } finally {
      setLoading(false);
    }
  };

  // Build a lookup: day → timeSlot → schedule entry
  const grid: Record<string, Record<string, ClassSchedule[]>> = {};
  DAYS.forEach(day => { grid[day] = {}; TIME_SLOTS.forEach(t => { grid[day][t] = []; }); });
  schedules.forEach(s => {
    if (grid[s.dayOfWeek] && grid[s.dayOfWeek][s.startTime] !== undefined) {
      grid[s.dayOfWeek][s.startTime].push(s);
    }
  });

  const getTutorName = (tutorId?: string) =>
    STAFF_LIST_MOCK.find(s => s.id === tutorId)?.name || '';

  const detectConflicts = (f: Omit<ClassSchedule, 'id'>, editingId?: string): string | null => {
    const start = f.startTime;
    const end = f.endTime;
    for (const s of schedules) {
      if (s.id === editingId) continue;
      if (s.dayOfWeek !== f.dayOfWeek) continue;
      // Overlap: s.start < end AND s.end > start
      const overlap = s.startTime < end && s.endTime > start;
      if (!overlap) continue;
      if (f.tutorId && s.tutorId === f.tutorId) return `Tutor already has ${s.courseCode} at ${s.startTime}–${s.endTime} on ${s.dayOfWeek}`;
      if (f.venue && s.venue === f.venue) return `${f.venue} is already booked for ${s.courseCode} at ${s.startTime}–${s.endTime}`;
    }
    return null;
  };

  const openAddModal = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setConflictWarning(null);
    setShowModal(true);
  };

  const openEditModal = (s: ClassSchedule) => {
    setEditing(s);
    const { id: _id, ...rest } = s;
    setForm(rest);
    setConflictWarning(null);
    setShowModal(true);
  };

  const handleFormChange = (patch: Partial<Omit<ClassSchedule, 'id'>>) => {
    const updated = { ...form, ...patch };
    // Auto-fill courseCode/courseTitle from selected courseId
    if (patch.courseId) {
      const catalog = COURSE_CATALOG_MOCK.find(c => c.id === patch.courseId);
      if (catalog) {
        updated.courseCode = catalog.course.code;
        updated.courseTitle = catalog.course.title;
      }
      const mount = mountedCourses.find(m => m.id === patch.courseId);
      if (mount) updated.tutorId = mount.tutorId;
    }
    setForm(updated);
    setConflictWarning(detectConflicts(updated, editing?.id));
  };

  const handleSave = async () => {
    if (!form.courseId || !form.venue || !form.startTime || !form.endTime) {
      showToast('Please fill in all required fields.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const id = editing?.id || `sch_${Date.now()}`;
      await saveSchedule({ ...form, id });
      setShowModal(false);
      await loadData();
    } catch (e) {
      console.error('Failed to save schedule:', e);
      showToast('Failed to save. Please try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await deleteSchedule(deleteId);
      setDeleteId(null);
      await loadData();
    } catch (e) {
      console.error('Failed to delete schedule:', e);
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
      <p className="text-slate-500 font-medium">Loading timetable...</p>
    </div>
  );

  const hasAnySlot = schedules.length > 0;

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Weekly Timetable</h1>
          <p className="text-slate-500">
            {isStudent ? 'Your class schedule for registered courses.' : isTutor ? 'Your teaching schedule.' : 'Manage course schedule slots.'}
          </p>
        </div>
        {canWrite && (
          <button
            onClick={openAddModal}
            className="flex items-center gap-2 bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 rounded-lg font-medium transition"
          >
            <i className="fa-solid fa-plus"></i>Add Slot
          </button>
        )}
      </div>

      {/* Today banner */}
      {TODAY_DAY && (
        <div className="flex items-center gap-2 text-sm text-brand-700 bg-brand-50 dark:bg-brand-900/20 px-4 py-2 rounded-lg">
          <i className="fa-solid fa-calendar-day"></i>
          <span>Today is <strong>{TODAY_DAY}</strong></span>
          {grid[TODAY_DAY] && Object.values(grid[TODAY_DAY]).flat().length > 0 ? (
            <span className="text-brand-600">— {Object.values(grid[TODAY_DAY]).flat().length} class(es) scheduled</span>
          ) : (
            <span className="text-slate-500">— No classes today</span>
          )}
        </div>
      )}

      {!hasAnySlot ? (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-16 text-center">
          <i className="fa-solid fa-calendar-xmark text-4xl text-slate-300 mb-4"></i>
          <h3 className="font-semibold text-slate-700 dark:text-slate-300 mb-1">No Classes Scheduled</h3>
          <p className="text-slate-400 text-sm">No classes scheduled for this semester yet.</p>
        </div>
      ) : (
        /* Weekly Grid */
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[700px]">
            <thead>
              <tr>
                <th className="w-16 px-2 py-3 text-left text-slate-400 font-bold border-b border-slate-200 dark:border-slate-700"></th>
                {DAYS.map(day => (
                  <th key={day} className={`px-3 py-3 text-center font-bold border-b border-slate-200 dark:border-slate-700 ${day === TODAY_DAY ? 'text-brand-700 bg-brand-50 dark:bg-brand-900/20' : 'text-slate-600 dark:text-slate-400'}`}>
                    <span className="hidden sm:inline">{day}</span>
                    <span className="sm:hidden">{DAY_SHORT[day]}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {TIME_SLOTS.map(slot => (
                <tr key={slot} className="border-b border-slate-100 dark:border-slate-800">
                  <td className="px-2 py-2 text-slate-400 font-mono text-[10px] text-right pr-3 whitespace-nowrap align-top pt-3">{slot}</td>
                  {DAYS.map(day => {
                    const entries = grid[day][slot] || [];
                    return (
                      <td key={day} className={`px-1.5 py-1.5 align-top border-l border-slate-100 dark:border-slate-800 ${day === TODAY_DAY ? 'bg-brand-50/30 dark:bg-brand-900/10' : ''}`}>
                        {entries.map(entry => (
                          <div
                            key={entry.id}
                            className="bg-white dark:bg-slate-800 border border-brand-200 dark:border-brand-800 rounded-lg p-2 mb-1 group"
                          >
                            <p className="font-bold text-brand-700 dark:text-brand-400">{entry.courseCode}</p>
                            <p className="text-slate-500 truncate">{entry.venue}</p>
                            {entry.tutorId && <p className="text-slate-400 truncate">{getTutorName(entry.tutorId).split(' ').slice(-1)[0]}</p>}
                            <p className="text-slate-400 font-mono">{entry.startTime}–{entry.endTime}</p>
                            {canWrite && (
                              <div className="flex gap-1.5 mt-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                <button onClick={() => openEditModal(entry)} className="text-slate-400 hover:text-brand-600">
                                  <i className="fa-solid fa-pen-to-square text-[10px]"></i>
                                </button>
                                <button onClick={() => setDeleteId(entry.id)} className="text-slate-400 hover:text-red-500">
                                  <i className="fa-solid fa-trash text-[10px]"></i>
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700 flex justify-between items-center">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {editing ? 'Edit Schedule Slot' : 'Add Schedule Slot'}
              </h2>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-600">
                <i className="fa-solid fa-xmark text-xl"></i>
              </button>
            </div>

            <div className="p-6 space-y-4">
              {conflictWarning && (
                <div className="flex items-center gap-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-3 text-sm text-amber-800 dark:text-amber-400">
                  <i className="fa-solid fa-triangle-exclamation shrink-0"></i>
                  <span>{conflictWarning}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Course *</label>
                <select
                  value={form.courseId}
                  onChange={e => handleFormChange({ courseId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                >
                  <option value="">Select a course...</option>
                  {mountedCourses.map(c => (
                    <option key={c.id} value={c.id}>{c.course.code} — {c.course.title}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Day of Week *</label>
                  <select
                    value={form.dayOfWeek}
                    onChange={e => handleFormChange({ dayOfWeek: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  >
                    {DAYS.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Venue *</label>
                  <input
                    value={form.venue}
                    onChange={e => handleFormChange({ venue: e.target.value })}
                    placeholder="e.g. Lecture Hall A"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Start Time *</label>
                  <input
                    type="time"
                    value={form.startTime}
                    onChange={e => handleFormChange({ startTime: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">End Time *</label>
                  <input
                    type="time"
                    value={form.endTime}
                    onChange={e => handleFormChange({ endTime: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="p-6 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-3">
              <button onClick={() => setShowModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-600 text-slate-600 hover:bg-slate-50 transition">
                Cancel
              </button>
              <button onClick={handleSave} disabled={saving} className="px-6 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-medium transition disabled:opacity-50">
                {saving ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : null}
                {editing ? 'Save Changes' : 'Add Slot'}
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
            <h3 className="font-bold text-slate-900 dark:text-white">Remove Schedule Slot?</h3>
            <p className="text-sm text-slate-500">This slot will be permanently removed from the timetable.</p>
            <div className="flex gap-3">
              <button onClick={() => setDeleteId(null)} className="flex-1 px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 transition">
                Cancel
              </button>
              <button onClick={handleDelete} disabled={deleting} className="flex-1 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium transition disabled:opacity-50">
                {deleting ? <i className="fa-solid fa-spinner fa-spin"></i> : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Timetable;
