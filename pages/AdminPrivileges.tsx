import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, User } from '../types';
import { Navigate } from 'react-router-dom';
import { useToast } from '../components/Toast';
import { PageHeader, Badge, Button, Card, Input, Select } from '../components/ui';
import {
  getPermissionTree,
  getRoleTemplates,
  getUserPermissions,
  updateUserPermissions,
  getStaffUsers,
  getStudents,
} from '../services/dataService';
import type { PermissionModule, RoleTemplate, UserPermissions } from '../services/api';

// ── Module display names & icons ─────────────────────────────────────────────
const MODULE_META: Record<string, { label: string; icon: string }> = {
  students:      { label: 'Student Management',  icon: 'fa-solid fa-user-graduate' },
  results:       { label: 'Results & Grades',     icon: 'fa-solid fa-chart-bar' },
  courses:       { label: 'Course Management',    icon: 'fa-solid fa-book' },
  registrations: { label: 'Registrations',        icon: 'fa-solid fa-clipboard-list' },
  fees:          { label: 'Fees & Billing',       icon: 'fa-solid fa-credit-card' },
  clinical:      { label: 'Clinical',             icon: 'fa-solid fa-hospital' },
  attendance:    { label: 'Attendance',            icon: 'fa-solid fa-calendar-check' },
  holds:         { label: 'Holds',                 icon: 'fa-solid fa-lock' },
  clearance:     { label: 'Clearance & Graduation',icon: 'fa-solid fa-graduation-cap' },
  users:         { label: 'User Management',       icon: 'fa-solid fa-users-gear' },
  departments:   { label: 'Departments',           icon: 'fa-solid fa-building-columns' },
  announcements: { label: 'Announcements',         icon: 'fa-solid fa-bullhorn' },
  reports:       { label: 'Reports & Analytics',   icon: 'fa-solid fa-chart-pie' },
  system:        { label: 'System Settings',       icon: 'fa-solid fa-gear' },
  requests:      { label: 'Service Requests',      icon: 'fa-solid fa-ticket' },
};

const ENFORCED_PERMISSIONS = new Set([
  'users.assign_roles',
  'results.publish',
  'results.approve_principal',
  'results.approve_dept',
  'fees.record_payment',
  'system.settings',
  'reports.audit_log',
  'students.promote',
  'students.graduate',
  'students.demote',
  'students.update_standing',
  'academics.manage_sessions',
  'academics.manage_config',
  'academics.manage_courses',
  'academics.manage_programmes',
  'academics.manage_mounting',
  'academics.manage_semesters',
  'academics.promotion_rules',
  'fees.manage_catalog',
  'fees.bulk_adjust',
  'fees.manage_bills',
  'fees.bulk_generate',
  'fees.manage_bill_items',
  'clinical.manage_postings',
  'clinical.record_attendance',
  'clinical.manage_facilities',
  'clinical.manage_allocations',
  'clinical.manage_skills',
  'clinical.log_skills',
  'clinical.manage_osce_stations',
  'clinical.score_osce',
  'attendance.record',
  'attendance.view_summary',
  'attendance.debarment_check',
  'attendance.manage_corrections',
  'attendance.approve_corrections',
  'students.manage_holds',
  'students.manage_clearance',
  'students.manage_nmc',
  'communications.create_announcements',
  'communications.manage_calendar',
  'communications.view_sms_logs',
  'scheduling.manage_exam_slots',
  'scheduling.manage_class_schedules',
  'accommodation.manage_hostels',
  'accommodation.manage_rooms',
  'accommodation.manage_allocations',
  'early_warning.manage_config',
  'early_warning.manage_interventions',
  'results.correct',
  'results.historical_import',
  'results.manage_gpa_snapshots',
  'results.manage_assessment_config',
  'system.manage_request_types',
  'system.view_job_logs',
  'users.manage_guardians',
]);

const NOT_YET_ENFORCED_PERMISSIONS = new Set([
  'students.edit',
  'students.create',
  'students.delete',
  'students.bulk_import',
  'registrations.manage',
  'users.create',
  'users.edit',
  'users.delete',
  'users.reset_password',
  'departments.manage',
  'reports.export',
  'requests.create',
  'requests.manage',
  'results.enter_ca',
  'results.enter_exam',
  'results.submit',
  'results.return',
]);

const HIDDEN_PERMISSIONS = new Set([
  'students.view',
  'students.view_directory',
  'results.view',
  'courses.view',
  'registrations.view',
  'registrations.create',
  'fees.view',
  'clinical.view',
  'attendance.view',
  'holds.view',
  'clearance.view',
  'users.view',
  'departments.view',
  'announcements.view',
  'reports.view_analytics',
  'requests.view_own',
  'courses.create',
  'courses.edit',
  'courses.delete',
  'courses.mount',
  'fees.create',
  'fees.edit',
  'clinical.create',
  'clinical.manage',
  'attendance.manage',
  'holds.create',
  'holds.release',
  'clearance.manage',
  'clearance.graduate',
  'clearance.nmc',
  'announcements.create',
  'announcements.manage',
  'system.feature_flags',
  'system.academic_config',
  'users.impersonate',
]);

const AdminPrivileges: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();

  // Data
  const [permTree, setPermTree] = useState<PermissionModule[]>([]);
  const [roles, setRoles] = useState<RoleTemplate[]>([]);
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);

  // Selection
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [userPerms, setUserPerms] = useState<UserPermissions | null>(null);
  const [loadingPerms, setLoadingPerms] = useState(false);
  const [selectedRole, setSelectedRole] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');

  // Checkbox state — tracks what the admin is toggling
  const [checkedPerms, setCheckedPerms] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  // Expanded modules
  const [expandedModules, setExpandedModules] = useState<Set<string>>(new Set());

  // Permission Check
  if (user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  // Load initial data
  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const [tree, roleList, staff, students] = await Promise.all([
          getPermissionTree(),
          getRoleTemplates(),
          getStaffUsers(),
          getStudents(),
        ]);
        setPermTree(tree);
        setRoles(roleList);
        setAllUsers([...staff, ...students]);
      } catch (err: any) {
        showToast(err?.message || 'Failed to load privileges data', 'error');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  // Load selected user's permissions
  useEffect(() => {
    if (!selectedUserId) {
      setUserPerms(null);
      setCheckedPerms(new Set());
      setSelectedRole('');
      return;
    }
    const loadPerms = async () => {
      setLoadingPerms(true);
      try {
        const perms = await getUserPermissions(selectedUserId);
        setUserPerms(perms);
        setCheckedPerms(new Set(perms.effectivePermissions));
        setSelectedRole(perms.baseRoles[0] || '');
      } catch (err: any) {
        showToast(err?.message || 'Failed to load user permissions', 'error');
      } finally {
        setLoadingPerms(false);
      }
    };
    loadPerms();
  }, [selectedUserId]);

  // When base role changes, update checked perms to match template + user overrides
  const handleRoleChange = (roleName: string) => {
    setSelectedRole(roleName);
    const template = roles.find(r => r.name === roleName);
    if (template && userPerms) {
      const newSet = new Set([...template.permissions, ...userPerms.userOverrides]);
      setCheckedPerms(newSet);
    }
  };

  // Toggle individual permission.
  const togglePermission = (codename: string) => {
    setCheckedPerms(prev => {
      const next = new Set(prev);
      if (next.has(codename)) {
        next.delete(codename);
      } else {
        next.add(codename);
      }
      return next;
    });
  };

  // Toggle entire module — only toggleable (non-inherited) permissions are affected.
  const toggleModule = (module: PermissionModule) => {
    const moduleCodes = module.permissions.map(p => p.codename);
    const allChecked = moduleCodes.every(c => checkedPerms.has(c));
    setCheckedPerms(prev => {
      const next = new Set(prev);
      if (allChecked) {
        moduleCodes.forEach(c => next.delete(c));
      } else {
        moduleCodes.forEach(c => next.add(c));
      }
      return next;
    });
  };

  // Save permissions
  const handleSave = async () => {
    if (!selectedUserId || !userPerms) return;
    setSaving(true);
    try {
      const roleTemplate = roles.find(r => r.name === selectedRole);
      const rolePerms = new Set(roleTemplate?.permissions ?? []);
      const deniedPerms = new Set(userPerms.deniedPermissions ?? []);
      const grantablePerms = new Set([...rolePerms, ...userPerms.userOverrides]);

      const addPerms = [...checkedPerms].filter(p => !rolePerms.has(p) || deniedPerms.has(p));
      const removePerms = [...grantablePerms].filter(p => !checkedPerms.has(p));

      const result = await updateUserPermissions(selectedUserId, {
        baseRole: selectedRole !== userPerms.baseRoles[0] ? selectedRole : undefined,
        addPermissions: addPerms.length > 0 ? addPerms : undefined,
        removePermissions: removePerms.length > 0 ? removePerms : undefined,
      });

      // Normalise the POST response — backend may omit groupPermissions/userOverrides
      const normalised: UserPermissions = {
        ...result,
        groupPermissions: result.groupPermissions ?? userPerms.groupPermissions ?? [],
        userOverrides: result.userOverrides ?? userPerms.userOverrides ?? [],
        deniedPermissions: result.deniedPermissions ?? [],
        effectivePermissions: result.effectivePermissions ?? [],
      };
      setUserPerms(normalised);
      setCheckedPerms(new Set(normalised.effectivePermissions));
      showToast('Permissions updated successfully.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to update permissions', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Filter users
  const filteredUsers = useMemo(() => {
    if (!searchTerm) return allUsers;
    const term = searchTerm.toLowerCase();
    return allUsers.filter(u =>
      u.name.toLowerCase().includes(term) ||
      u.email.toLowerCase().includes(term) ||
      u.id.toLowerCase().includes(term) ||
      u.role.toLowerCase().includes(term)
    );
  }, [allUsers, searchTerm]);

  const selectedUser = allUsers.find(u => u.id === selectedUserId);
  const visibleRoles = useMemo(() => roles.filter(r => r.name !== 'Registrar'), [roles]);
  const visiblePermTree = useMemo(() => (
    permTree
      .map(module => ({
        ...module,
        permissions: module.permissions.filter(perm => (
          !HIDDEN_PERMISSIONS.has(perm.codename) &&
          (ENFORCED_PERMISSIONS.has(perm.codename) || NOT_YET_ENFORCED_PERMISSIONS.has(perm.codename))
        )),
      }))
      .filter(module => module.permissions.length > 0)
  ), [permTree]);

  // Check if changes exist
  const hasChanges = useMemo(() => {
    if (!userPerms) return false;
    const original = new Set(userPerms.effectivePermissions);
    if (checkedPerms.size !== original.size) return true;
    for (const p of checkedPerms) {
      if (!original.has(p)) return true;
    }
    if (selectedRole !== (userPerms.baseRoles[0] || '')) return true;
    return false;
  }, [checkedPerms, userPerms, selectedRole]);

  const toggleExpanded = (module: string) => {
    setExpandedModules(prev => {
      const next = new Set(prev);
      if (next.has(module)) next.delete(module);
      else next.add(module);
      return next;
    });
  };

  // All permissions flat list for stats
  const allPermCodes = useMemo(() => visiblePermTree.flatMap(m => m.permissions.map(p => p.codename)), [visiblePermTree]);
  const visibleCheckedCount = useMemo(
    () => allPermCodes.filter(code => checkedPerms.has(code)).length,
    [allPermCodes, checkedPerms],
  );

  if (loading) {
    return (
      <div className="space-y-5 pb-20">
        <PageHeader title="Privileges" subtitle="Loading permissions..." icon="fa-solid fa-shield-halved" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map(i => (
            <Card key={i} variant="panel"><div className="h-64 animate-pulse bg-slate-100 dark:bg-slate-800 rounded-lg" /></Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-20">
      <PageHeader
        title="Privileges"
        subtitle="Manage user roles and individual permissions."
        icon="fa-solid fa-shield-halved"
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* ── Left Panel: User List ──────────────────────────────────── */}
        <div className="lg:col-span-1 space-y-4">
          <Card variant="panel">
            <Input
              icon="fa-solid fa-magnifying-glass"
              placeholder="Search users..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
          </Card>

          <Card padding="none" variant="panel">
            <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700">
              {filteredUsers.length === 0 ? (
                <div className="p-6 text-center text-slate-400 text-sm">No users found</div>
              ) : (
                filteredUsers.map(u => (
                  <button
                    key={u.id}
                    onClick={() => setSelectedUserId(u.id)}
                    className={`w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-[#f1f8f7] dark:hover:bg-slate-800/50 transition ${
                      selectedUserId === u.id ? 'bg-brand-50 dark:bg-brand-900/20 border-l-4 border-brand-500' : ''
                    }`}
                  >
                    <img
                      src={u.avatarUrl || `https://ui-avatars.com/api/?name=${u.name}&size=32`}
                      alt=""
                      className="w-8 h-8 rounded-full bg-slate-100 object-cover"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{u.name}</p>
                      <p className="text-xs text-slate-500 truncate">{u.email}</p>
                    </div>
                    <Badge
                      size="sm"
                      variant={
                        u.role === UserRole.ADMIN ? 'danger' :
                        u.role === UserRole.HOD ? 'default' :
                        u.role === UserRole.TUTOR ? 'info' : 'success'
                      }
                    >
                      {u.role}
                    </Badge>
                  </button>
                ))
              )}
            </div>
          </Card>

          {/* Role Templates Summary */}
          <Card variant="panel">
            <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300 mb-3">
              <i className="fa-solid fa-layer-group mr-2 text-brand-500"></i>Role Templates
            </h3>
            <div className="space-y-2">
              {visibleRoles.map(r => (
                <div key={r.id} className="flex items-center justify-between text-sm">
                  <span className="text-slate-600 dark:text-slate-400">{r.name}</span>
                  <span className="text-xs text-slate-400">
                    {r.permissions.filter(code => !HIDDEN_PERMISSIONS.has(code)).length}/{allPermCodes.length} perms &middot; {r.userCount} users
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* ── Right Panel: Permission Tree ────────────────────────────── */}
        <div className="lg:col-span-2 space-y-4">
          {!selectedUserId ? (
            <Card variant="panel">
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mb-4">
                  <i className="fa-solid fa-arrow-left text-2xl"></i>
                </div>
                <h3 className="text-lg font-bold text-slate-700 dark:text-slate-300 mb-2">Select a User</h3>
                <p className="text-sm text-slate-500 max-w-sm">
                  Choose a user from the list to view and manage their permissions.
                </p>
              </div>
            </Card>
          ) : loadingPerms ? (
            <Card variant="panel">
              <div className="flex items-center justify-center py-16">
                <i className="fa-solid fa-circle-notch fa-spin text-brand-500 text-2xl mr-3"></i>
                <span className="text-slate-500">Loading permissions...</span>
              </div>
            </Card>
          ) : (
            <>
              {/* User Header + Base Role Selector */}
              <Card variant="panel">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <img
                      src={selectedUser?.avatarUrl || `https://ui-avatars.com/api/?name=${selectedUser?.name}&size=40`}
                      alt=""
                      className="w-10 h-10 rounded-full bg-slate-100 object-cover"
                    />
                    <div>
                      <h3 className="font-bold text-slate-900 dark:text-white">{selectedUser?.name}</h3>
                      <p className="text-xs text-slate-500">{selectedUser?.email} &middot; {selectedUser?.id}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <Select
                      value={selectedRole}
                      onChange={e => handleRoleChange(e.target.value)}
                      className="min-w-[160px]"
                      placeholder="-- Select Base Role --"
                      options={visibleRoles.map(r => ({ value: r.name, label: r.name }))}
                    />
                    <Button
                      variant="primary"
                      onClick={handleSave}
                      disabled={!hasChanges || saving}
                      loading={saving}
                      icon="fa-solid fa-floppy-disk"
                    >
                      Save
                    </Button>
                  </div>
                </div>
                {/* Stats bar */}
                <div className="flex items-center gap-4 mt-4 pt-4 border-t border-[#bec9c5]/60 dark:border-slate-700 text-xs text-slate-500">
                  <span>
                    <i className="fa-solid fa-check-double text-emerald-500 mr-1"></i>
                    {visibleCheckedCount}/{allPermCodes.length} permissions active
                  </span>
                  {userPerms && userPerms.userOverrides.length > 0 && (
                    <span>
                      <i className="fa-solid fa-plus text-amber-500 mr-1"></i>
                      {userPerms.userOverrides.length} custom overrides
                    </span>
                  )}
                  {userPerms && (userPerms.deniedPermissions ?? []).length > 0 && (
                    <span>
                      <i className="fa-solid fa-ban text-rose-500 mr-1"></i>
                      {(userPerms.deniedPermissions ?? []).length} deny overrides
                    </span>
                  )}
                  {hasChanges && (
                    <span className="text-brand-600 font-medium">
                      <i className="fa-solid fa-circle-exclamation mr-1"></i>Unsaved changes
                    </span>
                  )}
                </div>
              </Card>

              {/* Permission Tree */}
              <div className="space-y-3">
                {visiblePermTree.map(module => {
                  const meta = MODULE_META[module.module] || { label: module.module, icon: 'fa-solid fa-puzzle-piece' };
                  const moduleCodes = module.permissions.map(p => p.codename);
                  const checkedCount = moduleCodes.filter(c => checkedPerms.has(c)).length;
                  const allChecked = checkedCount === moduleCodes.length;
                  const someChecked = checkedCount > 0 && !allChecked;
                  const isExpanded = expandedModules.has(module.module);

                  return (
                    <Card key={module.module} padding="none" variant="panel">
                      {/* Module Header */}
                      <div
                        className="flex items-center gap-3 px-5 py-3.5 cursor-pointer hover:bg-[#f1f8f7] dark:hover:bg-slate-800/50 transition"
                        onClick={() => toggleExpanded(module.module)}
                      >
                        {/* Module Checkbox */}
                        <button
                          onClick={e => { e.stopPropagation(); toggleModule(module); }}
                          className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-all flex-shrink-0 ${
                            allChecked
                              ? 'bg-brand-600 border-brand-600 text-white'
                              : someChecked
                              ? 'bg-brand-100 border-brand-400 text-brand-600 dark:bg-brand-900/30 dark:border-brand-500'
                              : 'border-slate-300 dark:border-slate-600'
                          }`}
                        >
                          {allChecked && <i className="fa-solid fa-check text-[10px]"></i>}
                          {someChecked && <i className="fa-solid fa-minus text-[10px]"></i>}
                        </button>

                        <i className={`${meta.icon} text-brand-500 w-5 text-center`}></i>
                        <span className="font-semibold text-sm text-slate-900 dark:text-white flex-1">{meta.label}</span>
                        <span className="text-xs text-slate-400 mr-2">
                          {checkedCount}/{moduleCodes.length}
                        </span>
                        <i className={`fa-solid fa-chevron-${isExpanded ? 'up' : 'down'} text-xs text-slate-400 transition-transform`}></i>
                      </div>

                      {/* Permissions Grid */}
                      {isExpanded && (
                        <div className="px-5 pb-4 pt-1 border-t border-[#bec9c5]/60 dark:border-slate-700">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
                            {module.permissions.map(perm => {
                              const isChecked = checkedPerms.has(perm.codename);
                              const isFromRole = roles.find(r => r.name === selectedRole)?.permissions.includes(perm.codename);
                              const isOverride = userPerms?.userOverrides.includes(perm.codename);
                              const isDenied = userPerms?.deniedPermissions?.includes(perm.codename);
                              const isEnforced = ENFORCED_PERMISSIONS.has(perm.codename);

                              return (
                                <label
                                  key={perm.codename}
                                  title={isFromRole && !isChecked ? 'Denied for this user despite the base role grant' : undefined}
                                  className={`flex items-center gap-3 p-2.5 rounded-lg transition-all cursor-pointer hover:bg-[#f1f8f7] dark:hover:bg-slate-800/50 ${isChecked ? 'bg-brand-50/50 dark:bg-brand-900/10' : ''}`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => togglePermission(perm.codename)}
                                    className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 dark:border-slate-600 dark:bg-slate-700"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm text-slate-800 dark:text-slate-200 leading-tight">{perm.name}</p>
                                    <p className="text-[11px] text-slate-400 font-mono">{perm.codename}</p>
                                  </div>
                                  <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                    isEnforced
                                      ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400'
                                      : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                  }`}>
                                    {isEnforced ? 'Enforced' : 'Not yet enforced'}
                                  </span>
                                  {isOverride && (
                                    <span className="text-[10px] bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 px-1.5 py-0.5 rounded font-medium">
                                      override
                                    </span>
                                  )}
                                  {isDenied && !isChecked && (
                                    <span className="text-[10px] bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-400 px-1.5 py-0.5 rounded font-medium">
                                      denied
                                    </span>
                                  )}
                                  {isFromRole && !isOverride && !isDenied && (
                                    <span className="text-[10px] bg-slate-100 dark:bg-slate-700 text-slate-500 px-1.5 py-0.5 rounded flex items-center gap-1">
                                      role
                                    </span>
                                  )}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default AdminPrivileges;
