import React from 'react';
import { usePrivileges } from '../hooks/usePrivileges';

interface GuardedUIProps {
  /** Single permission code required (e.g. 'results.approve_dept') */
  requiredPrivilege?: string;
  /** Multiple permissions — user needs at least ONE to pass */
  anyOf?: string[];
  /** Multiple permissions — user needs ALL to pass */
  allOf?: string[];
  /** What to render when the user lacks permission. Defaults to null (hidden). */
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * GuardedUI — conditionally renders children based on the user's permissions.
 *
 * Usage:
 *   <GuardedUI requiredPrivilege="results.approve_dept">
 *     <ApproveButton />
 *   </GuardedUI>
 *
 *   <GuardedUI anyOf={['users.edit', 'users.delete']} fallback={<Forbidden />}>
 *     <UserActions />
 *   </GuardedUI>
 */
const GuardedUI: React.FC<GuardedUIProps> = ({
  requiredPrivilege,
  anyOf,
  allOf,
  fallback = null,
  children,
}) => {
  const { hasPrivilege, hasAnyPrivilege, hasAllPrivileges } = usePrivileges();

  let allowed = false;

  if (requiredPrivilege) {
    allowed = hasPrivilege(requiredPrivilege);
  } else if (anyOf && anyOf.length > 0) {
    allowed = hasAnyPrivilege(...anyOf);
  } else if (allOf && allOf.length > 0) {
    allowed = hasAllPrivileges(...allOf);
  } else {
    // No permission specified — allow by default
    allowed = true;
  }

  return <>{allowed ? children : fallback}</>;
};

export default GuardedUI;
