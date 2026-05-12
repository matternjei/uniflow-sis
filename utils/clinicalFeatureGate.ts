import { SystemFeatureFlags, UserRole } from '../types';

export function canAccessClinicalSkills(
  role: UserRole | undefined,
  flags: Pick<SystemFeatureFlags, 'clinical_skills_logbook'>,
): boolean {
  if (!role) return false;
  return role !== UserRole.STUDENT || flags.clinical_skills_logbook;
}
