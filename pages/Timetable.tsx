import React, { useState, useEffect } from 'react';
import { ClassSchedule, CourseOffering, UserRole } from '../types';
import {
  fetchFullSchedule, fetchSchedulesForCourses, saveSchedule,
  deleteSchedule, fetchMountedCourses, fetchStudentRegisteredCourseIds
} from '../services/dataService';
import { getStudentRegistrationConfig } from '../services/api/academicService';
import { isScheduleForTutor } from '../utils/staffIdentity';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { PageHeader, Button, Modal, EmptyState, PageLoader } from '../components/ui';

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
  const [selectedOfferingId, setSelectedOfferingId] = useState('');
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
        const config = await getStudentRegistrationConfig();
        const courseIds = config ? await fetchStudentRegisteredCourseIds(user.id, config.academicYear, config.semester) : [];
        data = courseIds.length > 0 ? await fetchSchedulesForCourses(courseIds) : [];
      } else if (isTutor) {
        const all = await fetchFullSchedule();
        data = all.filter(s => isScheduleForTutor(s.tutorId, user));
      } else {
        data = await fetchFullSchedule();
      }
      setSchedules(data);

      if (canWrite) {
        const mounted = await fetchMountedCourses();
        setMountedCourses(mounted.instances.filter(offering => typeof offering.coursePk === 'number'));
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
    const hour = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s.startTime) ? `${s.startTime.slice(0, 2)}:00` : s.startTime;
    if (grid[s.dayOfWeek] && grid[s.dayOfWeek][hour] !== undefined) {
      grid[s.dayOfWeek][hour].push(s);
    }
  });

  const getTutorName = (slot: ClassSchedule) => slot.tutorName || '';

  const detectConflicts = (f: Omit<ClassSchedule, 'id'>, editingId?: string): string | null => {
    const minutes = (value: string) => {
      const [hour, minute] = value.split(':').map(Number);
      return hour * 60 + minute;
    };
    const start = minutes(f.startTime);
    const end = minutes(f.endTime);
    for (const s of schedules) {
      if (s.id === editingId) continue;
      if (s.dayOfWeek !== f.dayOfWeek) continue;
      // Overlap: s.start < end AND s.end > start
      const overlap = minutes(s.startTime) < end && minutes(s.endTime) > start;
      if (!overlap) continue;
      if (f.tutorId && s.tutorId === f.tutorId) return `Tutor already has ${s.courseCode} at ${s.startTime}–${s.endTime} on ${s.dayOfWeek}`;
      if (f.venue && s.venue === f.venue) return `${f.venue} is already booked for ${s.courseCode} at ${s.startTime}–${s.endTime}`;
    }
    return null;
  };

  const openAddModal = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setSelectedOfferingId('');
    setConflictWarning(null);
    setShowModal(true);
  };

  const openEditModal = (s: ClassSchedule) => {
    setEditing(s);
    const { id: _id, ...rest } = s;
    setForm(rest);
    const candidates = mountedCourses.filter(m => String(m.coursePk) === s.courseId);
    const match = candidates.find(m => String((m as CourseOffering & { tutor?: number | null }).tutor ?? '') === (s.tutorId || '')) || candidates[0];
    setSelectedOfferingId(match?.id || `slot:${s.id}`);
    setConflictWarning(null);
    setShowModal(true);
  };

  const handleFormChange = (patch: Partial<Omit<ClassSchedule, 'id'>>) => {
    const updated = { ...form, ...patch };
    // The select value is an offering ID; only the Course PK belongs in the payload.
    if (patch.courseId !== undefined) {
      setSelectedOfferingId(patch.courseId);
      const mount = mountedCourses.find(m => m.id === patch.courseId);
      if (mount) {
        updated.courseId = String(mount.coursePk);
        updated.courseCode = mount.course.code;
        updated.courseTitle = mount.course.title;
        const tutor = (mount as CourseOffering & { tutor?: unknown }).tutor;
        updated.tutorId = tutor === null ? '' : String(tutor);
      } else if (editing && patch.courseId === `slot:${editing.id}`) {
        updated.courseId = editing.courseId;
        updated.courseCode = editing.courseCode;
        updated.courseTitle = editing.courseTitle;
        updated.tutorId = editing.tutorId;
      }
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
      await saveSchedule({ ...form, ...(editing ? { id: editing.id } : {}) });
      setShowModal(false);
      await loadData();
    } catch (e) {
      console.error('Failed to save schedule:', e);
      showToast(e instanceof Error ? e.message : 'Failed to save. Please try again.', 'error');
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
      showToast(e instanceof Error ? e.message : 'Failed to delete. Please try again.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <PageLoader />;

  const hasAnySlot = schedules.length > 0;

  return (
    <div className="space-y-6 pb-20">
      <PageHeader
        title="Weekly Timetable"
        subtitle={isStudent ? 'Your class schedule for registered courses.' : isTutor ? 'Your teaching schedule.' : 'Manage course schedule slots.'}
        actions={canWrite ? (
          <Button variant="primary" icon={<i className="fa-solid fa-plus"></i>} onClick={openAddModal}>
            Add Slot
          </Button>
        ) : undefined}
      />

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
        <EmptyState
          icon={<i className="fa-solid fa-calendar-xmark text-4xl text-slate-300"></i>}
          title="No Classes Scheduled"
          description="No classes scheduled for this semester yet."
        />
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
                            {entry.tutorId && <p className="text-slate-400 truncate">{getTutorName(entry).split(' ').slice(-1)[0]}</p>}
                            <p className="text-slate-400 font-mono">{entry.startTime}–{entry.endTime}</p>
                            {canWrite && (
                              <div className="flex gap-1.5 mt-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                <Button variant="ghost" size="sm" onClick={() => openEditModal(entry)} className="text-slate-400 hover:text-brand-600 !p-0">
                                  <i className="fa-solid fa-pen-to-square text-[10px]"></i>
                                </Button>
                                <Button variant="ghost" size="sm" onClick={() => setDeleteId(entry.id)} className="text-slate-400 hover:text-red-500 !p-0">
                                  <i className="fa-solid fa-trash text-[10px]"></i>
                                </Button>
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
      <Modal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        title={editing ? 'Edit Schedule Slot' : 'Add Schedule Slot'}
        size="md"
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setShowModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSave} loading={saving}>
              {editing ? 'Save Changes' : 'Add Slot'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {conflictWarning && (
            <div className="flex items-center gap-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-3 text-sm text-amber-800 dark:text-amber-400">
              <i className="fa-solid fa-triangle-exclamation shrink-0"></i>
              <span>{conflictWarning}</span>
            </div>
          )}

          <div>
            <label htmlFor="schedule-course" className="block text-xs font-bold text-slate-500 uppercase mb-1">Course *</label>
            <select
              id="schedule-course"
              value={selectedOfferingId}
              onChange={e => handleFormChange({ courseId: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
            >
              <option value="">Select a course...</option>
              {editing && !mountedCourses.some(m => String(m.coursePk) === editing.courseId) && (
                <option value={`slot:${editing.id}`}>{editing.courseCode} — {editing.courseTitle}</option>
              )}
              {mountedCourses.map(c => (
                <option key={c.id} value={c.id}>{c.course.code} — {c.course.title}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="schedule-day" className="block text-xs font-bold text-slate-500 uppercase mb-1">Day of Week *</label>
              <select
                id="schedule-day"
                value={form.dayOfWeek}
                onChange={e => handleFormChange({ dayOfWeek: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
              >
                {DAYS.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="schedule-venue" className="block text-xs font-bold text-slate-500 uppercase mb-1">Venue *</label>
              <input
                id="schedule-venue"
                value={form.venue}
                onChange={e => handleFormChange({ venue: e.target.value })}
                placeholder="e.g. Lecture Hall A"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="schedule-start" className="block text-xs font-bold text-slate-500 uppercase mb-1">Start Time *</label>
              <input
                id="schedule-start"
                type="time"
                value={form.startTime}
                onChange={e => handleFormChange({ startTime: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="schedule-end" className="block text-xs font-bold text-slate-500 uppercase mb-1">End Time *</label>
              <input
                id="schedule-end"
                type="time"
                value={form.endTime}
                onChange={e => handleFormChange({ endTime: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
              />
            </div>
          </div>
        </div>
      </Modal>

      {/* Delete Confirm */}
      <Modal
        isOpen={!!deleteId}
        onClose={() => setDeleteId(null)}
        title="Remove Schedule Slot?"
        size="sm"
        footer={
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={() => setDeleteId(null)}>Cancel</Button>
            <Button variant="danger" className="flex-1" onClick={handleDelete} loading={deleting}>Remove</Button>
          </div>
        }
      >
        <p className="text-sm text-slate-500">This slot will be permanently removed from the timetable.</p>
      </Modal>
    </div>
  );
};

export default Timetable;
