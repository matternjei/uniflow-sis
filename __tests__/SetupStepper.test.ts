/**
 * P1: SetupStepper primitive — verifies the canonical step list plus the
 * pure helpers (deriveCurrentStep / deriveCompletedSteps) that downstream
 * phases will use to drive the visual pipeline.
 */
import { describe, it, expect } from 'vitest';

import {
  ACADEMIC_SETUP_STEPS,
  deriveCompletedSteps,
  deriveCurrentStep,
  type SetupStepperState,
} from '../components/admin/SetupStepper';

const empty: SetupStepperState = {
  hasActiveConfig: false,
  gatesConfigured: false,
  hasMountedCourses: false,
  allTutorsAssigned: false,
  registrationFullyOpen: false,
};

describe('ACADEMIC_SETUP_STEPS', () => {
  it('has the five workflow steps in canonical order', () => {
    expect(ACADEMIC_SETUP_STEPS.map(s => s.key)).toEqual([
      'semester', 'gates', 'mount', 'assign', 'open',
    ]);
  });

  it('every step has a non-empty label, a route, and a FontAwesome icon', () => {
    for (const step of ACADEMIC_SETUP_STEPS) {
      expect(step.label.length).toBeGreaterThan(0);
      expect(step.route).toMatch(/^\//);
      expect(step.icon).toMatch(/^fa-/);
    }
  });

  it('routes point at the existing setup pages with workflow hashes', () => {
    const routes = ACADEMIC_SETUP_STEPS.map(s => s.route);
    expect(routes).toEqual([
      '/academic-setup#semesters',
      '/academic-setup#semesters',
      '/course-manager#mount',
      '/course-manager#assign',
      '/academic-setup#semesters',
    ]);
  });
});

describe('deriveCurrentStep', () => {
  it('returns "semester" when no active config exists yet', () => {
    expect(deriveCurrentStep(empty)).toBe('semester');
  });

  it('returns "gates" once a semester is active but schedule is not set', () => {
    expect(deriveCurrentStep({ ...empty, hasActiveConfig: true })).toBe('gates');
  });

  it('returns "mount" once gates are configured but no courses are mounted', () => {
    expect(deriveCurrentStep({
      ...empty,
      hasActiveConfig: true,
      gatesConfigured: true,
    })).toBe('mount');
  });

  it('returns "assign" once courses are mounted but some lack tutors', () => {
    expect(deriveCurrentStep({
      ...empty,
      hasActiveConfig: true,
      gatesConfigured: true,
      hasMountedCourses: true,
    })).toBe('assign');
  });

  it('returns "open" once every prior step is complete', () => {
    expect(deriveCurrentStep({
      ...empty,
      hasActiveConfig: true,
      gatesConfigured: true,
      hasMountedCourses: true,
      allTutorsAssigned: true,
    })).toBe('open');
  });

  it('still returns "open" when registration is already fully open', () => {
    expect(deriveCurrentStep({
      hasActiveConfig: true,
      gatesConfigured: true,
      hasMountedCourses: true,
      allTutorsAssigned: true,
      registrationFullyOpen: true,
    })).toBe('open');
  });
});

describe('deriveCompletedSteps', () => {
  it('reports nothing complete on an empty state', () => {
    expect(deriveCompletedSteps(empty)).toEqual([]);
  });

  it('reports only "semester" once an active config exists', () => {
    expect(deriveCompletedSteps({ ...empty, hasActiveConfig: true })).toEqual(['semester']);
  });

  it('reports all five complete when registration is fully open', () => {
    expect(deriveCompletedSteps({
      hasActiveConfig: true,
      gatesConfigured: true,
      hasMountedCourses: true,
      allTutorsAssigned: true,
      registrationFullyOpen: true,
    })).toEqual(['semester', 'gates', 'mount', 'assign', 'open']);
  });

  it('preserves canonical order regardless of which flags are set', () => {
    const completed = deriveCompletedSteps({
      ...empty,
      hasActiveConfig: true,
      hasMountedCourses: true,
      registrationFullyOpen: true,
    });
    expect(completed).toEqual(['semester', 'mount', 'open']);
  });
});
