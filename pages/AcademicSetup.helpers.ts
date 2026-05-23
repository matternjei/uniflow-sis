/**
 * P2 — pure helpers for the simplified Create-Semester form in AcademicSetup.
 *
 * Extracted into a separate file so they can be unit-tested under the existing
 * node-env vitest setup without dragging in Firebase / router / auth context
 * that AcademicSetup.tsx transitively imports.
 *
 * The page passes the operator's session choice + tile choice into
 * `deriveSemesterDefaults`, which fills in the four fields a human used to
 * type by hand: `label`, `sequence`, `semesterNumber`, `parentSemester`.
 */
import type { AcademicSession, CreateSemesterPayload, Semester } from '../types';

export type TileKey = 'sem1-regular' | 'sem2-regular' | 'sem1-resit' | 'sem2-resit';

export interface TileDef {
  key: TileKey;
  semNum: 1 | 2;
  type: 'REGULAR' | 'RESIT';
  label: string;
  sub: string;
}

export const SEMESTER_TILES: ReadonlyArray<TileDef> = [
  { key: 'sem1-regular', semNum: 1, type: 'REGULAR', label: 'FIRST SEMESTER (REGULAR)',  sub: 'Regular' },
  { key: 'sem2-regular', semNum: 2, type: 'REGULAR', label: 'SECOND SEMESTER (REGULAR)', sub: 'Regular' },
  { key: 'sem1-resit',   semNum: 1, type: 'RESIT',   label: 'FIRST SEMESTER (RESIT)',    sub: 'Make-up' },
  { key: 'sem2-resit',   semNum: 2, type: 'RESIT',   label: 'SECOND SEMESTER (RESIT)',   sub: 'Make-up' },
] as const;

export type TileState =
  | { kind: 'available'; parent: Semester | null }
  | { kind: 'exists'; semester: Semester }
  | { kind: 'blocked'; reason: string };

/**
 * Determine whether a tile slot for the selected session is available to
 * create, already exists, or is blocked because its parent regular semester
 * has not been created yet.
 */
export function computeTileState(tile: TileDef, sessionSemesters: Semester[]): TileState {
  const existing = sessionSemesters.find(
    (s) => s.semesterNumber === tile.semNum && s.semesterType === tile.type,
  );
  if (existing) return { kind: 'exists', semester: existing };

  if (tile.type === 'RESIT') {
    const parent = sessionSemesters.find(
      (s) => s.semesterNumber === tile.semNum && s.semesterType === 'REGULAR',
    );
    if (!parent) {
      return { kind: 'blocked', reason: 'Create the matching Regular semester first.' };
    }
    return { kind: 'available', parent };
  }
  return { kind: 'available', parent: null };
}

function ordinalWord(n: number): string {
  if (n === 1) return 'FIRST';
  if (n === 2) return 'SECOND';
  if (n === 3) return 'THIRD';
  return String(n);
}

export function canonicalSemesterLabel(
  semesterNumber: number,
  semesterType: 'REGULAR' | 'RESIT' | 'NO RESIT',
): string {
  return `${ordinalWord(semesterNumber)} SEMESTER (${semesterType})`;
}

export function semesterSlotDisplayLabel(
  semesterNumber: number,
  semesterType: 'REGULAR' | 'RESIT',
  exists: boolean,
): string {
  if (!exists && semesterType === 'RESIT') {
    return canonicalSemesterLabel(semesterNumber, 'NO RESIT');
  }
  return canonicalSemesterLabel(semesterNumber, semesterType);
}

/**
 * Compute the canonical CreateSemesterPayload for a given session + tile +
 * existing semesters list. Returns `null` if the tile key is unknown.
 *
 * The "Advanced" disclosure in the page overrides individual fields of the
 * returned payload before posting — see the spread + override pattern in
 * `handleCreateSemester`.
 */
export function deriveSemesterDefaults(
  academicSession: string,
  tileKey: TileKey,
  sessionSemesters: Semester[],
): CreateSemesterPayload | null {
  const tile = SEMESTER_TILES.find((t) => t.key === tileKey);
  if (!tile) return null;

  const label = canonicalSemesterLabel(tile.semNum, tile.type);

  const maxSeq = sessionSemesters.reduce((m, s) => Math.max(m, s.sequence), 0);
  const sequence = maxSeq + 1;

  const parent =
    tile.type === 'RESIT'
      ? sessionSemesters.find(
          (s) => s.semesterNumber === tile.semNum && s.semesterType === 'REGULAR',
        )
      : null;

  return {
    academicSession,
    label,
    semesterType: tile.type,
    sequence,
    semesterNumber: tile.semNum,
    parentSemester: parent?.id ?? null,
  };
}

export type AvailableSession = AcademicSession;

/**
 * Derive the distinct list of `AcademicSession`s the operator can target,
 * sourced from the existing `Semester` rows so we do not depend on a session
 * list endpoint. P4 will swap this out for the real `useActiveSession` hook.
 */
export function deriveSessions(semesters: Semester[]): AvailableSession[] {
  const map = new Map<string, string>();
  for (const s of semesters) {
    if (!map.has(s.academicSession)) {
      map.set(s.academicSession, s.academicSessionLabel);
    }
  }
  return [...map.entries()]
    .map(([id, label]) => ({
      id,
      label,
      startYear: Number(label.match(/\d{4}/)?.[0] ?? 0),
    }))
    .sort((a, b) => b.label.localeCompare(a.label));
}
