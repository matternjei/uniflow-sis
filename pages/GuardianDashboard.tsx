import React, { useState, useEffect } from 'react';
import { getGuardianDashboard } from '../services/api';
import type { GuardianDashboard as GDashboard, GuardianDashboardWard } from '../types';
import ActiveSessionBanner from '../components/ActiveSessionBanner';

const GuardianDashboardPage: React.FC = () => {
  const [data, setData] = useState<GDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedWard, setSelectedWard] = useState<GuardianDashboardWard | null>(null);

  useEffect(() => {
    loadDashboard();
  }, []);

  const loadDashboard = async () => {
    try {
      const result = await getGuardianDashboard() as unknown as GDashboard;
      setData(result);
      if (result.wards.length > 0) setSelectedWard(result.wards[0]);
    } catch (e) {
      console.error('Failed to load guardian dashboard', e);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <i className="fa-solid fa-spinner fa-spin text-3xl text-brand-500" />
      </div>
    );
  }

  if (!data || data.wards.length === 0) {
    return (
      <div className="max-w-2xl mx-auto mt-12 text-center">
        <i className="fa-solid fa-user-shield text-5xl text-slate-300 mb-4" />
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">No Wards Found</h2>
        <p className="text-slate-500 mt-2">Your account has no linked students. Contact the administration for assistance.</p>
      </div>
    );
  }

  const standingColor = (s: string) => {
    if (s === 'GOOD_STANDING') return 'text-green-600 bg-green-100 dark:bg-green-900/30';
    if (s === 'PROBATION') return 'text-amber-600 bg-amber-100 dark:bg-amber-900/30';
    return 'text-red-600 bg-red-100 dark:bg-red-900/30';
  };

  return (
    <div className="max-w-5xl mx-auto animate-page-in">
      {/* P3 — active-session strip, mirrors the sidebar pill */}
      <ActiveSessionBanner className="mb-4" />

      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          <i className="fa-solid fa-user-shield mr-2 text-brand-500" />
          Guardian Dashboard
        </h1>
        <p className="text-slate-500 dark:text-slate-400 mt-1">Welcome, {data.guardianName}</p>
      </div>

      {/* Ward selector */}
      {data.wards.length > 1 && (
        <div className="flex gap-2 mb-6 flex-wrap">
          {data.wards.map(w => (
            <button
              key={w.studentId}
              onClick={() => setSelectedWard(w)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                selectedWard?.studentId === w.studentId
                  ? 'bg-brand-600 text-white shadow-lg shadow-brand-500/20'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              {w.name} ({w.studentId})
            </button>
          ))}
        </div>
      )}

      {selectedWard && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Student Info */}
          <div className="ui-surface p-5 col-span-full">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">{selectedWard.name}</h2>
                <p className="text-sm text-slate-500">{selectedWard.studentId} | Level {selectedWard.level} | {selectedWard.department}</p>
              </div>
              <span className={`px-3 py-1 rounded-full text-xs font-semibold ${standingColor(selectedWard.academicStanding)}`}>
                {selectedWard.academicStanding.replace(/_/g, ' ')}
              </span>
            </div>
          </div>

          {/* GPA Card */}
          <div className="ui-surface p-5">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl card-gradient-blue flex items-center justify-center">
                <i className="fa-solid fa-chart-line text-white" />
              </div>
              <h3 className="font-semibold text-slate-900 dark:text-white">Academic Performance</h3>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wider">CGPA</p>
                <p className="text-2xl font-bold text-slate-900 dark:text-white">{selectedWard.cgpa.toFixed(2)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wider">Semester GPA</p>
                <p className="text-2xl font-bold text-slate-900 dark:text-white">
                  {selectedWard.semesterGpa?.toFixed(2) ?? '—'}
                </p>
              </div>
            </div>
          </div>

          {/* Attendance Card */}
          <div className="ui-surface p-5">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl card-gradient-emerald flex items-center justify-center">
                <i className="fa-solid fa-clipboard-user text-white" />
              </div>
              <h3 className="font-semibold text-slate-900 dark:text-white">Attendance</h3>
            </div>
            <p className="text-xs text-slate-500 uppercase tracking-wider">Days Missed</p>
            <p className={`text-2xl font-bold ${selectedWard.attendanceMissed > 14 ? 'text-red-600' : 'text-slate-900 dark:text-white'}`}>
              {selectedWard.attendanceMissed}
            </p>
          </div>

          {/* Fees Card */}
          <div className="ui-surface p-5">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl card-gradient-amber flex items-center justify-center">
                <i className="fa-solid fa-coins text-white" />
              </div>
              <h3 className="font-semibold text-slate-900 dark:text-white">Fees</h3>
            </div>
            <p className="text-xs text-slate-500 uppercase tracking-wider">Outstanding Balance</p>
            <p className={`text-2xl font-bold ${selectedWard.outstandingFees > 0 ? 'text-red-600' : 'text-green-600'}`}>
              GHS {selectedWard.outstandingFees.toFixed(2)}
            </p>
          </div>

          {/* Holds Card */}
          {selectedWard.holds.length > 0 && (
            <div className="ui-surface p-5 col-span-full border-l-4 border-red-500">
              <div className="flex items-center gap-3 mb-3">
                <i className="fa-solid fa-triangle-exclamation text-red-500 text-xl" />
                <h3 className="font-semibold text-red-700 dark:text-red-400">Active Holds</h3>
              </div>
              <div className="flex flex-wrap gap-2">
                {selectedWard.holds.map(h => (
                  <span key={h} className="px-3 py-1 bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 rounded-full text-xs font-medium">
                    {h}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default GuardianDashboardPage;
