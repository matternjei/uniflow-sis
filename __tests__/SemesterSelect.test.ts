/**
 * P4 — SemesterSelect static SSR shape + filter logic.
 *
 * The component is built ahead of the P5 consumers (BulkMountPanel +
 * AdminCourseMounting), so the import path is already stable when those
 * call-sites swap. These tests pin the filter behaviour + the allowNone
 * affordance + the standard label/HelpHint wiring.
 */
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { Semester } from '../types';
import SemesterSelect from '../components/admin/SemesterSelect';

const noop = () => {};

function sem(overrides: Partial<Semester>): Semester {
  return {
    id: overrides.id ?? 'sem-x',
    academicSession: overrides.academicSession ?? 's2',
    academicSessionLabel: overrides.academicSessionLabel ?? '2025/2026',
    label: overrides.label ?? 'FIRST SEMESTER',
    semesterType: overrides.semesterType ?? 'REGULAR',
    sequence: overrides.sequence ?? 1,
    semesterNumber: overrides.semesterNumber ?? 1,
    parentSemester: overrides.parentSemester ?? null,
  };
}

const fixtures: Semester[] = [
  sem({ id: 'a', academicSession: 's2', semesterNumber: 1, semesterType: 'REGULAR', label: 'FIRST SEMESTER' }),
  sem({ id: 'b', academicSession: 's2', semesterNumber: 2, semesterType: 'REGULAR', label: 'SECOND SEMESTER' }),
  sem({ id: 'c', academicSession: 's1', academicSessionLabel: '2024/2025', semesterNumber: 1, semesterType: 'REGULAR', label: 'FIRST SEMESTER' }),
  sem({ id: 'd', academicSession: 's2', semesterNumber: 1, semesterType: 'RESIT', label: 'FIRST SEMESTER RESIT' }),
];

function render(props: React.ComponentProps<typeof SemesterSelect>) {
  return renderToString(React.createElement(SemesterSelect, props));
}

describe('SemesterSelect (SSR shape)', () => {
  it('renders a labelled select with a HelpHint trigger', () => {
    const html = render({ value: 'a', onChange: noop, semesters: fixtures });
    expect(html).toContain('Semester');
    expect(html).toMatch(/aria-describedby="helphint-/);
    expect(html).toContain('fa-circle-question');
  });

  it('renders every semester when no filter is set', () => {
    const html = render({ value: 'a', onChange: noop, semesters: fixtures });
    expect(html).toContain('value="a"');
    expect(html).toContain('value="b"');
    expect(html).toContain('value="c"');
    expect(html).toContain('value="d"');
  });

  it('filters by academicSession', () => {
    const html = render({
      value: 'a',
      onChange: noop,
      semesters: fixtures,
      filter: { academicSession: 's2' },
    });
    expect(html).toContain('value="a"');
    expect(html).toContain('value="b"');
    expect(html).toContain('value="d"');
    expect(html).not.toContain('value="c"');
  });

  it('filters by semesterType', () => {
    const html = render({
      value: 'd',
      onChange: noop,
      semesters: fixtures,
      filter: { semesterType: 'RESIT' },
    });
    expect(html).toContain('value="d"');
    expect(html).not.toContain('value="a"');
    expect(html).not.toContain('value="b"');
    expect(html).not.toContain('value="c"');
  });

  it('combines both filters', () => {
    const html = render({
      value: 'd',
      onChange: noop,
      semesters: fixtures,
      filter: { academicSession: 's2', semesterType: 'RESIT' },
    });
    expect(html).toContain('value="d"');
    expect(html).not.toContain('value="a"');
    expect(html).not.toContain('value="b"');
    expect(html).not.toContain('value="c"');
  });

  it('renders the "— None —" option when allowNone is true', () => {
    const html = render({
      value: '',
      onChange: noop,
      semesters: fixtures,
      allowNone: true,
    });
    expect(html).toContain('— None —');
  });

  it('uses a custom noneLabel when allowNone is true', () => {
    const html = render({
      value: '',
      onChange: noop,
      semesters: [],
      allowNone: true,
      noneLabel: 'Skip parent',
    });
    expect(html).toContain('Skip parent');
  });

  it('renders the loading placeholder when loading', () => {
    const html = render({ value: '', onChange: noop, semesters: [], loading: true });
    expect(html).toContain('Loading semesters…');
  });

  it('disables the select when the filtered list is empty and allowNone is false', () => {
    const html = render({
      value: '',
      onChange: noop,
      semesters: fixtures,
      filter: { semesterType: 'RESIT', academicSession: 's1' },
    });
    expect(html).toContain('No semesters available');
    expect(html).toMatch(/<select[^>]*disabled/);
  });

  it('shows the parent session label inside each option', () => {
    const html = render({ value: 'a', onChange: noop, semesters: fixtures });
    // React 19 inserts <!-- --> boundary markers between adjacent text/JSX
    // children, so check the two fragments separately within each option tag.
    expect(html).toMatch(/<option value="a"[^>]*>[\s\S]*?FIRST SEMESTER[\s\S]*?2025\/2026[\s\S]*?<\/option>/);
    expect(html).toMatch(/<option value="c"[^>]*>[\s\S]*?FIRST SEMESTER[\s\S]*?2024\/2025[\s\S]*?<\/option>/);
  });
});
