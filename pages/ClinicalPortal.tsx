import React, { useState, useEffect } from 'react';
import { ClinicalPosting, ClinicalAllocation, ClinicalAttendance, UserRole } from '../types';
import {
  fetchStudentClinicalPostings,
  getStudentAllocations,
  getStudentClinicalAttendance,
  getClinicalAbsenceCount,
} from '../services/firebaseService';
import { useAuth } from '../context/AuthContext';

const STATUS_COLORS: Record<ClinicalPosting['status'], string> = {
  UPCOMING: 'bg-blue-100 text-blue-700',
  ACTIVE: 'bg-emerald-100 text-emerald-700',
  COMPLETED: 'bg-slate-100 text-slate-600',
  CANCELLED: 'bg-red-100 text-red-700',
};

const ATTENDANCE_COLORS: Record<string, string> = {
  PRESENT: 'bg-emerald-100 text-emerald-700',
  ABSENT: 'bg-red-100 text-red-700',
  LATE: 'bg-amber-100 text-amber-700',
  EXCUSED: 'bg-blue-100 text-blue-700',
};

const ClinicalPortal: React.FC = () => {
  const { user } = useAuth();
  const [postings, setPostings] = useState<ClinicalPosting[]>([]);
  const [allocations, setAllocations] = useState<ClinicalAllocation[]>([]);
  const [attendance, setAttendance] = useState<ClinicalAttendance[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPosting, setSelectedPosting] = useState<ClinicalPosting | null>(null);
  const [absenceCounts, setAbsenceCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    if (user) loadData();
  }, [user]);

  const loadData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [postingData, allocationData, attendanceData] = await Promise.all([
        fetchStudentClinicalPostings(user.id),
        getStudentAllocations(user.id),
        getStudentClinicalAttendance(user.id),
      ]);
      const sorted = postingData.sort((a, b) => b.startDate.localeCompare(a.startDate));
      setPostings(sorted);
      setAllocations(allocationData);
      setAttendance(attendanceData);
      if (sorted.length > 0) setSelectedPosting(sorted[0]);
    } catch (e) {
      console.error('Failed to load clinical portal data:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user || postings.length === 0) return;
    const fetchAbsences = async () => {
      const counts: Record<string, number> = {};
      for (const p of postings) {
        counts[p.id] = await getClinicalAbsenceCount(user.id, p.id);
      }
      setAbsenceCounts(counts);
    };
    fetchAbsences();
  }, [postings, user]);

  const postingAttendance = selectedPosting
    ? attendance.filter(a => a.postingId === selectedPosting.id)
    : [];

  const presentCount = postingAttendance.filter(a => a.status === 'PRESENT').length;
  const absentCount = postingAttendance.filter(a => a.status === 'ABSENT').length;
  const lateCount = postingAttendance.filter(a => a.status === 'LATE').length;

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
      <p className="text-slate-500 font-medium">Loading your clinical placements...</p>
    </div>
  );

  if (postings.length === 0) return (
    <div className="space-y-6 pb-20">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">My Clinical Portal</h1>
        <p className="text-slate-500">View your placements, attendance, and progress.</p>
      </div>
      <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-12 text-center">
        <i className="fa-solid fa-hospital text-4xl text-slate-300 mb-4"></i>
        <h3 className="font-semibold text-slate-700 dark:text-slate-300 mb-1">No Placements Yet</h3>
        <p className="text-slate-400 text-sm">Your coordinator has not assigned you to any clinical postings yet. Check back later.</p>
      </div>
    </div>
  );

  return (
    <div className="space-y-6 pb-20">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">My Clinical Portal</h1>
        <p className="text-slate-500">View your placements, attendance, and progress.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Posting list */}
        <div className="lg:col-span-1 space-y-3">
          <h2 className="text-xs font-bold text-slate-400 uppercase tracking-wider">My Postings</h2>
          {postings.map(p => {
            const alloc = allocations.find(a => a.postingId === p.id);
            return (
              <button
                key={p.id}
                onClick={() => setSelectedPosting(p)}
                className={`w-full text-left p-4 rounded-xl border transition ${
                  selectedPosting?.id === p.id
                    ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/20'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-brand-300'
                }`}
              >
                <div className="flex justify-between items-start mb-1">
                  <p className="font-semibold text-slate-900 dark:text-white text-sm">{p.hospitalName}</p>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${STATUS_COLORS[p.status]}`}>
                    {p.status}
                  </span>
                </div>
                <p className="text-xs text-slate-500">{p.wardName}{p.wardLocation ? ` · ${p.wardLocation}` : ''}</p>
                <p className="text-xs text-slate-400 mt-1">{p.startDate} → {p.endDate}</p>
                {alloc && (
                  <span className={`inline-block mt-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                    alloc.status === 'CONFIRMED' ? 'bg-emerald-100 text-emerald-700' :
                    alloc.status === 'WITHDRAWN' ? 'bg-red-100 text-red-700' :
                    'bg-amber-100 text-amber-700'
                  }`}>
                    {alloc.status}
                  </span>
                )}
                {absenceCounts[p.id] !== undefined && (
                  <p className="text-xs text-red-500 mt-1 font-medium">
                    <i className="fa-solid fa-triangle-exclamation mr-1"></i>
                    {absenceCounts[p.id]} absence{absenceCounts[p.id] !== 1 ? 's' : ''}
                  </p>
                )}
              </button>
            );
          })}
        </div>

        {/* Right: Detail panel */}
        {selectedPosting && (
          <div className="lg:col-span-2 space-y-4">
            {/* Posting details */}
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-5">
              <div className="flex justify-between items-start mb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">{selectedPosting.hospitalName}</h2>
                  <p className="text-slate-500">{selectedPosting.wardName}{selectedPosting.wardLocation ? ` · ${selectedPosting.wardLocation}` : ''}</p>
                </div>
                <span className={`px-3 py-1 rounded-full text-xs font-bold uppercase ${STATUS_COLORS[selectedPosting.status]}`}>
                  {selectedPosting.status}
                </span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
                <div>
                  <p className="text-xs text-slate-400 uppercase font-bold">Cohort</p>
                  <p className="text-slate-700 dark:text-slate-300 font-medium">{selectedPosting.cohortLabel}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase font-bold">Supervisor</p>
                  <p className="text-slate-700 dark:text-slate-300 font-medium">{selectedPosting.supervisorName}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase font-bold">Start</p>
                  <p className="text-slate-700 dark:text-slate-300 font-medium">{selectedPosting.startDate}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase font-bold">End</p>
                  <p className="text-slate-700 dark:text-slate-300 font-medium">{selectedPosting.endDate}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase font-bold">My Status</p>
                  <p className="text-slate-700 dark:text-slate-300 font-medium">
                    {allocations.find(a => a.postingId === selectedPosting.id)?.status || 'Not allocated'}
                  </p>
                </div>
              </div>
              {selectedPosting.notes && (
                <div className="mt-4 bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800 rounded-lg p-3">
                  <p className="text-xs text-amber-600 dark:text-amber-400 font-bold mb-1">Notes from Coordinator</p>
                  <p className="text-sm text-amber-800 dark:text-amber-300">{selectedPosting.notes}</p>
                </div>
              )}
            </div>

            {/* Attendance summary */}
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-5">
              <h3 className="font-semibold text-slate-900 dark:text-white mb-4">
                <i className="fa-solid fa-clipboard-user mr-2 text-brand-500"></i>
                Clinical Attendance
              </h3>
              <div className="grid grid-cols-3 gap-3 mb-4">
                <div className="bg-emerald-50 dark:bg-emerald-900/20 rounded-lg p-3 text-center">
                  <p className="text-2xl font-bold text-emerald-600">{presentCount}</p>
                  <p className="text-xs text-emerald-600 font-medium">Present</p>
                </div>
                <div className="bg-red-50 dark:bg-red-900/20 rounded-lg p-3 text-center">
                  <p className="text-2xl font-bold text-red-600">{absentCount}</p>
                  <p className="text-xs text-red-600 font-medium">Absent</p>
                </div>
                <div className="bg-amber-50 dark:bg-amber-900/20 rounded-lg p-3 text-center">
                  <p className="text-2xl font-bold text-amber-600">{lateCount}</p>
                  <p className="text-xs text-amber-600 font-medium">Late</p>
                </div>
              </div>

              {postingAttendance.length === 0 ? (
                <p className="text-center text-slate-400 text-sm py-4">No attendance records yet.</p>
              ) : (
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {postingAttendance
                    .sort((a, b) => b.date.localeCompare(a.date))
                    .map(record => (
                      <div key={record.id} className="flex items-center justify-between px-3 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/50">
                        <span className="text-sm text-slate-700 dark:text-slate-300">{record.date}</span>
                        <div className="flex items-center gap-2">
                          {record.notes && (
                            <span className="text-xs text-slate-400 italic max-w-[120px] truncate">{record.notes}</span>
                          )}
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${ATTENDANCE_COLORS[record.status] || 'bg-slate-100 text-slate-500'}`}>
                            {record.status}
                          </span>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ClinicalPortal;
