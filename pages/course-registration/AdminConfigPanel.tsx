import React from 'react';
import CourseMounting from '../../components/admin/CourseMounting';
import { Button } from '../../components/ui';
import { AdminConfigPanelProps } from './types';

export const AdminConfigPanel: React.FC<AdminConfigPanelProps> = ({
    targetYear,
    setTargetYear,
    targetSemester,
    setTargetSemester,
    targetDeadline,
    setTargetDeadline,
    targetIsOpen,
    setTargetIsOpen,
    targetLevel,
    setTargetLevel,
    targetProgrammeId,
    setTargetProgrammeId,
    programmes,
    processing,
    adminChecklist,
    adminFilterType,
    setAdminFilterType,
    adminSearch,
    setAdminSearch,
    staffingSummary,
    handleBatchMount,
    handleConfigSaveAndExit,
}) => {
    return (
        <div className="bg-white/95 dark:bg-slate-800 p-5 md:p-6 rounded-[24px] border border-[#bec9c5]/70 dark:border-slate-700 space-y-5 animate-slide-up shadow-soft">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <CourseMounting
                    targetYear={targetYear}
                    setTargetYear={setTargetYear}
                    targetSemester={targetSemester}
                    setTargetSemester={setTargetSemester}
                    targetLevel={targetLevel}
                    setTargetLevel={setTargetLevel}
                    targetProgrammeId={targetProgrammeId}
                    setTargetProgrammeId={setTargetProgrammeId}
                    programmes={programmes}
                    onMount={handleBatchMount}
                    processing={processing}
                    checklistCount={adminChecklist.length}
                />

                <div className="space-y-4">
                    <div className="space-y-3 bg-[#f1f8f7] dark:bg-slate-900/60 p-5 rounded-2xl border border-[#bec9c5]/70 dark:border-slate-700">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">2. Target Session Deadline</label>
                        <div className="flex flex-col gap-3 mt-2">
                            <input
                                type="datetime-local"
                                value={targetDeadline}
                                onChange={(e) => setTargetDeadline(e.target.value)}
                                className="w-full p-3 rounded-xl border-none bg-slate-50 dark:bg-slate-900 text-sm focus:ring-2 focus:ring-brand-500 text-slate-900 dark:text-white"
                            />
                        </div>
                    </div>
                    <div className="space-y-3 bg-[#f1f8f7] dark:bg-slate-900/60 p-5 rounded-2xl border border-[#bec9c5]/70 dark:border-slate-700">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">3. Portal Visibility</label>
                        <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-900 rounded-xl mt-2">
                            <span className={`text-xs font-black uppercase ${targetIsOpen ? 'text-emerald-500' : 'text-slate-400'}`}>
                                {targetIsOpen ? 'Public / Open' : 'Private / Closed'}
                            </span>
                            <button
                                onClick={() => setTargetIsOpen(!targetIsOpen)}
                                className={`relative inline-flex h-7 w-12 items-center rounded-full transition-all focus:outline-none ${targetIsOpen ? 'bg-emerald-500' : 'bg-slate-300'}`}
                            >
                                <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-md transition-transform ${targetIsOpen ? 'translate-x-6' : 'translate-x-1'}`} />
                            </button>
                        </div>
                    </div>
                </div>

                <div className="space-y-2 bg-[#f1f8f7] dark:bg-slate-900/60 p-4 rounded-2xl border border-[#bec9c5]/70 dark:border-slate-700">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">4. Assignment Summary</label>
                    <div className="mt-2 space-y-2">
                        <div className="flex justify-between items-center p-2 bg-slate-50 dark:bg-slate-900 rounded-lg">
                            <span className="text-xs font-bold text-slate-500 uppercase">Mounted</span>
                            <span className="text-sm font-black text-slate-900 dark:text-white">{staffingSummary.total}</span>
                        </div>
                        <div className={`flex justify-between items-center p-2 rounded-lg border transition-colors ${staffingSummary.unassigned > 0 ? 'bg-amber-50 border-amber-100 text-amber-700' : 'bg-emerald-50 border-emerald-100 text-emerald-700'}`}>
                            <span className="text-xs font-bold uppercase">Gaps</span>
                            <span className="text-sm font-black">{staffingSummary.unassigned}</span>
                        </div>
                        {staffingSummary.unassigned > 0 && (
                            <Button
                                variant="danger"
                                size="sm"
                                fullWidth
                                icon="fa-solid fa-exclamation-triangle"
                                onClick={() => setAdminFilterType('UNASSIGNED')}
                                className="text-[10px] font-black uppercase tracking-widest !bg-amber-600 hover:!bg-amber-700"
                            >
                                View Staffing Gaps
                            </Button>
                        )}
                    </div>
                </div>
            </div>

            <div className="pt-5 border-t border-[#bec9c5]/60 dark:border-slate-700 flex flex-col md:flex-row justify-between items-center gap-4">
                <div className="flex items-center gap-3 flex-wrap">
                    <div className="flex gap-2 bg-[#f1f8f7] dark:bg-slate-900/60 p-1 rounded-xl border border-[#bec9c5]/70 dark:border-slate-700">
                        <button
                            onClick={() => setAdminFilterType('ALL')}
                            className={`px-4 py-2 text-[10px] font-black uppercase tracking-widest rounded-lg transition-all ${adminFilterType === 'ALL' ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-400 hover:text-slate-600'}`}
                        >
                            All Courses
                        </button>
                        <button
                            onClick={() => setAdminFilterType('UNASSIGNED')}
                            className={`px-4 py-2 text-[10px] font-black uppercase tracking-widest rounded-lg transition-all ${adminFilterType === 'UNASSIGNED' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-amber-600'}`}
                        >
                            Unassigned Only
                        </button>
                    </div>
                    <div className="relative">
                        <i className="fa-solid fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
                        <input
                            type="text"
                            placeholder="Search courses..."
                            value={adminSearch}
                            onChange={(e) => setAdminSearch(e.target.value)}
                            className="pl-8 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none w-56"
                        />
                    </div>
                </div>
                <Button
                    variant="primary"
                    size="sm"
                    loading={processing}
                    disabled={!targetYear}
                    icon="fa-solid fa-check-double"
                    onClick={handleConfigSaveAndExit}
                >
                    Save Session
                </Button>
            </div>
        </div>
    );
};
