import React from 'react';
import { User, UserRole } from '../../types';
import { PageHeader, Button, Input, Select, Card } from '../../components/ui';

export interface UserTabHeaderProps {
  user: User;
  activeTab: 'STUDENTS' | 'STAFF';
  onTabChange: (tab: 'STUDENTS' | 'STAFF') => void;
  searchTerm: string;
  onSearchChange: (value: string) => void;
  showUnregisteredOnly: boolean;
  onShowUnregisteredChange: (checked: boolean) => void;
  // Template menu
  showTemplateMenu: boolean;
  onToggleTemplateMenu: () => void;
  templateMenuRef: React.RefObject<HTMLDivElement | null>;
  selectedProgramForTemplate: string;
  onProgramForTemplateChange: (value: string) => void;
  allPrograms: string[];
  onDownloadTemplate: (role: 'STUDENT' | 'TUTOR' | 'HOD') => void;
  // Actions
  isProcessing: boolean;
  onBulkUploadClick: () => void;
  onCreateUser: () => void;
  addUserButtonRef?: React.Ref<HTMLButtonElement>;
}

export const UserTabHeader: React.FC<UserTabHeaderProps> = ({
  user,
  activeTab,
  onTabChange,
  searchTerm,
  onSearchChange,
  showUnregisteredOnly,
  onShowUnregisteredChange,
  showTemplateMenu,
  onToggleTemplateMenu,
  templateMenuRef,
  selectedProgramForTemplate,
  onProgramForTemplateChange,
  allPrograms,
  onDownloadTemplate,
  isProcessing,
  onBulkUploadClick,
  onCreateUser,
  addUserButtonRef,
}) => {
  return (
    <>
      <PageHeader
        title="User Management"
        icon="fa-solid fa-users-gear"
        subtitle={user?.role === UserRole.HOD ? `Managing ${user.department} Department` : 'Manage and configure system users.'}
        actions={
          <div className="flex flex-wrap gap-3">
            {user?.role === UserRole.ADMIN && (
              <div className="relative" ref={templateMenuRef}>
                <Button
                  variant="outline"
                  onClick={onToggleTemplateMenu}
                  icon="fa-solid fa-file-arrow-down"
                  iconRight="fa-solid fa-chevron-down"
                >
                  <span className="hidden sm:inline">Templates</span>
                </Button>

                {showTemplateMenu && (
                  <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-slate-800 rounded-lg shadow-xl border border-slate-100 dark:border-slate-700 z-50 overflow-hidden">
                    <div className="py-1">
                      <div className="px-4 py-2 text-xs font-bold text-slate-400 uppercase tracking-wider bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800">
                        Data Integrity Mode
                      </div>

                      <div className="p-3 border-b border-slate-100 dark:border-slate-800">
                        <Select
                          label="Select Target Program (Required)"
                          value={selectedProgramForTemplate}
                          onChange={(e) => onProgramForTemplateChange(e.target.value)}
                          placeholder="-- Choose Program --"
                          options={allPrograms.map(p => ({ value: p, label: p }))}
                        />
                      </div>

                      <button
                        onClick={() => onDownloadTemplate('STUDENT')}
                        className="w-full text-left px-4 py-3 text-sm flex items-center transition hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
                      >
                        <i className="fa-solid fa-graduation-cap w-5 text-center mr-2 text-emerald-600"></i>
                        <div>
                          <span className="block font-medium">Download Student Template</span>
                          <span className="text-xs text-slate-500">Includes Program & DOB</span>
                        </div>
                      </button>

                      <div className="border-t border-slate-100 dark:border-slate-800 my-1"></div>

                      <button onClick={() => onDownloadTemplate('TUTOR')} className="w-full text-left px-4 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center">
                        <i className="fa-solid fa-chalkboard-user w-5 text-center mr-2 text-blue-600"></i>
                        Tutor Template
                      </button>
                      <button onClick={() => onDownloadTemplate('HOD')} className="w-full text-left px-4 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center">
                        <i className="fa-solid fa-user-tie w-5 text-center mr-2 text-purple-600"></i>
                        HOD Template
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {user?.role === UserRole.ADMIN && (
              <Button
                variant="outline"
                onClick={onBulkUploadClick}
                disabled={isProcessing}
                loading={isProcessing}
                icon="fa-solid fa-file-csv"
              >
                <span className="hidden sm:inline">Bulk Import</span>
              </Button>
            )}

            <Button
              variant="primary"
              onClick={onCreateUser}
              ref={addUserButtonRef}
              icon="fa-solid fa-user-plus"
            >
              Add User
            </Button>
          </div>
        }
      />

      {/* TABS & SEARCH */}
      <div className="space-y-4">
        <div className="flex border-b border-slate-200 dark:border-slate-700">
          <button
            onClick={() => onTabChange('STUDENTS')}
            className={`px-6 py-3 text-sm font-bold uppercase tracking-wide transition-all border-b-2 ${
              activeTab === 'STUDENTS'
                ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400 dark:border-emerald-500'
                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400'
            }`}
          >
            <i className="fa-solid fa-user-graduate mr-2"></i> Student Management
          </button>
          <button
            onClick={() => onTabChange('STAFF')}
            className={`px-6 py-3 text-sm font-bold uppercase tracking-wide transition-all border-b-2 ${
              activeTab === 'STAFF'
                ? 'border-blue-600 text-blue-700 dark:text-blue-400 dark:border-blue-500'
                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400'
            }`}
          >
            <i className="fa-solid fa-chalkboard-user mr-2"></i> Staff Management
          </button>
        </div>

        <Card>
          <div className="flex flex-col md:flex-row gap-4 items-center">
            <div className="flex-1">
              <Input
                type="text"
                icon="fa-solid fa-magnifying-glass"
                placeholder={activeTab === 'STUDENTS' ? "Search Students by Name, Index Number or Email..." : "Search Staff..."}
                value={searchTerm}
                onChange={(e) => onSearchChange(e.target.value)}
              />
            </div>
            {activeTab === 'STUDENTS' && (
              <label className="flex items-center gap-2 cursor-pointer bg-slate-50 dark:bg-slate-900 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700">
                <input
                  type="checkbox"
                  checked={showUnregisteredOnly}
                  onChange={(e) => onShowUnregisteredChange(e.target.checked)}
                  className="rounded text-brand-600 focus:ring-brand-500"
                />
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Show Unregistered Only</span>
                {showUnregisteredOnly && (
                  <span className="ml-1 flex h-2 w-2 rounded-full bg-amber-500"></span>
                )}
              </label>
            )}
          </div>
        </Card>
      </div>
    </>
  );
};
