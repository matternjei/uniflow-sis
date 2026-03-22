import React, { useState, useEffect } from 'react';
import { ClinicalPosting, ClinicalAllocation, ClinicalAttendance, UserRole } from '../types';
import {
  fetchStudentClinicalPostings,
  getStudentAllocations,
  getStudentClinicalAttendance,
  getClinicalAbsenceCount,
} from '../services/firebaseService';
import { useAuth } from '../context/AuthContext';
import { PageHeader, Card, Badge, EmptyState, PageLoader } from '../components/ui';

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

  if (loading) return <PageLoader />;

  const statusVariant = (status: ClinicalPosting['status']) => {
    if (status === 'ACTIVE') return 'success';
    if (status === 'UPCOMING') return 'info';
    if (status === 'CANCELLED') return 'danger';
    return 'neutral';
  };

  const allocVariant = (status: string) => {
    if (status === 'CONFIRMED') return 'success';
    if (status === 'WITHDRAWN') return 'danger';
    return 'warning';
  };

  const attendanceVariant = (status: string) => {
    if (status === 'PRESENT') return 'success';
    if (status === 'ABSENT') return 'danger';
    if (status === 'LATE') return 'warning';
    if (status === 'EXCUSED') return 'info';
    return 'neutral';
  };

  if (postings.length === 0) return (
    <div className="space-y-6 pb-20">
      <PageHeader title="My Clinical Portal" subtitle="View your placements, attendance, and progress." />
      <EmptyState
        icon={<i className="fa-solid fa-hospital text-4xl text-slate-300"></i>}
        title="No Placements Yet"
        description="Your coordinator has not assigned you to any clinical postings yet. Check back later."
      />
    </div>
  );

  return (
    <div className="space-y-6 pb-20">
      <PageHeader title="My Clinical Portal" subtitle="View your placements, attendance, and progress." />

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
                  <Badge variant={statusVariant(p.status)} size="sm">{p.status}</Badge>
                </div>
                <p className="text-xs text-slate-500">{p.wardName}{p.wardLocation ? ` · ${p.wardLocation}` : ''}</p>
                <p className="text-xs text-slate-400 mt-1">{p.startDate} → {p.endDate}</p>
                {alloc && (
                  <span className="inline-block mt-1">
                    <Badge variant={allocVariant(alloc.status)} size="sm">{alloc.status}</Badge>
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
            <Card padding="md">
              <div className="flex justify-between items-start mb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">{selectedPosting.hospitalName}</h2>
                  <p className="text-slate-500">{selectedPosting.wardName}{selectedPosting.wardLocation ? ` · ${selectedPosting.wardLocation}` : ''}</p>
                </div>
                <Badge variant={statusVariant(selectedPosting.status)}>{selectedPosting.status}</Badge>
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
            </Card>

            {/* Attendance summary */}
            <Card padding="md">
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
                          <Badge variant={attendanceVariant(record.status)} size="sm">{record.status}</Badge>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </Card>
          </div>
        )}
      </div>
    </div>
  );
};

export default ClinicalPortal;
