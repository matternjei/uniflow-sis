/**
 * Domain-organized type re-exports.
 *
 * New code can import from domain files directly:
 *   import { Student } from '../types/student';
 *
 * Or from this barrel:
 *   import { Student } from '../types';
 *
 * The root types.ts remains the single source of truth.
 */
export * from './student';
export * from './course';
export * from './result';
export * from './fee';
export * from './clinical';
