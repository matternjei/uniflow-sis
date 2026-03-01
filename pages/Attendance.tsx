import React, { useState, useEffect } from 'react';
import { COURSE_CATALOG_MOCK } from '../services/mockData';
import { Student, CourseOffering, AttendanceStatus, UserRole, User } from '../types';
import {
  fetchStudents, fetchMountedCourses, fetchAcademicConfig,
  aggregateAndSaveAttendance, fetchAttendanceSummaryForCourse, fetchStaffUsers,
  fetchDebarmentThreshold, runAttendanceDebarmentCheck
} from '../services/firebaseService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { db, authReady } from '../firebaseConfig';

type ActiveTab = 'mark' | 'summary';

const Attendance: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<ActiveTab>('mark');
  const [courseList, setCourseList] = useState<CourseOffering[]>([]);
  const [selectedCourse, setSelectedCourse] = useState('');
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [attendance, setAttendance] = useState<Record<string, AttendanceStatus>>({});
  const [students, setStudents] = useState<Student[]>([]);
  const [saving, setSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Summary tab state
  const [summaryData, setSummaryData] = useState<Record<string, { present: number; absent: number; late: number }>>({});
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [recomputing, setRecomputing] = useState(false);
  const [debarmentThreshold, setDebarmentThreshold] = useState<number>(21);
  const [runningDebarment, setRunningDebarment] = useState(false);
  const [debarmentResult, setDebarmentResult] = useState<{ checked: number; debarred: number; alreadyDebarred: number; studentNames: string[] } | null>(null);

  const isHODOrAdmin = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD;

  // Effect 1 — runs once on mount: load students + mounted courses
  useEffect(() => {
    const initData = async () => {
      setLoading(true);
      try {
        const [fetchedStudents, mountedData, , staffData, threshold] = await Promise.all([
          fetchStudents(),
          fetchMountedCourses(),
          fetchAcademicConfig(),
          fetchStaffUsers(),
          fetchDebarmentThreshold(),
        ]);
        setDebarmentThreshold(threshold);

        setStudents(fetchedStudents);

        const offerings: CourseOffering[] = [];
        for (const mount of mountedData.raw) {
          const catalogEntry = COURSE_CATALOG_MOCK.find(c => c.id === mount.courseId);
          if (!catalogEntry) continue;
          const tutor = staffData.find(s => s.id === mount.tutorId);
          offerings.push({
            id: mount.mountId || mount.courseId,
            course: catalogEntry.course,
            tutorId: mount.tutorId || '',
            tutorName: tutor?.name || 'Unassigned',
            semester: mount.semester,
            year: parseInt((mount.academicYear || '2025').split(/[\/\-_]/)[0]),
            enrolled: 0,
            capacity: 50,
            schedule: '',
            type: mount.type || 'CORE'
          });
        }
        setCourseList(offerings);

        if (offerings.length > 0) {
          const firstId = offerings[0].id;
          setSelectedCourse(firstId);
          const today = new Date().toISOString().split('T')[0];
          await authReady;
          const snap = await getDoc(doc(db, 'attendance', `${firstId}_${today}`));
          if (snap.exists()) {
            setAttendance(snap.data().records as Record<string, AttendanceStatus>);
          } else {
            const init = fetchedStudents.reduce(
              (acc, s) => ({ ...acc, [s.id]: AttendanceStatus.PRESENT }), {}
            );
            setAttendance(init);
          }
        }
      } catch (e) {
        console.error('Attendance init failed:', e);
      } finally {
        setLoading(false);
      }
    };
    initData();
  }, []);

  // Effect 2 — runs when course or date changes after initial mount
  useEffect(() => {
    if (!selectedCourse || !selectedDate || loading) return;
    const loadAttendance = async () => {
      await authReady;
      try {
        const snap = await getDoc(doc(db, 'attendance', `${selectedCourse}_${selectedDate}`));
        if (snap.exists()) {
          setAttendance(snap.data().records as Record<string, AttendanceStatus>);
        } else {
          const init = students.reduce(
            (acc, s) => ({ ...acc, [s.id]: AttendanceStatus.PRESENT }), {}
          );
          setAttendance(init);
        }
      } catch (e) {
        console.error('Failed to load attendance:', e);
      }
    };
    loadAttendance();
  }, [selectedCourse, selectedDate]);

  // Effect 3 — load summary when summary tab is opened
  useEffect(() => {
    if (activeTab !== 'summary' || !selectedCourse) return;
    loadSummary();
  }, [activeTab, selectedCourse]);

  const loadSummary = async () => {
    setSummaryLoading(true);
    try {
      const data = await fetchAttendanceSummaryForCourse(selectedCourse);
      setSummaryData(data);
    } catch (e) {
      console.error('Failed to load summary:', e);
    } finally {
      setSummaryLoading(false);
    }
  };

  const handleStatusChange = (studentId: string, status: AttendanceStatus) => {
    setAttendance(prev => ({ ...prev, [studentId]: status }));
  };

  const markAll = (status: AttendanceStatus) => {
    const newAttendance = students.reduce((acc, student) => ({ ...acc, [student.id]: status }), {});
    setAttendance(newAttendance);
  };

  const handleSave = async () => {
    if (!selectedCourse || !selectedDate) return;
    setSaving(true);
    try {
      await authReady;
      await setDoc(doc(db, 'attendance', `${selectedCourse}_${selectedDate}`), {
        courseId: selectedCourse,
        date: selectedDate,
        records: attendance,
        savedAt: new Date().toISOString()
      });
      // Aggregate absences into student user documents
      await aggregateAndSaveAttendance(selectedCourse);
      const now = new Date().toLocaleTimeString();
      setLastSaved(now);
      showToast(`Attendance saved successfully at ${now}`, 'success');
    } catch (e) {
      console.error('Failed to save attendance:', e);
      showToast('Failed to save attendance. Please check your connection and try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRecompute = async () => {
    if (!selectedCourse) return;
    setRecomputing(true);
    try {
      await aggregateAndSaveAttendance(selectedCourse);
      await loadSummary();
    } catch (e) {
      console.error('Recompute failed:', e);
    } finally {
      setRecomputing(false);
    }
  };

  const getStatusButtonClass = (status: AttendanceStatus, currentStatus: AttendanceStatus) => {
    const base = "px-3 py-1.5 text-xs font-semibold rounded-lg transition-all flex-1 text-center border ";
    if (status === currentStatus) {
      if (status === AttendanceStatus.PRESENT) return base + "bg-emerald-600 text-white border-emerald-600";
      if (status === AttendanceStatus.ABSENT) return base + "bg-red-600 text-white border-red-600";
      if (status === AttendanceStatus.LATE) return base + "bg-amber-500 text-white border-amber-500";
    }
    return base + "bg-white dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700 hover:bg-slate-50";
  };

  const getAttendanceBadge = (absent: number) => {
    const warnThreshold = Math.floor(debarmentThreshold * 0.75);
    if (absent >= debarmentThreshold) return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-red-100 text-red-700">BARRED</span>;
    if (absent >= warnThreshold) return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-100 text-amber-700">WARNING</span>;
    return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-100 text-emerald-700">OK</span>;
  };

  const handleRunDebarmentCheck = async () => {
    if (!selectedCourse) return;
    setRunningDebarment(true);
    try {
      const result = await runAttendanceDebarmentCheck(selectedCourse, debarmentThreshold);
      setDebarmentResult(result);
      if (result.debarred > 0) await loadSummary(); // Refresh to show updated statuses
    } catch (e) {
      console.error('Debarment check failed:', e);
      showToast('Debarment check failed. Please try again.', 'error');
    } finally {
      setRunningDebarment(false);
    }
  };

  if (loading && courseList.length === 0) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] animate-fade-in">
      <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
      <p className="text-slate-500 font-medium">Loading attendance data...</p>
    </div>
  );

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Attendance Tracking</h1>
          <p className="text-slate-500">Mark daily attendance for your sessions.</p>
        </div>
        <div className="flex items-center gap-3">
          <select
            value={selectedCourse}
            onChange={(e) => setSelectedCourse(e.target.value)}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
          >
            {courseList.length === 0
              ? <option value="">No courses mounted for this session</option>
              : courseList.map(c => (
                  <option key={c.id} value={c.id}>{c.course.code} - {c.course.title}</option>
                ))
            }
          </select>
          {activeTab === 'mark' && (
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
            />
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-700 gap-1">
        <button
          onClick={() => setActiveTab('mark')}
          className={`px-5 py-2.5 text-sm font-semibold rounded-t-lg transition-colors ${activeTab === 'mark' ? 'border-b-2 border-brand-600 text-brand-600' : 'text-slate-500 hover:text-slate-700'}`}
        >
          <i className="fa-solid fa-pen-to-square mr-2"></i>Mark Attendance
        </button>
        <button
          onClick={() => setActiveTab('summary')}
          className={`px-5 py-2.5 text-sm font-semibold rounded-t-lg transition-colors ${activeTab === 'summary' ? 'border-b-2 border-brand-600 text-brand-600' : 'text-slate-500 hover:text-slate-700'}`}
        >
          <i className="fa-solid fa-chart-bar mr-2"></i>Summary
        </button>
      </div>

      {/* Mark Attendance Tab */}
      {activeTab === 'mark' && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center bg-slate-50 dark:bg-slate-900/50">
            <h3 className="font-semibold text-slate-900 dark:text-white">Student List ({students.length})</h3>
            <div className="flex gap-2 text-xs">
              <button onClick={() => markAll(AttendanceStatus.PRESENT)} className="text-emerald-600 hover:bg-emerald-50 px-2 py-1 rounded">Mark All Present</button>
              <button onClick={() => markAll(AttendanceStatus.ABSENT)} className="text-red-600 hover:bg-red-50 px-2 py-1 rounded">Mark All Absent</button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-700">
            {students.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <i className="fa-solid fa-users text-4xl mb-3"></i>
                <p>No students found. Add students via User Management.</p>
              </div>
            ) : (
              students.map(student => (
                <div key={student.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition">
                  <div className="flex items-center gap-3">
                    <img src={student.avatarUrl || `https://ui-avatars.com/api/?name=${student.name}`} alt={student.name} className="w-10 h-10 rounded-full bg-slate-200 object-cover" />
                    <div>
                      <p className="font-medium text-slate-900 dark:text-white">{student.name}</p>
                      <p className="text-xs text-slate-500">{student.id}</p>
                    </div>
                  </div>
                  <div className="flex gap-2 w-full sm:w-auto">
                    <button onClick={() => handleStatusChange(student.id, AttendanceStatus.PRESENT)} className={getStatusButtonClass(AttendanceStatus.PRESENT, attendance[student.id])}>Present</button>
                    <button onClick={() => handleStatusChange(student.id, AttendanceStatus.LATE)} className={getStatusButtonClass(AttendanceStatus.LATE, attendance[student.id])}>Late</button>
                    <button onClick={() => handleStatusChange(student.id, AttendanceStatus.ABSENT)} className={getStatusButtonClass(AttendanceStatus.ABSENT, attendance[student.id])}>Absent</button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Summary Tab */}
      {activeTab === 'summary' && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
          {/* Debarment Result Modal */}
          {debarmentResult && (
            <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setDebarmentResult(null)} />
              <div className="relative bg-white dark:bg-slate-900 rounded-xl max-w-sm w-full p-6 shadow-2xl">
                <div className="flex items-center gap-3 mb-4">
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center ${debarmentResult.debarred > 0 ? 'bg-red-100 dark:bg-red-900/30' : 'bg-emerald-100 dark:bg-emerald-900/30'}`}>
                    <i className={`fa-solid ${debarmentResult.debarred > 0 ? 'fa-ban text-red-600' : 'fa-check text-emerald-600'} text-lg`}></i>
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">Debarment Check Complete</h3>
                </div>
                <div className="space-y-2 mb-5 text-sm text-slate-700 dark:text-slate-300">
                  <p><span className="font-bold">{debarmentResult.checked}</span> students checked</p>
                  <p><span className={`font-bold ${debarmentResult.debarred > 0 ? 'text-red-600' : 'text-emerald-600'}`}>{debarmentResult.debarred}</span> newly debarred</p>
                  <p><span className="font-bold text-slate-500">{debarmentResult.alreadyDebarred}</span> already debarred</p>
                  {debarmentResult.studentNames.length > 0 && (
                    <div className="mt-3 p-3 bg-red-50 dark:bg-red-900/20 rounded-lg">
                      <p className="text-xs font-bold text-red-700 dark:text-red-400 mb-2 uppercase">Newly Debarred:</p>
                      <ul className="space-y-1">
                        {debarmentResult.studentNames.map(name => (
                          <li key={name} className="text-xs text-red-700 dark:text-red-400"><i className="fa-solid fa-circle-dot mr-1 text-[8px]"></i>{name}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
                <button onClick={() => setDebarmentResult(null)} className="w-full py-2.5 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg font-bold hover:bg-slate-300 dark:hover:bg-slate-600 transition">
                  Close
                </button>
              </div>
            </div>
          )}

          <div className="p-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center bg-slate-50 dark:bg-slate-900/50">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-white">Attendance Summary</h3>
              <p className="text-xs text-slate-400 mt-0.5">Debarment threshold: <span className="font-bold text-slate-600 dark:text-slate-300">{debarmentThreshold} absences</span></p>
            </div>
            {isHODOrAdmin && (
              <div className="flex gap-2">
                <button
                  onClick={handleRunDebarmentCheck}
                  disabled={runningDebarment || !selectedCourse}
                  className="text-xs font-bold uppercase px-3 py-1 bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400 rounded-full hover:bg-red-100 transition disabled:opacity-50"
                >
                  {runningDebarment ? <i className="fa-solid fa-spinner fa-spin mr-1"></i> : <i className="fa-solid fa-ban mr-1"></i>}
                  Run Debarment Check
                </button>
                <button
                  onClick={handleRecompute}
                  disabled={recomputing}
                  className="text-xs font-bold uppercase px-3 py-1 bg-brand-50 text-brand-600 rounded-full hover:bg-brand-100 transition disabled:opacity-50"
                >
                  {recomputing ? <i className="fa-solid fa-spinner fa-spin mr-1"></i> : <i className="fa-solid fa-rotate mr-1"></i>}
                  Recompute
                </button>
              </div>
            )}
          </div>

          {summaryLoading ? (
            <div className="p-12 text-center">
              <div className="w-8 h-8 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mx-auto mb-3"></div>
              <p className="text-slate-500 text-sm">Loading summary...</p>
            </div>
          ) : Object.keys(summaryData).length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <i className="fa-solid fa-clipboard-list text-4xl mb-3"></i>
              <p>No attendance records found for this course.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-900/50">
                  <tr>
                    <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Student</th>
                    <th className="text-center px-4 py-3 text-xs font-bold text-emerald-600 uppercase">Present</th>
                    <th className="text-center px-4 py-3 text-xs font-bold text-amber-600 uppercase">Late</th>
                    <th className="text-center px-4 py-3 text-xs font-bold text-red-600 uppercase">Absent</th>
                    <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {students
                    .filter(s => summaryData[s.id])
                    .sort((a, b) => (summaryData[b.id]?.absent ?? 0) - (summaryData[a.id]?.absent ?? 0))
                    .map(student => {
                      const counts = summaryData[student.id] || { present: 0, absent: 0, late: 0 };
                      return (
                        <tr key={student.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900 dark:text-white">{student.name}</p>
                            <p className="text-xs text-slate-400">{student.id}</p>
                          </td>
                          <td className="px-4 py-3 text-center font-bold text-emerald-600">{counts.present}</td>
                          <td className="px-4 py-3 text-center font-bold text-amber-600">{counts.late}</td>
                          <td className="px-4 py-3 text-center font-bold text-red-600">{counts.absent}</td>
                          <td className="px-4 py-3 text-center">{getAttendanceBadge(counts.absent)}</td>
                        </tr>
                      );
                    })
                  }
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Save FAB — only shown on mark tab */}
      {activeTab === 'mark' && (
        <div className="fixed bottom-6 right-6 lg:right-10 z-20 flex items-center gap-3">
          {lastSaved && <span className="text-xs text-slate-500 bg-white/80 dark:bg-slate-900/80 px-2 py-1 rounded">Saved: {lastSaved}</span>}
          <button
            onClick={handleSave}
            disabled={saving}
            className="shadow-lg bg-brand-600 hover:bg-brand-700 text-white px-8 py-3 rounded-full font-medium transition-all flex items-center gap-2"
          >
            {saving ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-save"></i>}
            <span>Save Attendance</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default Attendance;
