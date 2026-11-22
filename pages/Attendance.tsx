import { buildStaffIdentityIndex } from '../utils/staffIdentity';
import InitialsAvatar from '../components/ui/InitialsAvatar';
import React, { useState, useEffect } from 'react';
import { Student, CourseOffering, AttendanceStatus, UserRole } from '../types';
import {
  fetchStudents,
  fetchMountedCourses,
  fetchAcademicConfig,
  fetchStaffUsers,
  fetchCourses,
  aggregateAndSaveAttendance,
  fetchAttendanceSummaryForCourse,
  fetchDebarmentThreshold,
  runAttendanceDebarmentCheck,
  getAttendanceRecord,
  fetchRegisteredStudentIds,
  getAttendanceToday,
  fetchAttendanceCorrections,
  requestAttendanceCorrection,
  approveAttendanceCorrection,
  rejectAttendanceCorrection,
  type AttendanceCorrection,
} from '../services/dataService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { PageHeader, Tabs, Badge, Button, Card, EmptyState } from '../components/ui';

type ActiveTab = 'mark' | 'summary' | 'corrections';

const Attendance: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<ActiveTab>('mark');
  const [courseList, setCourseList] = useState<CourseOffering[]>([]);
  const [selectedCourse, setSelectedCourse] = useState('');
  const [serverDate, setServerDate] = useState('');
  const [attendance, setAttendance] = useState<Record<string, AttendanceStatus>>({});
  const [recordIds, setRecordIds] = useState<Record<string, string>>({});
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [correctionDrafts, setCorrectionDrafts] = useState<Record<string, { newStatus: AttendanceStatus; reason: string }>>({});
  const [allStudents, setAllStudents] = useState<Student[]>([]);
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
  const [corrections, setCorrections] = useState<AttendanceCorrection[]>([]);
  const [correctionsLoading, setCorrectionsLoading] = useState(false);
  const [correctionActionId, setCorrectionActionId] = useState<string | number | null>(null);

  const isHODOrAdmin = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD;
  const isAdmin = user?.role === UserRole.ADMIN;

  const attendanceKeyForStudent = (student: Student) =>
    String((student as Student & { djangoPk?: number }).djangoPk || student.id);

  const getRegisteredStudentsForCourse = async (courseId: string, sourceStudents: Student[]) => {
    const registeredIds = await fetchRegisteredStudentIds(courseId);
    const registeredSet = new Set(registeredIds.filter(Boolean).map(String));
    return sourceStudents.filter(student =>
      registeredSet.has(String((student as Student & { djangoPk?: number }).djangoPk || '')) ||
      registeredSet.has(String(student.studentId || '')) ||
      registeredSet.has(String(student.id || ''))
    );
  };

  const initialAttendanceFor = (targetStudents: Student[]) =>
    targetStudents.reduce<Record<string, AttendanceStatus>>((acc, student) => {
      acc[attendanceKeyForStudent(student)] = AttendanceStatus.PRESENT;
      return acc;
    }, {});

  const loadAttendanceForCourse = async (courseId: string, date: string, sourceStudents: Student[]) => {
    const registeredStudents = await getRegisteredStudentsForCourse(courseId, sourceStudents);
    setStudents(registeredStudents);
    let existing: Awaited<ReturnType<typeof getAttendanceRecord>> | null = null;
    try {
      existing = await getAttendanceRecord(courseId, date);
    } catch (e) {
      console.error('Failed to load submitted attendance; using editable roster:', e);
    }
    if (existing?.records) {
      setAttendance(existing.records as Record<string, AttendanceStatus>);
      setRecordIds((existing.recordIds || {}) as Record<string, string>);
      setIsSubmitted(true);
    } else {
      setAttendance(initialAttendanceFor(registeredStudents));
      setRecordIds({});
      setIsSubmitted(false);
    }
  };

  const loadCorrections = async () => {
    setCorrectionsLoading(true);
    try {
      setCorrections(await fetchAttendanceCorrections());
    } catch (e) {
      console.error('Failed to load attendance corrections:', e);
    } finally {
      setCorrectionsLoading(false);
    }
  };

  // Effect 1 — runs once on mount: load students + mounted courses
  useEffect(() => {
    const initData = async () => {
      setLoading(true);
      try {
        const [fetchedStudents, mountedData, , staffData, threshold, catalog, today] = await Promise.all([
          fetchStudents(),
          fetchMountedCourses(),
          fetchAcademicConfig(),
          fetchStaffUsers(),
          fetchDebarmentThreshold(),
          fetchCourses(),
          getAttendanceToday(),
        ]);
        setDebarmentThreshold(threshold);
        setServerDate(today.date);

        setAllStudents(fetchedStudents);

        const catalogById = new Map(catalog.map(c => [c.id, c]));
        const catalogByCode = new Map(catalog.map(c => [c.course.code, c]));
        const { ownerOf } = buildStaffIdentityIndex(staffData);
        const offerings: CourseOffering[] = [];
        for (const mount of mountedData.raw) {
          const courseCode = String(mount.courseCode || mount.courseId || '');
          const catalogEntry = catalogById.get(mount.courseId) || catalogByCode.get(courseCode);
          if (!catalogEntry) continue;
          const tutor = ownerOf.get(String(mount.tutorId));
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
          await loadAttendanceForCourse(firstId, today.date, fetchedStudents);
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
    if (!selectedCourse || !serverDate || loading || allStudents.length === 0) return;
    const loadAttendance = async () => {
      try {
        await loadAttendanceForCourse(selectedCourse, serverDate, allStudents);
      } catch (e) {
        console.error('Failed to load attendance:', e);
      }
    };
    loadAttendance();
  }, [selectedCourse, serverDate, allStudents, loading]);

  // Effect 3 — load summary when summary tab is opened
  useEffect(() => {
    if (activeTab !== 'summary' || !selectedCourse) return;
    loadSummary();
  }, [activeTab, selectedCourse]);

  useEffect(() => {
    if (activeTab !== 'corrections' || !isAdmin) return;
    loadCorrections();
  }, [activeTab, isAdmin]);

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
    const newAttendance = students.reduce<Record<string, AttendanceStatus>>((acc, student) => {
      acc[attendanceKeyForStudent(student)] = status;
      return acc;
    }, {});
    setAttendance(newAttendance);
  };

  const handleSave = async () => {
    if (!selectedCourse || isSubmitted) return;
    setSaving(true);
    try {
      await aggregateAndSaveAttendance(selectedCourse, attendance);
      if (serverDate) await loadAttendanceForCourse(selectedCourse, serverDate, allStudents);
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
      await loadSummary();
    } catch (e) {
      console.error('Recompute failed:', e);
    } finally {
      setRecomputing(false);
    }
  };

  const updateCorrectionDraft = (studentKey: string, patch: Partial<{ newStatus: AttendanceStatus; reason: string }>) => {
    setCorrectionDrafts(prev => ({
      ...prev,
      [studentKey]: {
        newStatus: prev[studentKey]?.newStatus || AttendanceStatus.PRESENT,
        reason: prev[studentKey]?.reason || '',
        ...patch,
      },
    }));
  };

  const handleRequestCorrection = async (student: Student) => {
    const key = attendanceKeyForStudent(student);
    const draft = correctionDrafts[key];
    const originalAttendance = recordIds[key];
    if (!originalAttendance) {
      showToast('No submitted attendance record found for this student.', 'error');
      return;
    }
    if (!draft?.reason?.trim()) {
      showToast('Correction reason is required.', 'error');
      return;
    }
    try {
      await requestAttendanceCorrection({
        originalAttendance,
        newStatus: draft.newStatus,
        reason: draft.reason.trim(),
      });
      showToast('Attendance correction request submitted.', 'success');
      updateCorrectionDraft(key, { reason: '' });
      if (isAdmin) await loadCorrections();
    } catch (e: any) {
      showToast(e?.message || 'Failed to request correction.', 'error');
    }
  };

  const handleReviewCorrection = async (correction: AttendanceCorrection, action: 'approve' | 'reject') => {
    setCorrectionActionId(correction.id);
    try {
      if (action === 'approve') await approveAttendanceCorrection(correction.id);
      else await rejectAttendanceCorrection(correction.id);
      showToast(`Correction ${action === 'approve' ? 'approved' : 'rejected'}.`, 'success');
      await loadCorrections();
      if (selectedCourse && serverDate && allStudents.length > 0) {
        await loadAttendanceForCourse(selectedCourse, serverDate, allStudents);
        if (activeTab === 'summary') await loadSummary();
      }
    } catch (e: any) {
      showToast(e?.message || `Failed to ${action} correction.`, 'error');
    } finally {
      setCorrectionActionId(null);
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
    if (absent >= debarmentThreshold) return <Badge variant="danger" size="sm">BARRED</Badge>;
    if (absent >= warnThreshold) return <Badge variant="warning" size="sm">WARNING</Badge>;
    return <Badge variant="success" size="sm">OK</Badge>;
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
      <PageHeader
        title="Attendance Tracking"
        subtitle="Mark daily attendance for your sessions."
        icon="fa-solid fa-clipboard-user"
        actions={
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
              <div className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200">
                Today: {serverDate || 'Loading...'}
              </div>
            )}
          </div>
        }
      />

      {/* Tabs */}
      <Tabs
        tabs={[
          { key: 'mark', label: 'Mark Attendance', icon: 'fa-solid fa-pen-to-square' },
          { key: 'summary', label: 'Summary', icon: 'fa-solid fa-chart-bar' },
          ...(isAdmin ? [{ key: 'corrections', label: 'Corrections', icon: 'fa-solid fa-user-check' }] : []),
        ]}
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key as ActiveTab)}
        variant="underline"
      />

      {/* Mark Attendance Tab */}
      {activeTab === 'corrections' && isAdmin && (
        <Card
          padding="none"
          header={
            <div className="flex justify-between items-center">
              <div>
                <h3 className="font-semibold text-slate-900 dark:text-white">Attendance Corrections</h3>
                <p className="text-xs text-slate-400 mt-0.5">Review immutable attendance correction requests.</p>
              </div>
              <Button variant="outline" size="sm" icon="fa-solid fa-rotate" loading={correctionsLoading} onClick={loadCorrections}>
                Refresh
              </Button>
            </div>
          }
        >
          {correctionsLoading ? (
            <div className="p-12 text-center">
              <div className="w-8 h-8 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mx-auto mb-3"></div>
              <p className="text-slate-500 text-sm">Loading correction requests...</p>
            </div>
          ) : corrections.length === 0 ? (
            <EmptyState
              icon="fa-solid fa-user-check"
              title="No Correction Requests"
              description="Submitted correction requests will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-900/50">
                  <tr>
                    <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Student</th>
                    <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Course</th>
                    <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Change</th>
                    <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Reason</th>
                    <th className="text-left px-4 py-3 text-xs font-bold text-slate-500 uppercase">Requested By</th>
                    <th className="text-center px-4 py-3 text-xs font-bold text-slate-500 uppercase">Status</th>
                    <th className="text-right px-4 py-3 text-xs font-bold text-slate-500 uppercase">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {corrections.map(correction => (
                    <tr key={String(correction.id)} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900 dark:text-white">{correction.studentName || '-'}</p>
                        <p className="text-xs text-slate-400">{correction.studentIdNumber || '-'}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900 dark:text-white">{correction.courseCode || '-'}</p>
                        <p className="text-xs text-slate-400">{correction.courseTitle || '-'}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        {correction.originalStatus || '-'} -&gt; {correction.newStatus}
                      </td>
                      <td className="px-4 py-3 max-w-xs text-slate-600 dark:text-slate-300">{correction.reason}</td>
                      <td className="px-4 py-3">
                        <p className="text-slate-700 dark:text-slate-300">{correction.requestedByName || '-'}</p>
                        <p className="text-xs text-slate-400">{correction.requestedAt ? new Date(correction.requestedAt).toLocaleString() : '-'}</p>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Badge variant={correction.status === 'APPROVED' ? 'success' : correction.status === 'REJECTED' ? 'danger' : 'warning'} size="sm">
                          {correction.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={correctionActionId === correction.id}
                            disabled={correction.status !== 'PENDING'}
                            onClick={() => handleReviewCorrection(correction, 'approve')}
                          >
                            Approve
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            loading={correctionActionId === correction.id}
                            disabled={correction.status !== 'PENDING'}
                            onClick={() => handleReviewCorrection(correction, 'reject')}
                          >
                            Reject
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {activeTab === 'mark' && (
        <Card
          padding="none"
          header={
            <div className="flex justify-between items-center">
              <div>
                <h3 className="font-semibold text-slate-900 dark:text-white">Student List ({students.length})</h3>
                {isSubmitted && <p className="text-xs text-emerald-600 mt-1">Today&apos;s attendance has been submitted and is read-only.</p>}
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={() => markAll(AttendanceStatus.PRESENT)} disabled={isSubmitted} className="text-emerald-600">Mark All Present</Button>
                <Button variant="ghost" size="sm" onClick={() => markAll(AttendanceStatus.ABSENT)} disabled={isSubmitted} className="text-red-600">Mark All Absent</Button>
              </div>
            </div>
          }
        >
          <div className="divide-y divide-slate-100 dark:divide-slate-700">
            {students.length === 0 ? (
              <EmptyState
                icon="fa-solid fa-users"
                title="No Students Found"
                description="No students found. Add students via User Management."
              />
            ) : (
              students.map(student => (
                <div key={student.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition">
                  <div className="flex items-center gap-3">
                    <InitialsAvatar src={student.avatarUrl} name={student.name} className="w-10 h-10 rounded-full bg-slate-200 object-cover" />
                    <div>
                      <p className="font-medium text-slate-900 dark:text-white">{student.name}</p>
                      <p className="text-xs text-slate-500">{student.id}</p>
                    </div>
                  </div>
                  <div className="flex gap-2 w-full sm:w-auto">
                    <button disabled={isSubmitted} onClick={() => handleStatusChange(attendanceKeyForStudent(student), AttendanceStatus.PRESENT)} className={getStatusButtonClass(AttendanceStatus.PRESENT, attendance[attendanceKeyForStudent(student)])}>Present</button>
                    <button disabled={isSubmitted} onClick={() => handleStatusChange(attendanceKeyForStudent(student), AttendanceStatus.LATE)} className={getStatusButtonClass(AttendanceStatus.LATE, attendance[attendanceKeyForStudent(student)])}>Late</button>
                    <button disabled={isSubmitted} onClick={() => handleStatusChange(attendanceKeyForStudent(student), AttendanceStatus.ABSENT)} className={getStatusButtonClass(AttendanceStatus.ABSENT, attendance[attendanceKeyForStudent(student)])}>Absent</button>
                  </div>
                  {isSubmitted && (
                    <div className="w-full sm:w-[28rem] grid grid-cols-1 sm:grid-cols-[9rem_1fr_auto] gap-2">
                      <select
                        value={correctionDrafts[attendanceKeyForStudent(student)]?.newStatus || attendance[attendanceKeyForStudent(student)] || AttendanceStatus.PRESENT}
                        onChange={(e) => updateCorrectionDraft(attendanceKeyForStudent(student), { newStatus: e.target.value as AttendanceStatus })}
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200"
                      >
                        <option value={AttendanceStatus.PRESENT}>Present</option>
                        <option value={AttendanceStatus.LATE}>Late</option>
                        <option value={AttendanceStatus.ABSENT}>Absent</option>
                      </select>
                      <input
                        value={correctionDrafts[attendanceKeyForStudent(student)]?.reason || ''}
                        onChange={(e) => updateCorrectionDraft(attendanceKeyForStudent(student), { reason: e.target.value })}
                        placeholder="Correction reason"
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200"
                      />
                      <Button variant="outline" size="sm" onClick={() => handleRequestCorrection(student)}>
                        Request
                      </Button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </Card>
      )}

      {/* Summary Tab */}
      {activeTab === 'summary' && (
        <Card
          padding="none"
          header={
            <div className="flex justify-between items-center">
              <div>
                <h3 className="font-semibold text-slate-900 dark:text-white">Attendance Summary</h3>
                <p className="text-xs text-slate-400 mt-0.5">Debarment threshold: <span className="font-bold text-slate-600 dark:text-slate-300">{debarmentThreshold} absences</span></p>
              </div>
              {isHODOrAdmin && (
                <div className="flex gap-2">
                  <Button
                    variant="danger"
                    size="sm"
                    icon="fa-solid fa-ban"
                    loading={runningDebarment}
                    disabled={!selectedCourse}
                    onClick={handleRunDebarmentCheck}
                  >
                    Run Debarment Check
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    icon="fa-solid fa-rotate"
                    loading={recomputing}
                    onClick={handleRecompute}
                  >
                    Recompute
                  </Button>
                </div>
              )}
            </div>
          }
        >
          {/* Debarment Result Modal */}
          {debarmentResult && (
            <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setDebarmentResult(null)} />
              <div className="relative bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full p-6 shadow-2xl">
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
                <Button variant="secondary" fullWidth onClick={() => setDebarmentResult(null)}>
                  Close
                </Button>
              </div>
            </div>
          )}

          {summaryLoading ? (
            <div className="p-12 text-center">
              <div className="w-8 h-8 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mx-auto mb-3"></div>
              <p className="text-slate-500 text-sm">Loading summary...</p>
            </div>
          ) : Object.keys(summaryData).length === 0 ? (
            <EmptyState
              icon="fa-solid fa-clipboard-list"
              title="No Attendance Records"
              description="No attendance records found for this course."
            />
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
                    .filter(s => summaryData[attendanceKeyForStudent(s)])
                    .sort((a, b) => (summaryData[attendanceKeyForStudent(b)]?.absent ?? 0) - (summaryData[attendanceKeyForStudent(a)]?.absent ?? 0))
                    .map(student => {
                      const counts = summaryData[attendanceKeyForStudent(student)] || { present: 0, absent: 0, late: 0 };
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
        </Card>
      )}

      {/* Save FAB — only shown on mark tab */}
      {activeTab === 'mark' && (
        <div className="fixed bottom-6 right-6 lg:right-10 z-20 flex items-center gap-3">
          {lastSaved && <span className="text-xs text-slate-500 bg-white/80 dark:bg-slate-900/80 px-2 py-1 rounded">Saved: {lastSaved}</span>}
          <Button
            variant="primary"
            size="lg"
            icon="fa-solid fa-save"
            loading={saving}
            disabled={isSubmitted || students.length === 0}
            onClick={handleSave}
            className="shadow-lg rounded-full px-8"
          >
            {isSubmitted ? 'Submitted' : 'Save Attendance'}
          </Button>
        </div>
      )}
    </div>
  );
};

export default Attendance;
