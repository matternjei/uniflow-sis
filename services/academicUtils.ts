/**
 * UniFlow SIS — Pure Academic Utility Functions
 *
 * These functions are stateless computations with no backend dependency.
 * Extracted from firebaseService.ts as part of the Firebase→Django migration.
 */

import type { AssessmentComponent, ExamSlot } from '../types';

// ─── Assessment Component Defaults ───────────────────────────────────────────

/** The canonical default when a course has no custom component configuration. */
export const DEFAULT_ASSESSMENT_COMPONENTS: AssessmentComponent[] = [
    { id: 'quiz',   label: 'Quiz',          weight: 15, maxScore: 100, isExamOnly: false, order: 0 },
    { id: 'midsem', label: 'Mid-Semester',  weight: 25, maxScore: 100, isExamOnly: false, order: 1 },
    { id: 'exam',   label: 'Final Exam',    weight: 60, maxScore: 100, isExamOnly: true,  order: 2 },
];

// ─── Component Weight Validation ─────────────────────────────────────────────

/**
 * Validates that component weights are all positive and sum to exactly 100.
 */
export const validateComponentWeights = (
    components: AssessmentComponent[]
): { valid: boolean; sum: number; error?: string } => {
    if (components.length === 0) return { valid: false, sum: 0, error: 'At least one component is required.' };
    const sum = components.reduce((acc, c) => acc + c.weight, 0);
    if (Math.round(sum) !== 100) return { valid: false, sum, error: `Weights sum to ${sum}%, must equal 100%.` };
    if (components.some(c => c.weight <= 0)) return { valid: false, sum, error: 'All component weights must be positive.' };
    if (components.some(c => c.maxScore <= 0)) return { valid: false, sum, error: 'All component max scores must be positive.' };
    return { valid: true, sum };
};

// ─── Weighted Total Calculation ──────────────────────────────────────────────

/**
 * Calculates the weighted total (0–100) from component definitions and raw scores.
 * scores: { componentId -> rawScore }
 */
export const calculateWeightedTotal = (
    components: AssessmentComponent[],
    scores: Record<string, number>
): number => {
    return Math.round(
        components.reduce((sum, comp) => {
            const raw = scores[comp.id] ?? 0;
            return sum + (raw / comp.maxScore) * comp.weight;
        }, 0)
    );
};

// ─── Exam Clash Detection ────────────────────────────────────────────────────

/**
 * Detects venue clashes and level clashes in an exam timetable.
 * Returns pairs of slot IDs that conflict.
 */
export const detectClashes = (slots: ExamSlot[]): Array<[string, string]> => {
    const clashes: Array<[string, string]> = [];
    for (let i = 0; i < slots.length; i++) {
        for (let j = i + 1; j < slots.length; j++) {
            const a = slots[i];
            const b = slots[j];
            if (a.date !== b.date) continue;
            const venueClash = a.venue.toLowerCase() === b.venue.toLowerCase();
            const levelClash = a.level !== undefined && b.level !== undefined && a.level === b.level;
            if (!venueClash && !levelClash) continue;
            if (a.startTime < b.endTime && b.startTime < a.endTime) {
                clashes.push([a.id, b.id]);
            }
        }
    }
    return clashes;
};
