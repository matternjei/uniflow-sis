import React, { useState, useEffect } from 'react';
import {
  ClinicalPosting, ClinicalAllocation, ClinicalAttendance as ClinicalAttendanceType,
  ClinicalAttendanceStatus, ClinicalSkillLog, UserRole
} from '../types';
import {
  fetchClinicalPostings,
  getPostingAllocations,
  getClinicalAttendanceForPosting,
  recordClinicalAttendance,
  signOffSkillLog,
  getSkillLogsForPosting,
} from '../services/firebaseService';
import { useAuth } from '../context/AuthContext';

const STATUS_OPTIONS: { value: ClinicalAttendanceStatus; label: string; color: string }[] = [
  { value: 'PRESENT', label: 'Present', color: 'bg-emerald-100 text-emerald-700 border-emerald-300 hover:bg-emerald-200' },
  { value: 'ABSENT',  label: 'Absent',  color: 'bg-red-100 text-red-700 border-red-300 hover:bg-red-200' },
  { value: 'LATE',    label: 'Late',    color: 'bg-amber-100 text-amber-700 border-amber-300 hover:bg-amber-200' },
  { value: 'EXCUSED', label: 'Excused', color: 'bg-blue-100 text-blue-700 border-blue-300 hover:bg-blue-200' },
];

const SELECTED_COLORS: Record<ClinicalAttendanceStatus, string> = {
  PRESENT: 'bg-emerald-500 text-white border-emerald-600',
  ABSENT:  'bg-red-500 text-white border-red-600',
  LATE:    'bg-amber-500 text-white border-amber-600',
  EXCUSED: 'bg-blue-500 text-white border-blue-600',
};

type ActiveTab = 'attendance' | 'signoff';

const ClinicalAttendance: React.FC = () => {
  const { user } = useAuth();
  const canWrite = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD || user?.role === UserRole.TUTOR;

  const [postings, setPostings] = useState<ClinicalPosting[]>([]);
  const [selectedPosting, setSelectedPosting] = useState<string>('');
  const [allocations, setAllocations] = useState<ClinicalAllocation[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<ClinicalAttendanceType[]>([]);
  const [skillLogs, setSkillLogs] = useState<ClinicalSkillLog[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('attendance');

  // Local attendance state for current session (studentId -> status + note)
  const [draftAttendance, setDraftAttendance] = useState<Record<string, { status: ClinicalAttendanceStatus; notes: string }>>({});

  useEffect(() => {
    loadPostings();
  }, []);

  useEffect(() => {
    if (selectedPosting) {
      loadPostingData();
    }
  }, [selectedPosting, selectedDate]);

  const loadPostings = async () => {
    setLoading(true);
    try {
      const data = await fetchClinicalPostings();
      const active = data.filter(p => p.status === 'ACTIVE' || p.status === 'UPCOMING');
      setPostings(active.sort((a, b) => a.startDate.localeCompare(b.startDate)));
      if (active.length > 0) setSelectedPosting(active[0].id);
    } catch (e) {
      console.error('Failed to load postings:', e);
    } finally {
      setLoading(false);
    }
  };

  const loadPostingData = async () => {
    if (!selectedPosting) return;
    try {
      const [allocs, records, logs] = await Promise.all([
        getPostingAllocations(selectedPosting),
        getClinicalAttendanceForPosting(selectedPosting, selectedDate),
        getSkillLogsForPosting(selectedPosting),
      ]);
      const confirmedAllocs = allocs.filter(a => a.status === 'CONFIRMED');
      setAllocations(confirmedAllocs);
      setAttendanceRecords(records);
      setSkillLogs(logs);

      // Pre-populate draft from existing records for this date
      const draft: Record<string, { status: ClinicalAttendanceStatus; notes: string }> = {};
      for (const alloc of confirmedAllocs) {
        const existing = records.find(r => r.studentId === alloc.studentId);
        if (existing) {
          draft[alloc.studentId] = { status: existing.status, notes: existing.notes || '' };
        }
      }
      setDraftAttendance(draft);
    } catch (e) {
      console.error('Failed to load posting data:', e);
    }
  };

  const setStudentStatus = (studentId: string, status: ClinicalAttendanceStatus) => {
    setDraftAttendance(prev => ({
      ...prev,
      [studentId]: { status, notes: prev[studentId]?.notes || '' },
    }));
  };

  const setStudentNote = (studentId: string, notes: string) => {
    setDraftAttendance(prev => ({
      ...prev,
      [studentId]: { status: prev[studentId]?.status || 'PRESENT', notes },
    }));
  };

  const handleMarkAll = (status: ClinicalAttendanceStatus) => {
    const draft: Record<string, { status: ClinicalAttendanceStatus; notes: string }> = {};
    for (const alloc of allocations) {
      draft[alloc.studentId] = { status, notes: draftAttendance[alloc.studentId]?.notes || '' };
    }
    setDraftAttendance(draft);
  };

  const handleSaveAttendance = async () => {
    if (!user || !selectedPosting) return;
    setSaving(true);
    try {
      for (const alloc of allocations) {
        const entry = draftAttendance[alloc.studentId];
        if (!entry) continue;
        const record: Omit<ClinicalAttendanceType, 'createdAt'> = {
          id: `${selectedPosting}_${alloc.studentId}_${selectedDate}`,
          postingId: selectedPosting,
          studentId: alloc.studentId,
          studentName: alloc.studentName,
          date: selectedDate,
          status: entry.status,
          recordedBy: user.id,
          notes: entry.notes || undefined,
        };
        await recordClinicalAttendance(record);
      }
      await loadPostingData();
    } catch (e) {
      console.error('Failed to save attendance:', e);
    } finally {
      setSaving(false);
    }
  };

  const handleSignOff = async (logId: string) => {
    if (!user) return;
    try {
      await signOffSkillLog(logId, user.id);
      setSkillLogs(prev => prev.map(l => l.id === logId
        ? { ...l, isSignedOff: true, signedOffBy: user.id, signedOffAt: new Date().toISOString() }
        : l
      ));
    } catch (e) {
      console.error('Failed to sign off skill:', e);
    }
  };

  // Summary counts for selected date
  const summaryForDate = {
    present: Object.values(draftAttendance).filter(d => d.status === 'PRESENT').length,
    absent:  Object.values(draftAttendance).filter(d => d.status === 'ABSENT').length,
    late:    Object.values(draftAttendance).filter(d => d.status === 'LATE').length,
    excused: Object.values(draftAttendance).filter(d => d.status === 'EXCUSED').length,
  };

  const selectedPostingObj = postings.find(p => p.id === selectedPosting);

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
      <p className="text-slate-500 font-medium">Loading clinical data...</p>
    </div>
  );

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Clinical Attendance</h1>
        <p className="text-slate-500">Record daily attendance for clinical ward postings.</p>
      </div>

      {/* Controls */}
      <div className="flex flex-col md:flex-row gap-4">
        <div className="flex-1">
          <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Posting</label>
          <select
            value={selectedPosting}
            onChange={e => setSelectedPosting(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none text-sm"
          >
            {postings.length === 0 && <option value="">No active postings</option>}
            {postings.map(p => (
              <option key={p.id} value={p.id}>
                {p.hospitalName} — {p.wardName} ({p.cohortLabel})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Date</label>
          <input
            type="date"
            value={selectedDate}
            onChange={e => setSelectedDate(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none text-sm"
          />
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-slate-200 dark:border-slate-700">
        {([['attendance', 'Attendance Register'], ['signoff', 'Skill Sign-Off']] as [ActiveTab, string][]).map(([tab, label]) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-sm font-semibold transition ${
              activeTab === tab
                ? 'border-b-2 border-brand-600 text-brand-600'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab === 'attendance' && (
        <>
          {/* Summary row */}
          {allocations.length > 0 && (
            <div className="grid grid-cols-4 gap-3">
              {[
                { label: 'Present', count: summaryForDate.present, color: 'text-emerald-600' },
                { label: 'Absent',  count: summaryForDate.absent,  color: 'text-red-600' },
                { label: 'Late',    count: summaryForDate.late,    color: 'text-amber-600' },
                { label: 'Excused', count: summaryForDate.excused, color: 'text-blue-600' },
              ].map(s => (
                <div key={s.label} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-center">
                  <p className={`text-2xl font-bold ${s.color}`}>{s.count}</p>
                  <p className="text-xs text-slate-400">{s.label}</p>
                </div>
              ))}
            </div>
          )}

          {postings.length === 0 ? (
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-12 text-center">
              <i className="fa-solid fa-hospital text-4xl text-slate-300 mb-4"></i>
              <p className="text-slate-500">No active clinical postings found.</p>
            </div>
          ) : allocations.length === 0 ? (
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-12 text-center">
              <i className="fa-solid fa-users text-4xl text-slate-300 mb-4"></i>
              <p className="text-slate-500">No confirmed students allocated to this posting.</p>
              <p className="text-xs text-slate-400 mt-1">Go to Clinical Postings to allocate students first.</p>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
              {/* Mark All row */}
              {canWrite && (
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900/50 border-b border-slate-100 dark:border-slate-700 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-slate-500 uppercase mr-2">Mark All:</span>
                  {STATUS_OPTIONS.map(s => (
                    <button
                      key={s.value}
                      onClick={() => handleMarkAll(s.value)}
                      className={`px-3 py-1 text-xs font-semibold rounded-lg border transition ${s.color}`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="divide-y divide-slate-100 dark:divide-slate-700">
                {allocations.map(alloc => {
                  const draft = draftAttendance[alloc.studentId];
                  const currentStatus = draft?.status;
                  return (
                    <div key={alloc.studentId} className="px-4 py-3">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-slate-900 dark:text-white">{alloc.studentName}</p>
                          <p className="text-xs text-slate-400">{alloc.studentId}</p>
                        </div>
                        {canWrite ? (
                          <div className="flex flex-wrap gap-1.5">
                            {STATUS_OPTIONS.map(s => (
                              <button
                                key={s.value}
                                onClick={() => setStudentStatus(alloc.studentId, s.value)}
                                className={`px-3 py-1 text-xs font-semibold rounded-lg border transition ${
                                  currentStatus === s.value ? SELECTED_COLORS[s.value] : s.color
                                }`}
                              >
                                {s.label}
                              </button>
                            ))}
                          </div>
                        ) : (
                          currentStatus && (
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              currentStatus === 'PRESENT' ? 'bg-emerald-100 text-emerald-700' :
                              currentStatus === 'ABSENT'  ? 'bg-red-100 text-red-700' :
                              currentStatus === 'LATE'    ? 'bg-amber-100 text-amber-700' :
                              'bg-blue-100 text-blue-700'
                            }`}>
                              {currentStatus}
                            </span>
                          )
                        )}
                      </div>
                      {canWrite && (
                        <input
                          value={draft?.notes || ''}
                          onChange={e => setStudentNote(alloc.studentId, e.target.value)}
                          placeholder="Optional note (e.g. reason for absence)"
                          className="mt-2 w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 focus:ring-1 focus:ring-brand-500 focus:outline-none"
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Save button */}
              {canWrite && (
                <div className="px-4 py-4 border-t border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 flex justify-end">
                  <button
                    onClick={handleSaveAttendance}
                    disabled={saving || Object.keys(draftAttendance).length === 0}
                    className="flex items-center gap-2 bg-brand-600 hover:bg-brand-700 text-white px-6 py-2 rounded-lg font-medium transition disabled:opacity-50"
                  >
                    {saving ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-floppy-disk"></i>}
                    Save Attendance for {selectedDate}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {activeTab === 'signoff' && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900/50 border-b border-slate-100 dark:border-slate-700">
            <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300">
              Skills Awaiting Sign-Off — {selectedPostingObj?.hospitalName || 'Selected Posting'}
            </h3>
          </div>
          {skillLogs.filter(l => !l.isSignedOff).length === 0 ? (
            <div className="p-12 text-center">
              <i className="fa-solid fa-circle-check text-4xl text-emerald-300 mb-4"></i>
              <p className="text-slate-500">No pending skill sign-offs for this posting.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-700">
              {skillLogs
                .filter(l => !l.isSignedOff)
                .map(log => (
                  <div key={log.id} className="flex items-center justify-between px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-700/50">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-white text-sm">{log.skillName}</p>
                      <p className="text-xs text-slate-400">{log.studentId} · {log.date}</p>
                      {log.notes && <p className="text-xs text-slate-500 italic">{log.notes}</p>}
                    </div>
                    {canWrite && (
                      <button
                        onClick={() => handleSignOff(log.id)}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition"
                      >
                        <i className="fa-solid fa-signature"></i>
                        Sign Off
                      </button>
                    )}
                  </div>
                ))}
            </div>
          )}

          {/* Signed-off section */}
          {skillLogs.filter(l => l.isSignedOff).length > 0 && (
            <>
              <div className="px-4 py-2 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-700">
                <p className="text-xs font-bold text-slate-400 uppercase">Already Signed Off</p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-700">
                {skillLogs.filter(l => l.isSignedOff).map(log => (
                  <div key={log.id} className="flex items-center justify-between px-4 py-3 opacity-60">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-white text-sm">{log.skillName}</p>
                      <p className="text-xs text-slate-400">{log.studentId} · {log.date}</p>
                    </div>
                    <span className="text-[10px] font-bold uppercase bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">
                      Signed Off
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default ClinicalAttendance;
