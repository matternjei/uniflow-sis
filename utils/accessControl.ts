import { User, UserRole } from '../types';

export type PermissionCode = string;

export const isAdminUser = (user: User | null | undefined) => user?.role === UserRole.ADMIN;

export const hasUniFlowPermission = (
  user: User | null | undefined,
  permission: PermissionCode,
) => {
  if (!user) return false;
  if (isAdminUser(user)) return true;
  return (user.permissions ?? []).includes(permission);
};

export const hasAnyUniFlowPermission = (
  user: User | null | undefined,
  permissions: PermissionCode[],
) => permissions.some((permission) => hasUniFlowPermission(user, permission));

export const canAccessRoleOrPermission = (
  user: User | null | undefined,
  allowedRoles: UserRole[],
  permissions: PermissionCode[] = [],
) => {
  if (!user) return false;
  if (!allowedRoles.includes(user.role as UserRole)) return false;
  if (permissions.length === 0) return true;
  return hasAnyUniFlowPermission(user, permissions);
};
