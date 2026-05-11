/**
 * P3 — pure formatter for the active AcademicConfig display.
 *
 * Lives in its own file (rather than inline in dataService.ts) so it can be
 * unit-tested without dragging in the Django/Firebase service plumbing that
 * dataService transitively loads. `services/dataService.ts` re-exports this
 * helper so callers in the wider app keep their existing import path.
 */
import type { AcademicConfig } from '../types';

export function formatActiveSession(cfg: AcademicConfig | null | undefined): {
  year: string;
  semester: string;
  isOpen: boolean;
} {
  if (!cfg || !cfg.academicYear) {
    return { year: '—', semester: '—', isOpen: false };
  }
  return {
    year: cfg.academicYear,
    semester: cfg.semester ? `Semester ${cfg.semester}` : '—',
    isOpen: !!cfg.isOpen,
  };
}
