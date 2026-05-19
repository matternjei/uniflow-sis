/**
 * P3 — formatActiveSession (pure formatter) + ActiveSessionBanner static
 * SSR shape. Dynamic fetch behaviour is exercised by the manual
 * cross-role walk-through called out in the plan's P3 checkpoint.
 */
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { AcademicConfig } from '../types';
import { formatActiveSession } from '../services/activeSession';

// fetchLatestAcademicConfig is called from a useEffect inside the banner,
// which does not run during renderToString. We still stub it so the import
// graph stays pure even if vitest decides to evaluate the module body.
vi.mock('../services/dataService', async () => {
  const real = await vi.importActual<typeof import('../services/activeSession')>('../services/activeSession');
  return {
    ...real,
    fetchLatestAcademicConfig: async () => null,
  };
});

vi.mock('../hooks/useActiveSession', () => ({
  useActiveSession: () => ({
    activeConfig: null,
    activeSession: null,
    activeSemester: null,
    sessions: [],
    semesters: [],
    loading: false,
    refetch: async () => {},
  }),
}));

// Import after the mock is in place.
import ActiveSessionBanner from '../components/ActiveSessionBanner';

function cfg(overrides: Partial<AcademicConfig> = {}): AcademicConfig {
  return {
    academicYear: '2025/2026',
    semester: '1',
    isOpen: true,
    ...overrides,
  };
}

describe('formatActiveSession', () => {
  it('returns em-dashes when there is no config', () => {
    expect(formatActiveSession(null)).toEqual({
      year: '—',
      semester: '—',
      isOpen: false,
    });
  });

  it('returns em-dashes when the config is undefined', () => {
    expect(formatActiveSession(undefined)).toEqual({
      year: '—',
      semester: '—',
      isOpen: false,
    });
  });

  it('treats a config with no academicYear as "no active session"', () => {
    expect(formatActiveSession({ academicYear: '', semester: '1' } as AcademicConfig)).toEqual({
      year: '—',
      semester: '—',
      isOpen: false,
    });
  });

  it('formats an open semester', () => {
    expect(formatActiveSession(cfg())).toEqual({
      year: '2025/2026',
      semester: 'Semester 1',
      isOpen: true,
    });
  });

  it('reports isOpen=false when the config exists but the semester is closed', () => {
    expect(formatActiveSession(cfg({ isOpen: false }))).toEqual({
      year: '2025/2026',
      semester: 'Semester 1',
      isOpen: false,
    });
  });

  it('uses an em-dash for the semester field when only the year is set', () => {
    expect(formatActiveSession(cfg({ semester: '' }))).toEqual({
      year: '2025/2026',
      semester: '—',
      isOpen: true,
    });
  });

  it('coerces a missing isOpen to false', () => {
    const partial: AcademicConfig = { academicYear: '2025/2026', semester: '2' };
    expect(formatActiveSession(partial)).toEqual({
      year: '2025/2026',
      semester: 'Semester 2',
      isOpen: false,
    });
  });
});

describe('ActiveSessionBanner (static SSR shape)', () => {
  it('renders an aria-live status region', () => {
    const html = renderToString(React.createElement(ActiveSessionBanner));
    expect(html).toMatch(/role="status"/);
    expect(html).toMatch(/aria-live="polite"/);
  });

  it('shows the no-active-session amber state on initial render (before fetch resolves)', () => {
    const html = renderToString(React.createElement(ActiveSessionBanner));
    expect(html).toContain('No active session');
    expect(html).toMatch(/bg-amber-500/);
    // The default em-dash placeholders should be present
    expect(html).toContain('—');
  });

  it('always carries the "Active Session:" label', () => {
    const html = renderToString(React.createElement(ActiveSessionBanner));
    expect(html).toContain('Active Session:');
  });

  it('honours a custom className', () => {
    const html = renderToString(
      React.createElement(ActiveSessionBanner, { className: 'mb-4' }),
    );
    expect(html).toMatch(/class="[^"]*\bmb-4\b/);
  });
});
