/**
 * P2: pure helpers that power the simplified Create-Semester tile form.
 *
 * Covers the four invariants called out in the P2 checkpoint:
 *   - auto-derived label matches the existing FIRST/SECOND SEMESTER convention
 *   - sequence is max(existing.sequence) + 1
 *   - parent_semester is auto-resolved for RESIT tiles
 *   - RESIT tile is blocked when its matching REGULAR does not exist
 */
import { describe, it, expect } from 'vitest';
import type { Semester } from '../types';
import {
  SEMESTER_TILES,
  computeTileState,
  canonicalSemesterLabel,
  deriveSemesterDefaults,
  deriveSessions,
  semesterSlotDisplayLabel,
  type TileDef,
} from '../pages/AcademicSetup.helpers';

function semester(overrides: Partial<Semester>): Semester {
  return {
    id: overrides.id ?? 'sem-x',
    academicSession: overrides.academicSession ?? 'sess-1',
    academicSessionLabel: overrides.academicSessionLabel ?? '2025/2026',
    label: overrides.label ?? 'FIRST SEMESTER',
    semesterType: overrides.semesterType ?? 'REGULAR',
    sequence: overrides.sequence ?? 1,
    semesterNumber: overrides.semesterNumber ?? 1,
    parentSemester: overrides.parentSemester ?? null,
  };
}

function tile(key: TileDef['key']): TileDef {
  const found = SEMESTER_TILES.find((t) => t.key === key);
  if (!found) throw new Error(`Unknown tile: ${key}`);
  return found;
}

describe('SEMESTER_TILES', () => {
  it('exposes the four canonical slots in the documented order', () => {
    expect(SEMESTER_TILES.map((t) => t.key)).toEqual([
      'sem1-regular', 'sem2-regular', 'sem1-resit', 'sem2-resit',
    ]);
  });

  it('regular tiles come first so the first-available pre-selection picks them', () => {
    const types = SEMESTER_TILES.map((t) => t.type);
    expect(types.slice(0, 2)).toEqual(['REGULAR', 'REGULAR']);
    expect(types.slice(2)).toEqual(['RESIT', 'RESIT']);
  });

  it('uses canonical uppercase labels for every tile', () => {
    expect(SEMESTER_TILES.map((t) => t.label)).toEqual([
      'FIRST SEMESTER (REGULAR)',
      'SECOND SEMESTER (REGULAR)',
      'FIRST SEMESTER (RESIT)',
      'SECOND SEMESTER (RESIT)',
    ]);
  });
});

describe('semester display labels', () => {
  it('formats persisted regular and resit labels with the parenthesized type', () => {
    expect(canonicalSemesterLabel(1, 'REGULAR')).toBe('FIRST SEMESTER (REGULAR)');
    expect(canonicalSemesterLabel(2, 'RESIT')).toBe('SECOND SEMESTER (RESIT)');
    expect(canonicalSemesterLabel(3, 'REGULAR')).toBe('THIRD SEMESTER (REGULAR)');
  });

  it('uses NO RESIT only for missing resit slots', () => {
    expect(semesterSlotDisplayLabel(1, 'RESIT', false)).toBe('FIRST SEMESTER (NO RESIT)');
    expect(semesterSlotDisplayLabel(1, 'RESIT', true)).toBe('FIRST SEMESTER (RESIT)');
    expect(semesterSlotDisplayLabel(1, 'REGULAR', false)).toBe('FIRST SEMESTER (REGULAR)');
  });
});

describe('computeTileState', () => {
  it('marks a Regular tile as available when nothing exists yet for the session', () => {
    expect(computeTileState(tile('sem1-regular'), [])).toEqual({
      kind: 'available',
      parent: null,
    });
  });

  it('marks a Regular tile as "exists" when the matching semester is already present', () => {
    const sem = semester({ id: 'sem-1', semesterNumber: 1, semesterType: 'REGULAR' });
    const state = computeTileState(tile('sem1-regular'), [sem]);
    expect(state.kind).toBe('exists');
    if (state.kind === 'exists') expect(state.semester.id).toBe('sem-1');
  });

  it('marks a Resit tile as blocked when its matching Regular does not yet exist', () => {
    const state = computeTileState(tile('sem1-resit'), []);
    expect(state).toEqual({
      kind: 'blocked',
      reason: 'Create the matching Regular semester first.',
    });
  });

  it('marks a Resit tile as available (with parent) once its Regular sibling exists', () => {
    const reg = semester({ id: 'sem-r1', semesterNumber: 1, semesterType: 'REGULAR' });
    const state = computeTileState(tile('sem1-resit'), [reg]);
    expect(state.kind).toBe('available');
    if (state.kind === 'available') {
      expect(state.parent?.id).toBe('sem-r1');
    }
  });

  it('treats REGULAR and RESIT slots with the same semesterNumber as independent', () => {
    const reg = semester({ id: 'reg-1', semesterNumber: 1, semesterType: 'REGULAR' });
    const res = semester({ id: 'res-1', semesterNumber: 1, semesterType: 'RESIT' });
    expect(computeTileState(tile('sem1-regular'), [reg, res]).kind).toBe('exists');
    expect(computeTileState(tile('sem1-resit'),   [reg, res]).kind).toBe('exists');
  });
});

describe('deriveSemesterDefaults', () => {
  it('returns null for an unknown tile key', () => {
    expect(deriveSemesterDefaults('sess-1', 'bogus' as any, [])).toBeNull();
  });

  it('auto-derives FIRST SEMESTER (REGULAR) / sequence 1 / no parent for the empty Sem 1 Regular slot', () => {
    const payload = deriveSemesterDefaults('sess-1', 'sem1-regular', []);
    expect(payload).toEqual({
      academicSession: 'sess-1',
      label: 'FIRST SEMESTER (REGULAR)',
      semesterType: 'REGULAR',
      sequence: 1,
      semesterNumber: 1,
      parentSemester: null,
    });
  });

  it('auto-derives SECOND SEMESTER and sequence = max + 1 when Sem 1 already exists', () => {
    const reg1 = semester({ id: 'sem-r1', semesterNumber: 1, semesterType: 'REGULAR', sequence: 1 });
    const payload = deriveSemesterDefaults('sess-1', 'sem2-regular', [reg1]);
    expect(payload?.label).toBe('SECOND SEMESTER (REGULAR)');
    expect(payload?.sequence).toBe(2);
    expect(payload?.semesterNumber).toBe(2);
    expect(payload?.parentSemester).toBeNull();
  });

  it('auto-resolves the parent semester for a Resit tile', () => {
    const reg1 = semester({ id: 'sem-r1', semesterNumber: 1, semesterType: 'REGULAR', sequence: 1 });
    const payload = deriveSemesterDefaults('sess-1', 'sem1-resit', [reg1]);
    expect(payload?.label).toBe('FIRST SEMESTER (RESIT)');
    expect(payload?.semesterType).toBe('RESIT');
    expect(payload?.parentSemester).toBe('sem-r1');
    expect(payload?.sequence).toBe(2);
  });

  it('leaves parent null on a Resit when no matching Regular is present (caller is expected to block this case)', () => {
    const payload = deriveSemesterDefaults('sess-1', 'sem2-resit', []);
    expect(payload?.parentSemester).toBeNull();
    expect(payload?.label).toBe('SECOND SEMESTER (RESIT)');
  });

  it('keeps sequence monotonic across both REGULAR and RESIT siblings in the same session', () => {
    const sems = [
      semester({ id: 'a', semesterNumber: 1, semesterType: 'REGULAR', sequence: 1 }),
      semester({ id: 'b', semesterNumber: 2, semesterType: 'REGULAR', sequence: 2 }),
      semester({ id: 'c', semesterNumber: 1, semesterType: 'RESIT',   sequence: 3 }),
    ];
    const payload = deriveSemesterDefaults('sess-1', 'sem2-resit', sems);
    expect(payload?.sequence).toBe(4);
  });
});

describe('deriveSessions', () => {
  it('returns an empty list when there are no semesters', () => {
    expect(deriveSessions([])).toEqual([]);
  });

  it('deduplicates sessions across semesters', () => {
    const sems = [
      semester({ academicSession: 's1', academicSessionLabel: '2025/2026', id: 'a' }),
      semester({ academicSession: 's1', academicSessionLabel: '2025/2026', id: 'b' }),
      semester({ academicSession: 's2', academicSessionLabel: '2024/2025', id: 'c' }),
    ];
    expect(deriveSessions(sems)).toEqual([
      { id: 's1', label: '2025/2026', startYear: 2025 },
      { id: 's2', label: '2024/2025', startYear: 2024 },
    ]);
  });

  it('sorts sessions descending by label so the newest year appears first', () => {
    const sems = [
      semester({ academicSession: 'a', academicSessionLabel: '2023/2024', id: '1' }),
      semester({ academicSession: 'b', academicSessionLabel: '2026/2027', id: '2' }),
      semester({ academicSession: 'c', academicSessionLabel: '2025/2026', id: '3' }),
    ];
    expect(deriveSessions(sems).map((s) => s.label)).toEqual([
      '2026/2027', '2025/2026', '2023/2024',
    ]);
  });
});
