import React from 'react';
import { Card, Button, Input } from '../../components/ui';
import type { RiskThresholds } from './types';
import { DEFAULT_THRESHOLDS } from './types';

export interface ThresholdConfigPanelProps {
  showConfig: boolean;
  isAdmin: boolean;
  editThresholds: RiskThresholds;
  setEditThresholds: (t: RiskThresholds) => void;
  savingConfig: boolean;
  onSave: () => void;
  onClose: () => void;
}

export const ThresholdConfigPanel: React.FC<ThresholdConfigPanelProps> = ({
  showConfig,
  isAdmin,
  editThresholds,
  setEditThresholds,
  savingConfig,
  onSave,
  onClose,
}) => {
  if (!showConfig || !isAdmin) return null;

  return (
    <Card className="border border-slate-200 dark:border-slate-700">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <i className="fa-solid fa-sliders text-brand-600" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Risk Thresholds Configuration</h3>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>
          <i className="fa-solid fa-xmark" />
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <Input
          label="CGPA Critical Threshold"
          type="number"
          step="0.1"
          value={String(editThresholds.cgpaCritical)}
          onChange={(e) => setEditThresholds({ ...editThresholds, cgpaCritical: parseFloat(e.target.value) || 0 })}
        />
        <Input
          label="CGPA Warning Threshold"
          type="number"
          step="0.1"
          value={String(editThresholds.cgpaWarning)}
          onChange={(e) => setEditThresholds({ ...editThresholds, cgpaWarning: parseFloat(e.target.value) || 0 })}
        />
        <Input
          label="Attendance Critical (%)"
          type="number"
          value={String(editThresholds.attendanceCritical)}
          onChange={(e) => setEditThresholds({ ...editThresholds, attendanceCritical: parseInt(e.target.value) || 0 })}
        />
        <Input
          label="Attendance Warning (%)"
          type="number"
          value={String(editThresholds.attendanceWarning)}
          onChange={(e) => setEditThresholds({ ...editThresholds, attendanceWarning: parseInt(e.target.value) || 0 })}
        />
        <Input
          label="Financial Critical (% Outstanding)"
          type="number"
          value={String(editThresholds.financialCriticalPct)}
          onChange={(e) => setEditThresholds({ ...editThresholds, financialCriticalPct: parseInt(e.target.value) || 0 })}
        />
        <Input
          label="Failed Courses Critical (#)"
          type="number"
          value={String(editThresholds.failedCoursesCritical)}
          onChange={(e) => setEditThresholds({ ...editThresholds, failedCoursesCritical: parseInt(e.target.value) || 0 })}
        />
      </div>

      <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
        <Button variant="ghost" onClick={() => { setEditThresholds(DEFAULT_THRESHOLDS); }}>
          Reset to Defaults
        </Button>
        <Button variant="primary" onClick={onSave} disabled={savingConfig}>
          {savingConfig ? 'Saving...' : 'Save Thresholds'}
        </Button>
      </div>
    </Card>
  );
};
