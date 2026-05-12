import { describe, expect, it } from 'vitest';
import { DEFAULT_FEATURE_FLAGS, UserRole } from '../types';
import { canAccessClinicalSkills } from '../utils/clinicalFeatureGate';

describe('clinical skills feature gate', () => {
  it('defaults student clinical skills tracking off', () => {
    expect(DEFAULT_FEATURE_FLAGS.clinical_skills_logbook).toBe(false);
    expect(canAccessClinicalSkills(UserRole.STUDENT, DEFAULT_FEATURE_FLAGS)).toBe(false);
  });

  it('allows student clinical skills tracking only when enabled', () => {
    expect(canAccessClinicalSkills(UserRole.STUDENT, {
      clinical_skills_logbook: true,
    })).toBe(true);
  });

  it('does not change management staff access', () => {
    expect(canAccessClinicalSkills(UserRole.ADMIN, DEFAULT_FEATURE_FLAGS)).toBe(true);
    expect(canAccessClinicalSkills(UserRole.HOD, DEFAULT_FEATURE_FLAGS)).toBe(true);
    expect(canAccessClinicalSkills(UserRole.TUTOR, DEFAULT_FEATURE_FLAGS)).toBe(true);
  });
});
