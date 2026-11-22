import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import {
  generateTemporaryPassword as apiGenerator,
  type BulkCreateUsersResult as ApiResult,
  type CreatedUserCredential as ApiCredential,
} from '../services/api/systemService';
import {
  generateTemporaryPassword as firebaseGenerator,
  type BulkCreateUsersResult as FirebaseResult,
  type CreatedUserCredential as FirebaseCredential,
} from '../services/firebaseService';
import {
  generateTemporaryPassword as barrelGenerator,
  type BulkCreateUsersResult as BarrelResult,
  type CreatedUserCredential as BarrelCredential,
} from '../services/api';

describe('temporary password exports', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shares one generator and preserves credential types through every existing entry point', () => {
    expect(firebaseGenerator).toBe(apiGenerator);
    expect(barrelGenerator).toBe(apiGenerator);
    expectTypeOf<FirebaseCredential>().toEqualTypeOf<ApiCredential>();
    expectTypeOf<BarrelCredential>().toEqualTypeOf<ApiCredential>();
    expectTypeOf<FirebaseResult>().toEqualTypeOf<ApiResult>();
    expectTypeOf<BarrelResult>().toEqualTypeOf<ApiResult>();
  });

  it('keeps the default length, allowed alphabet and character groups', () => {
    const password = apiGenerator();
    expect(password).toHaveLength(16);
    expect(password).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?]+$/);
    for (const group of [/[A-Z]/, /[a-z]/, /[2-9]/, /[!@#$%&*?]/]) {
      expect(password).toMatch(group);
    }
  });

  it('keeps custom lengths and the four-character minimum', () => {
    expect(apiGenerator(24)).toHaveLength(24);
    expect(apiGenerator(2)).toHaveLength(4);
  });

  it('matches the pre-move fixture for a deterministic random source', () => {
    vi.stubGlobal('crypto', { getRandomValues: (values: Uint32Array) => values.fill(0) });
    expect(apiGenerator()).toBe('a2!' + 'A'.repeat(13));
  });

  it('retains the error message when secure random generation is unavailable', () => {
    vi.stubGlobal('crypto', undefined);
    expect(() => apiGenerator()).toThrow('Secure random password generation is not available in this browser.');
  });
});
