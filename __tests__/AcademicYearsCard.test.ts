/**
 * Academic year setup surface.
 *
 * Academic Setup is the one place admins create academic years. Course Manager
 * consumes those years for semester and registration operations.
 */
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import AcademicYearsCard from '../components/admin/AcademicYearsCard';
import type { AcademicSession } from '../types';

const sessions: AcademicSession[] = [
  { id: 's-2026', startYear: 2026, label: '2026/2027' },
  { id: 's-2025', startYear: 2025, label: '2025/2026' },
];

function render(props: Partial<React.ComponentProps<typeof AcademicYearsCard>> = {}) {
  return renderToString(
    React.createElement(AcademicYearsCard, {
      sessions,
      loading: false,
      isAdmin: true,
      ...props,
    }),
  );
}

describe('AcademicYearsCard', () => {
  it('renders the admin academic-year creation controls', () => {
    const html = render();

    expect(html).toContain('Academic Years');
    expect(html).toContain('New Academic Year');
    expect(html).toContain('Start Year');
    expect(html).toContain('Advanced (label override)');
    expect(html).toContain('Create Academic Year');
    expect(html).toContain('Existing Academic Years');
  });

  it('points admins to Course Manager for semester setup after creating a year', () => {
    const html = render();

    expect(html).toContain('then add Sem 1 / Sem 2 (plus their resits) in Course Manager');
    expect(html).toContain('After creation, continue semester setup in Course Manager');
  });

  it('keeps the creation form admin-only while preserving the existing-year list', () => {
    const html = render({ isAdmin: false });

    expect(html).not.toContain('New Academic Year');
    expect(html).not.toContain('Create Academic Year');
    expect(html).toContain('Only admins can create academic years');
    expect(html).toContain('2026/2027');
    expect(html).toContain('2025/2026');
  });

  it('renders an empty state when no academic years exist', () => {
    const html = render({ sessions: [] });

    expect(html).toContain('No academic years yet');
    expect(html).toContain('Semesters cannot be added until at least one year exists');
  });
});
