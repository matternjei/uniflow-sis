import InitialsAvatar from '../../components/ui/InitialsAvatar';
import React from 'react';
import { User, UserRole, Student } from '../../types';
import { Card, Badge, Button, EmptyState } from '../../components/ui';
import GuardedUI from '../../components/GuardedUI';

export interface UserDataTableProps {
  activeTab: 'STUDENTS' | 'STAFF';
  paginatedUsers: User[];
  filteredUsersCount: number;
  registeredIds: string[];
  currentUser: User;
  // Pagination
  currentPage: number;
  totalPages: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  // Actions
  onEdit: (user: User) => void;
  onResetPassword: (user: User) => void;
  onPromote: (user: User) => void;
  onDelete: (userId: string) => void;
}

const formatDate = (isoString?: string) => {
  if (!isoString) return '-';
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return isoString;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

export const UserDataTable: React.FC<UserDataTableProps> = ({
  activeTab,
  paginatedUsers,
  filteredUsersCount,
  registeredIds,
  currentUser,
  currentPage,
  totalPages,
  pageSize,
  onPageChange,
  onEdit,
  onResetPassword,
  onPromote,
  onDelete,
}) => {
  return (
    <Card padding="none">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
            <tr>
              {activeTab === 'STUDENTS' ? (
                <>
                  <th className="px-6 py-4">Index Number</th>
                  <th className="px-6 py-4">Full Name</th>
                  <th className="px-6 py-4">Sex</th>
                  <th className="px-6 py-4">Date of Birth</th>
                  <th className="px-6 py-4">Department / Program</th>
                  <th className="px-6 py-4">Status</th>
                </>
              ) : (
                <>
                  <th className="px-6 py-4">Staff User</th>
                  <th className="px-6 py-4">Role</th>
                  <th className="px-6 py-4">Sex</th>
                  <th className="px-6 py-4">Department</th>
                </>
              )}
              <th className="px-6 py-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
            {paginatedUsers.length === 0 ? (
              <tr>
                <td colSpan={activeTab === 'STUDENTS' ? 7 : 5}>
                  <EmptyState
                    icon="fa-solid fa-user-slash"
                    title="No matching users found"
                    description="Try adjusting your search or filters."
                  />
                </td>
              </tr>
            ) : (
              paginatedUsers.map((u) => {
                const isRegistered = registeredIds.includes((u as Student).studentId || u.id);
                return (
                  <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition">
                    {activeTab === 'STUDENTS' ? (
                      <>
                        <td className="px-6 py-4 font-mono font-bold text-slate-700 dark:text-slate-300">{u.id}</td>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <InitialsAvatar src={u.avatarUrl} name={u.name} className="w-8 h-8 rounded-full bg-slate-200" />
                            <div className="flex flex-col">
                              <span className="font-bold text-slate-900 dark:text-white">{u.name}</span>
                              <span className="text-xs text-slate-500">{u.email}</span>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4 text-slate-600 dark:text-slate-400">{u.sex ? (u.sex === 'MALE' ? 'Male' : 'Female') : '-'}</td>
                        <td className="px-6 py-4 text-slate-600 dark:text-slate-400">{formatDate((u as Student).dateOfBirth)}</td>
                        <td className="px-6 py-4">
                          <div className="flex flex-col">
                            <span className="font-medium text-slate-900 dark:text-white">{u.department || 'Unassigned'}</span>
                            <span className="text-xs text-slate-500">{u.program || '-'}</span>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <Badge variant={isRegistered ? 'success' : 'warning'} size="sm">
                            {isRegistered ? 'Registered' : 'Pending'}
                          </Badge>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <InitialsAvatar src={u.avatarUrl} name={u.name} className="w-8 h-8 rounded-full bg-slate-200" />
                            <div>
                              <p className="text-sm font-bold text-slate-900 dark:text-white">{u.name}</p>
                              <p className="text-xs text-slate-500">{u.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <Badge variant={
                            u.role === UserRole.ADMIN ? 'danger' :
                            u.role === UserRole.HOD ? 'default' :
                            u.role === UserRole.PRINCIPAL ? 'warning' :
                            u.role === UserRole.TUTOR ? 'info' :
                            u.role === UserRole.STUDENT ? 'success' : 'neutral'
                          }>
                            {u.role}
                          </Badge>
                        </td>
                        <td className="px-6 py-4 text-slate-600 dark:text-slate-400">{u.sex ? (u.sex === 'MALE' ? 'Male' : 'Female') : '-'}</td>
                        <td className="px-6 py-4 text-slate-600 dark:text-slate-400 text-sm">{u.department || 'Unassigned'}</td>
                      </>
                    )}
                    <td className="px-6 py-4 text-right flex justify-end gap-2">
                      <Button variant="ghost" size="sm" onClick={() => onEdit(u)} title="Edit" icon="fa-solid fa-pen" />
                      <GuardedUI requiredPrivilege="users.reset_password">
                        {u.id !== currentUser?.id && (
                          <Button variant="ghost" size="sm" onClick={() => onResetPassword(u)} title="Reset Password" icon="fa-solid fa-key" className="hover:text-amber-600" />
                        )}
                      </GuardedUI>
                      {u.role === UserRole.TUTOR && currentUser?.role === UserRole.ADMIN && (
                        <Button variant="ghost" size="sm" onClick={() => onPromote(u)} title="Promote to HOD" icon="fa-solid fa-arrow-up-right-dots" className="hover:text-emerald-600" />
                      )}
                      {u.id !== currentUser?.id && currentUser?.role === UserRole.ADMIN && (
                        <Button variant="ghost" size="sm" onClick={() => onDelete(u.id)} title="Delete" icon="fa-solid fa-trash" className="hover:text-red-600" />
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between px-6 py-3 border-t border-slate-100 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30">
          <p className="text-xs text-slate-500">
            Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredUsersCount)} of {filteredUsersCount}
          </p>
          <div className="flex items-center gap-1">
            <button
              onClick={() => onPageChange(Math.max(1, currentPage - 1))}
              disabled={currentPage === 1}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <i className="fa-solid fa-chevron-left"></i>
            </button>
            {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
              let page: number;
              if (totalPages <= 5) { page = i + 1; }
              else if (currentPage <= 3) { page = i + 1; }
              else if (currentPage >= totalPages - 2) { page = totalPages - 4 + i; }
              else { page = currentPage - 2 + i; }
              return (
                <button
                  key={page}
                  onClick={() => onPageChange(page)}
                  className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                    currentPage === page
                      ? 'bg-brand-600 text-white border-brand-600'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {page}
                </button>
              );
            })}
            <button
              onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage === totalPages}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <i className="fa-solid fa-chevron-right"></i>
            </button>
          </div>
        </div>
      )}
    </Card>
  );
};
