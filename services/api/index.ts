/**
 * UniFlow SIS — Domain service barrel.
 *
 * After Rule 2 decomposition, each domain owns its own file. The barrel
 * re-exports all of them so callers can still:
 *     import { x } from '../services/api';
 */
export * from './_shared';
export * from './authService';
export * from './studentService';
export * from './academicService';
export * from './resultService';
export * from './financeService';
export * from './clinicalService';
export * from './governanceService';
export * from './notificationService';
export * from './permissionsService';
export * from './systemService';
export * from './orchestration';
export * from './promotionRulesService';
export * from './dashboardAnalyticsService';
export * from './automationService';
export * from './resitManagementService';
export * from './institutionService';
