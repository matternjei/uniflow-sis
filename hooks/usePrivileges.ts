import { useCallback, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';

/**
 * usePrivileges — fine-grained RBAC hook.
 *
 * Checks the current user's effective permissions array (populated from
 * Django's /me/ endpoint). Falls back to role-based checks for backwards
 * compatibility when permissions haven't loaded yet.
 *
 * Usage:
 *   const { hasPrivilege, hasAnyPrivilege, hasAllPrivileges } = usePrivileges();
 *   if (hasPrivilege('results.approve_dept')) { ... }
 */
export function usePrivileges() {
  const { user } = useAuth();

  const permissionSet = useMemo(
    () => new Set(user?.permissions ?? []),
    [user?.permissions]
  );

  const isAdmin = user?.role === UserRole.ADMIN;

  // RBAC is active once /me/ has populated the permissions array on the user object.
  // undefined → permissions not yet fetched (or Firestore-only fallback): fail closed.
  // [] or ['some.perm'] → fetched: enforce strictly.
  const rbacActive = user?.permissions !== undefined;

  /**
   * Check if the user has a specific permission.
   * Admins always return true (superuser bypass).
   * Returns false while permissions are still loading (fail closed).
   */
  const hasPrivilege = useCallback(
    (privilege: string): boolean => {
      if (!user) return false;
      if (isAdmin) return true;
      if (!rbacActive) return false;
      return permissionSet.has(privilege);
    },
    [user, isAdmin, rbacActive, permissionSet]
  );

  /**
   * Check if the user has at least one of the given permissions.
   */
  const hasAnyPrivilege = useCallback(
    (...privileges: string[]): boolean => {
      if (!user) return false;
      if (isAdmin) return true;
      if (!rbacActive) return false;
      return privileges.some((p) => permissionSet.has(p));
    },
    [user, isAdmin, rbacActive, permissionSet]
  );

  /**
   * Check if the user has ALL of the given permissions.
   */
  const hasAllPrivileges = useCallback(
    (...privileges: string[]): boolean => {
      if (!user) return false;
      if (isAdmin) return true;
      if (!rbacActive) return false;
      return privileges.every((p) => permissionSet.has(p));
    },
    [user, isAdmin, rbacActive, permissionSet]
  );

  return { hasPrivilege, hasAnyPrivilege, hasAllPrivileges, permissions: permissionSet };
}
