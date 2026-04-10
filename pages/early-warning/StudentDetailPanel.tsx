import React from 'react';
import { Modal, Badge, Card, Button, Timeline } from '../../components/ui';
import type { TimelineEvent } from '../../components/ui/Timeline';
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip as RechartsTooltip, ResponsiveContainer, Legend,
} from 'recharts';
import { SEVERITY_CONFIG } from './types';
import type { AtRiskStudent, RiskThresholds } from './types';

export interface StudentDetailPanelProps {
  selectedStudent: AtRiskStudent;
  thresholds: RiskThresholds;
  loadingDetail: boolean;
  gpaChartData: { semester: string; semesterGpa: number; cgpa: number }[];
  coursePerformance: { course: string; score: number; grade: string }[];
  interventionTimeline: TimelineEvent[];
  interventions: { id: string }[];
  onClose: () => void;
  onLogIntervention: () => void;
  onSendAlert: () => void;
  onPlaceHold: () => void;
  onLiftHold: (holdId: string) => void;
}

export const StudentDetailPanel: React.FC<StudentDetailPanelProps> = ({
  selectedStudent,
  thresholds,
  loadingDetail,
  gpaChartData,
  coursePerformance,
  interventionTimeline,
  interventions,
  onClose,
  onLogIntervention,
  onSendAlert,
  onPlaceHold,
  onLiftHold,
}) => {
  return (
    <Modal
      isOpen={!!selectedStudent}
      onClose={onClose}
      title={`${selectedStudent.name} — Risk Assessment`}
      size="full"
    >
      <div className="space-y-6">
        {/* Student Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className={`w-14 h-14 rounded-2xl flex items-center justify-center ${
              selectedStudent.severity === 'critical' ? 'bg-red-100 dark:bg-red-900/30' :
              selectedStudent.severity === 'warning' ? 'bg-amber-100 dark:bg-amber-900/30' :
              'bg-blue-100 dark:bg-blue-900/30'
            }`}>
              <i className={`fa-solid fa-user-graduate text-xl ${
                selectedStudent.severity === 'critical' ? 'text-red-600 dark:text-red-400' :
                selectedStudent.severity === 'warning' ? 'text-amber-600 dark:text-amber-400' :
                'text-blue-600 dark:text-blue-400'
              }`} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">{selectedStudent.name}</h3>
              <p className="text-sm text-slate-500">{selectedStudent.studentId} | {selectedStudent.programme || 'N/A'} | Level {selectedStudent.level}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={SEVERITY_CONFIG[selectedStudent.severity].variant} dot>
              {SEVERITY_CONFIG[selectedStudent.severity].label} &mdash; Score: {selectedStudent.riskScore}
            </Badge>
          </div>
        </div>

        {/* Risk Factor Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
            <p className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">CGPA</p>
            <p className={`text-xl font-bold ${selectedStudent.cgpa < thresholds.cgpaCritical ? 'text-red-600' : selectedStudent.cgpa < thresholds.cgpaWarning ? 'text-amber-600' : 'text-emerald-600'}`}>
              {selectedStudent.cgpa > 0 ? selectedStudent.cgpa.toFixed(2) : '\u2014'}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
            <p className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">Attendance</p>
            <p className={`text-xl font-bold ${selectedStudent.attendancePct < thresholds.attendanceCritical ? 'text-red-600' : selectedStudent.attendancePct < thresholds.attendanceWarning ? 'text-amber-600' : 'text-emerald-600'}`}>
              {selectedStudent.attendancePct}%
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
            <p className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">Outstanding Balance</p>
            <p className={`text-xl font-bold ${selectedStudent.outstandingBalance > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
              {selectedStudent.outstandingBalance > 0 ? `GHS ${selectedStudent.outstandingBalance.toFixed(0)}` : '\u2014'}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
            <p className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">Standing</p>
            <p className="text-xl font-bold text-slate-900 dark:text-white">{selectedStudent.academicStanding.replace(/_/g, ' ')}</p>
          </div>
        </div>

        {/* Risk Factors */}
        <div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-2">Risk Factors</h4>
          <div className="flex flex-wrap gap-2">
            {selectedStudent.riskFactors.map((f, i) => (
              <div
                key={i}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm border ${
                  f.category === 'academic' ? 'bg-red-50 border-red-200 text-red-700 dark:bg-red-900/20 dark:border-red-800/50 dark:text-red-400' :
                  f.category === 'attendance' ? 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-900/20 dark:border-amber-800/50 dark:text-amber-400' :
                  f.category === 'financial' ? 'bg-purple-50 border-purple-200 text-purple-700 dark:bg-purple-900/20 dark:border-purple-800/50 dark:text-purple-400' :
                  'bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-900/20 dark:border-blue-800/50 dark:text-blue-400'
                }`}
                title={f.detail}
              >
                <i className={f.icon} />
                <span className="font-medium">{f.label}</span>
                <span className="text-xs opacity-75">{f.detail}</span>
              </div>
            ))}
          </div>
        </div>

        {loadingDetail ? (
          <div className="flex items-center justify-center py-10">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600" />
          </div>
        ) : (
          <>
            {/* GPA Trend Chart */}
            {gpaChartData.length > 0 && (
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-2">GPA Trend</h4>
                <Card>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={gpaChartData} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="semester" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                        <YAxis domain={[0, 4]} ticks={[0, 1, 2, 3, 4]} tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                        <RechartsTooltip />
                        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: '11px' }} />
                        <Line type="monotone" dataKey="semesterGpa" name="Semester GPA" stroke="#3b82f6" strokeWidth={2} dot={{ r: 3 }} />
                        <Line type="monotone" dataKey="cgpa" name="CGPA" stroke="#ef4444" strokeWidth={2} dot={{ r: 3 }} />
                        {/* Threshold reference line */}
                        <Line type="monotone" dataKey={() => thresholds.cgpaCritical} name={`Threshold (${thresholds.cgpaCritical})`} stroke="#e2e8f0" strokeDasharray="5 5" strokeWidth={1} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </Card>
              </div>
            )}

            {/* Course Performance */}
            {coursePerformance.length > 0 && (
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-2">Course Performance</h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                  {coursePerformance.map((c, i) => (
                    <div key={i} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between">
                      <div>
                        <p className="text-xs font-bold text-slate-900 dark:text-white">{c.course}</p>
                        <p className="text-[10px] text-slate-400">{c.score}%</p>
                      </div>
                      <Badge
                        variant={
                          c.grade === 'F' || c.grade === 'E' ? 'danger' :
                          c.grade === 'D' || c.grade === 'D+' ? 'warning' :
                          'success'
                        }
                        size="sm"
                      >
                        {c.grade}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Active Holds */}
            {selectedStudent.activeHolds.length > 0 && (
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-2">Active Holds</h4>
                <div className="space-y-2">
                  {selectedStudent.activeHolds.map(h => (
                    <div key={h.id} className="flex items-center justify-between p-3 rounded-xl bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800/50">
                      <div className="flex items-center gap-2">
                        <i className="fa-solid fa-lock text-red-500" />
                        <div>
                          <p className="text-sm font-medium text-red-700 dark:text-red-400">{h.type} Hold</p>
                          <p className="text-xs text-red-500/70">{h.reason}</p>
                        </div>
                      </div>
                      <Button variant="ghost" size="sm" onClick={() => onLiftHold(h.id)}>
                        <i className="fa-solid fa-unlock mr-1" /> Lift
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Intervention History */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">Intervention History</h4>
                <span className="text-xs text-slate-400">{interventions.length} record(s)</span>
              </div>
              <Timeline events={interventionTimeline} />
            </div>
          </>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <Button variant="primary" size="sm" onClick={onLogIntervention}>
            <i className="fa-solid fa-clipboard-check mr-1.5" /> Log Intervention
          </Button>
          <Button variant="secondary" size="sm" onClick={onSendAlert}>
            <i className="fa-solid fa-envelope mr-1.5" /> Send Alert
          </Button>
          <Button variant="secondary" size="sm" onClick={onPlaceHold}>
            <i className="fa-solid fa-lock mr-1.5" /> Place Hold
          </Button>
        </div>
      </div>
    </Modal>
  );
};
