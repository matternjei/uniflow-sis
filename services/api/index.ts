/**
 * Domain-organized API re-exports.
 *
 * New code can import from domain files:
 *   import { getStudents } from '../services/api/students';
 *
 * Or from this barrel:
 *   import { getStudents } from '../services/api';
 *
 * The root apiClient.ts remains the single source of truth.
 */
export * from './students';
export * from './courses';
export * from './results';
export * from './fees';
export * from './clinical';
