import React from 'react';
import { Card, AnimatedNumber } from '../../components/ui';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip as RechartsTooltip, ResponsiveContainer, Legend, PieChart, Pie, Cell,
} from 'recharts';
import { SEVERITY_CONFIG, PIE_COLORS } from './types';
import type { AtRiskStudent } from './types';

export interface AlertSummaryDashboardProps {
  students: AtRiskStudent[];
  allStudentCount: number;
  criticalCount: number;
  warningCount: number;
  watchCount: number;
  academicCount: number;
  attendanceCount: number;
  financialCount: number;
  progressionCount: number;
  severityPieData: { name: string; value: number }[];
  categoryBarData: { name: string; count: number; fill: string }[];
}

export const AlertSummaryDashboard: React.FC<AlertSummaryDashboardProps> = ({
  students,
  allStudentCount,
  criticalCount,
  warningCount,
  watchCount,
  academicCount,
  attendanceCount,
  financialCount,
  progressionCount,
  severityPieData,
  categoryBarData,
}) => {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Summary Cards */}
      <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-4">
        {/* Total Flagged */}
        <Card className="text-center">
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto mb-2">
            <i className="fa-solid fa-users text-slate-600 dark:text-slate-300" />
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-white">
            <AnimatedNumber value={students.length} />
          </p>
          <p className="text-xs text-slate-500 mt-1">Total Flagged</p>
          {allStudentCount > 0 && (
            <p className="text-[10px] text-slate-400 mt-0.5">{((students.length / allStudentCount) * 100).toFixed(1)}% of students</p>
          )}
        </Card>

        {/* Critical */}
        <Card className={`text-center border ${SEVERITY_CONFIG.critical.bgClass}`}>
          <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-900/30 flex items-center justify-center mx-auto mb-2">
            <i className="fa-solid fa-circle-exclamation text-red-600 dark:text-red-400" />
          </div>
          <p className="text-2xl font-bold text-red-600 dark:text-red-400">
            <AnimatedNumber value={criticalCount} />
          </p>
          <p className="text-xs text-slate-500 mt-1">Critical</p>
        </Card>

        {/* Warning */}
        <Card className={`text-center border ${SEVERITY_CONFIG.warning.bgClass}`}>
          <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center mx-auto mb-2">
            <i className="fa-solid fa-triangle-exclamation text-amber-600 dark:text-amber-400" />
          </div>
          <p className="text-2xl font-bold text-amber-600 dark:text-amber-400">
            <AnimatedNumber value={warningCount} />
          </p>
          <p className="text-xs text-slate-500 mt-1">Warning</p>
        </Card>

        {/* Watch */}
        <Card className={`text-center border ${SEVERITY_CONFIG.watch.bgClass}`}>
          <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center mx-auto mb-2">
            <i className="fa-solid fa-eye text-blue-600 dark:text-blue-400" />
          </div>
          <p className="text-2xl font-bold text-blue-600 dark:text-blue-400">
            <AnimatedNumber value={watchCount} />
          </p>
          <p className="text-xs text-slate-500 mt-1">Watch</p>
        </Card>

        {/* Category breakdown cards */}
        <Card className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-red-50 dark:bg-red-900/20 flex items-center justify-center flex-shrink-0">
            <i className="fa-solid fa-chart-line text-red-500 text-sm" />
          </div>
          <div>
            <p className="text-lg font-bold text-slate-900 dark:text-white">{academicCount}</p>
            <p className="text-[10px] text-slate-500">Low GPA</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-900/20 flex items-center justify-center flex-shrink-0">
            <i className="fa-solid fa-calendar-xmark text-amber-500 text-sm" />
          </div>
          <div>
            <p className="text-lg font-bold text-slate-900 dark:text-white">{attendanceCount}</p>
            <p className="text-[10px] text-slate-500">Attendance Risk</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-purple-50 dark:bg-purple-900/20 flex items-center justify-center flex-shrink-0">
            <i className="fa-solid fa-coins text-purple-500 text-sm" />
          </div>
          <div>
            <p className="text-lg font-bold text-slate-900 dark:text-white">{financialCount}</p>
            <p className="text-[10px] text-slate-500">Financial Risk</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-900/20 flex items-center justify-center flex-shrink-0">
            <i className="fa-solid fa-triangle-exclamation text-blue-500 text-sm" />
          </div>
          <div>
            <p className="text-lg font-bold text-slate-900 dark:text-white">{progressionCount}</p>
            <p className="text-[10px] text-slate-500">Progression Risk</p>
          </div>
        </Card>
      </div>

      {/* Charts */}
      <div className="space-y-4">
        {/* Severity Distribution Pie */}
        <Card>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Severity Distribution</h3>
          {severityPieData.length > 0 ? (
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={severityPieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={40}
                    outerRadius={70}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {severityPieData.map((entry, idx) => (
                      <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <RechartsTooltip />
                  <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-sm text-slate-400 text-center py-8">No flagged students</p>
          )}
        </Card>

        {/* Category Bar Chart */}
        <Card>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Risk by Category</h3>
          <div className="h-44">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryBarData} layout="vertical" margin={{ left: 0, right: 10 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <YAxis dataKey="name" type="category" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={80} />
                <RechartsTooltip />
                <Bar dataKey="count" radius={[0, 4, 4, 0]} barSize={16}>
                  {categoryBarData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </div>
  );
};
