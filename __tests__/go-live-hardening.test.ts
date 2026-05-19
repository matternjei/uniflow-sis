import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(path), 'utf8');

describe('go-live hardening static guards', () => {
  it('does not bootstrap admin from a hard-coded client email', () => {
    const bootstrap = read('functions/src/bootstrapAuthMap.ts');
    expect(bootstrap).not.toContain('admin@ntcbolga.edu');
    expect(bootstrap).not.toContain('status: "bootstrapped"');
  });

  it('defaults production frontend data access to Django', () => {
    const shared = read('services/api/_shared.ts');
    expect(shared).toContain("import.meta.env.PROD");
    expect(shared).toContain("!== 'false'");
  });

  it('does not runtime-cache authenticated API responses in the service worker', () => {
    const vite = read('vite.config.ts');
    expect(vite).not.toContain('api-cache');
    expect(vite).not.toContain('NetworkFirst');
    expect(vite).toContain('navigateFallbackDenylist');
  });

  it('keeps tutor result entry on the Django data-service path', () => {
    const resultsEntry = read('pages/ResultsEntry.tsx');
    const dataService = read('services/dataService.ts');
    expect(resultsEntry).toContain("from '../services/dataService'");
    expect(resultsEntry).not.toContain('firebaseService');
    expect(dataService).toContain('export const fetchCourseResults = async');
    expect(dataService).toContain('django.getAllResults');
    expect(dataService).toContain('export const bulkUploadResults = django.bulkUploadResults');
  });

  it('keeps production error details development-only', () => {
    const boundary = read('components/ErrorBoundary.tsx');
    expect(boundary).toContain('import.meta.env.DEV && error');
  });
});
