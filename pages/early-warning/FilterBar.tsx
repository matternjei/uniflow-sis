import React from 'react';
import { Tabs, Select } from '../../components/ui';
import type { RiskCategory, AtRiskStudent } from './types';

export interface FilterBarProps {
  students: AtRiskStudent[];
  criticalCount: number;
  warningCount: number;
  watchCount: number;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  filterDept: string;
  setFilterDept: (d: string) => void;
  filterLevel: string;
  setFilterLevel: (l: string) => void;
  filterRiskType: RiskCategory | 'all';
  setFilterRiskType: (t: RiskCategory | 'all') => void;
  deptOptions: { value: string; label: string }[];
  levelOptions: { value: string; label: string }[];
  riskTypeOptions: { value: string; label: string }[];
}

export const FilterBar: React.FC<FilterBarProps> = ({
  students,
  criticalCount,
  warningCount,
  watchCount,
  activeTab,
  setActiveTab,
  searchQuery,
  setSearchQuery,
  filterDept,
  setFilterDept,
  filterLevel,
  setFilterLevel,
  filterRiskType,
  setFilterRiskType,
  deptOptions,
  levelOptions,
  riskTypeOptions,
}) => {
  return (
    <>
      <Tabs
        variant="pills"
        tabs={[
          { key: 'all', label: 'All At-Risk', count: students.length },
          { key: 'critical', label: 'Critical', count: criticalCount, icon: 'fa-solid fa-circle-exclamation' },
          { key: 'warning', label: 'Warning', count: warningCount, icon: 'fa-solid fa-triangle-exclamation' },
          { key: 'watch', label: 'Watch', count: watchCount, icon: 'fa-solid fa-eye' },
        ]}
        activeKey={activeTab}
        onChange={setActiveTab}
      />

      {/* Filter Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="lg:col-span-2">
          <div className="relative">
            <i className="fa-solid fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
            <input
              type="text"
              placeholder="Search by name or student ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500"
            />
          </div>
        </div>
        <Select
          options={deptOptions}
          value={filterDept}
          onChange={(e) => setFilterDept(e.target.value)}
        />
        <Select
          options={levelOptions}
          value={filterLevel}
          onChange={(e) => setFilterLevel(e.target.value)}
        />
        <Select
          options={riskTypeOptions}
          value={filterRiskType}
          onChange={(e) => setFilterRiskType(e.target.value as RiskCategory | 'all')}
        />
      </div>
    </>
  );
};
