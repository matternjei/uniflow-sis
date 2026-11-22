/**
 * UniFlow SIS — Data Service Barrel
 *
 * All data operations route through the Django REST API (apiClient.ts).
 * Firebase is used ONLY for authentication (loginUser, updateUserPassword).
 *
 * ┌─────────────────────────────────────────────────────────────┐
 * │  Data operations   →  Django REST API (apiClient.ts)        │
 * │  Authentication    →  Firebase Auth (firebaseService.ts)    │
 * │  File uploads      →  Firebase Storage (via apiClient.ts)   │
 * │  Realtime updates  →  Polling (subscriptionPolling.ts)      │
 * │  Pure computations →  academicUtils.ts                      │
 * └─────────────────────────────────────────────────────────────┘
 *
 * Error contract:
 *   Network errors and HTTP 503 throw ApiError with isNetworkError=true.
 *   The caller MUST surface this to the user (e.g., via ApiErrorBanner).
 *   There is NO silent fallback to Firebase.
 */

import type {
    AcademicResult,
    ResultStatus,
} from '../types';

// Re-export toggle flag, error class, and types for caller convenience
export { USE_DJANGO_BACKEND } from './api';
export { ApiError } from './api';
export type { BackendHealthResult } from './api';
export { checkDjangoBackendHealth } from './api';
export type { ResitMount, EligibilityResult, CourseResultReport, SemesterResultSummary, PublishedResultCourseSummary, BulkGraduationResponse } from './api';

import * as django from './api';
import * as polling from './subscriptionPolling';
import {
    DEFAULT_ASSESSMENT_COMPONENTS as _DEFAULT_ASSESSMENT_COMPONENTS,
    validateComponentWeights as _validateComponentWeights,
    calculateWeightedTotal as _calculateWeightedTotal,
    detectClashes as _detectClashes,
} from './academicUtils';


// ─── Students ─────────────────────────────────────────────────────────────────

export const getStudents = django.getStudents;
export const getStudentById = django.getStudentById;
export const updateStudent = django.updateStudent;
export const updateStudentProfile = django.updateStudentProfile;
export const searchStudents = django.searchStudents;
export const bulkCreateUsers = django.bulkCreateUsers;
export const getMe = django.getMe;


// ─── Staff ────────────────────────────────────────────────────────────────────

export const getStaffUsers = django.getStaffUsers;
export const updateUserProfile = django.updateUserProfile;


// ─── Courses ──────────────────────────────────────────────────────────────────

export const getCourses = django.getCourses;
export const getCourseOfferings = django.getCourseOfferings;
export const registerCourse = django.registerCourse;
export const getCourseById = django.getCourseById;
export const addCourse = django.addCourse;
export const updateCourse = django.updateCourse;
export const deleteCourse = django.deleteCourse;
export const getActiveCoursesForEntry = django.getActiveCoursesForEntry;


// ─── Registrations ────────────────────────────────────────────────────────────

export const getStudentRegistrations = django.getStudentRegistrations;
export const getCourseRegistrations = django.getCourseRegistrations;
export const updateRegistrationStatus = django.updateRegistrationStatus;
export const getStudentRegisteredCourseIds = django.getStudentRegisteredCourseIds;
export const getRegistrationCounts = django.getRegistrationCounts;
export const getRegistrationCompleteness = django.getRegistrationCompleteness;
export const getExamRegister = django.getExamRegister;


// ─── Academic Results ─────────────────────────────────────────────────────────

export const getResults = django.getResults;
export const submitResult = django.submitResult;
export const updateResult = django.updateResult;
export const correctStudentResult = django.correctStudentResult;
export const getAllResults = django.getAllResults;
export const bulkUploadResults = django.bulkUploadResults;
export const markResultsAsViewed = django.markResultsAsViewed;

// Result approval workflow
export const getDeptPendingResults = django.getDeptPendingResults;
export const getPrincipalPendingResults = django.getPrincipalPendingResults;
export const deptApproveResults = django.deptApproveResults;
export const deptReturnResult = django.deptReturnResult;
export const deptReturnResults = django.deptReturnResults;
export const principalApproveResults = django.principalApproveResults;
export const publishResults = django.publishResults;
export const getBoardReport = django.getBoardReport;
export const getPublishedResultSummary = django.getPublishedResultSummary;
export const getStudentTranscript = django.getStudentTranscript;
export const getOfficialStudentTranscript = django.getOfficialStudentTranscript;


// ─── Academic Config ──────────────────────────────────────────────────────────

export const getAcademicConfig = django.getAcademicConfig;
export const saveAcademicConfig = django.saveAcademicConfig;
export const getFeatureFlags = django.getFeatureFlags;
export const getInstitutionSettings = django.getInstitutionSettings;
export const saveInstitutionSettings = django.saveInstitutionSettings;


// ─── Fees ─────────────────────────────────────────────────────────────────────

export const getFeeItems = django.getFeeItems;
export const getStudentBills = django.getStudentBills;
export const addFeeItem = django.addFeeItem;
export const updateFeeItem = django.updateFeeItem;
export const deactivateFeeItem = django.deactivateFeeItem;
export const getStudentBill = django.getStudentBill;
export const getStudentBillItems = django.getStudentBillItems;
export const generateStudentBill = django.generateStudentBill;
export const recordManualPayment = django.recordManualPayment;


// ─── Payments ─────────────────────────────────────────────────────────────────

export const getPayments = django.getPayments;
export const recordPayment = django.recordPayment;


// ─── Resits ───────────────────────────────────────────────────────────────────

export const getResitMounts = django.getResitMounts;
export const mountResit = django.mountResit;
export const registerForResit = django.registerForResit;
export const getResitManagementData = django.getResitManagementData;


// ─── Holds ────────────────────────────────────────────────────────────────────

export const getActiveHolds = django.getActiveHolds;
export const placeHold = django.placeHold;
export const liftHold = django.liftHold;
export const checkHoldsForAction = django.checkHoldsForAction;


// ─── Departments & Programmes ─────────────────────────────────────────────────

export const getDepartments = django.getDepartments;
export const saveDepartment = django.saveDepartment;
export const deleteDepartment = django.deleteDepartment;
export const getProgrammes = django.getProgrammes;
export const saveProgramme = django.saveProgramme;
export const deleteProgramme = django.deleteProgramme;
export const getProgrammeCourses = django.getProgrammeCourses;
export const saveProgrammeCourse = django.saveProgrammeCourse;
export const deleteProgrammeCourse = django.deleteProgrammeCourse;
export const getCoursePrerequisites = django.getCoursePrerequisites;
export const addCoursePrerequisite = django.addCoursePrerequisite;
export const deleteCoursePrerequisite = django.deleteCoursePrerequisite;


// ─── Schedules ────────────────────────────────────────────────────────────────

export const getSchedules = django.getSchedules;
export const getSchedulesForCourses = django.getSchedulesForCourses;
export const saveSchedule = django.saveSchedule;
export const deleteSchedule = django.deleteSchedule;


// ─── Service Requests ─────────────────────────────────────────────────────────

export const getAllRequests = django.getAllRequests;
export const getStudentRequests = django.getStudentRequests;
export const createRequest = django.createRequest;
export const updateRequestStatus = django.updateRequestStatus;
export const updateRequestDocument = django.updateRequestDocument;
export const getRequestTypes = django.getRequestTypes;
export const saveRequestType = django.saveRequestType;
export const deleteRequestType = django.deleteRequestType;


// ─── Assessment Config & Tutor Assessments ────────────────────────────────────

export const getAssessmentConfig = django.getAssessmentConfig;
export const saveAssessmentConfig = django.saveAssessmentConfig;
export const submitTutorAssessment = django.submitTutorAssessment;
export const getStudentAssessments = django.getStudentAssessments;
export const getAllAssessments = django.getAllAssessments;
export const getAssessmentsForTutor = django.getAssessmentsForTutor;


// ─── Announcements ────────────────────────────────────────────────────────────

export const getAnnouncements = django.getAnnouncements;
export const createAnnouncement = django.createAnnouncement;
export const deleteAnnouncement = django.deleteAnnouncement;


// ─── Promotions & Graduation ──────────────────────────────────────────────────

export const checkPromotionEligibility = django.checkPromotionEligibility;
export const promoteStudent = django.promoteStudent;
export const demoteStudent = django.demoteStudent;
export const checkGraduationEligibility = django.checkGraduationEligibility;
export const graduateStudent = django.graduateStudent;
export const bulkGraduateEligibleStudents = django.bulkGraduateEligibleStudents;
export const updateStudentAcademicStanding = django.updateStudentAcademicStanding;


// ─── Attendance ───────────────────────────────────────────────────────────────

export const getAttendanceRecords = django.getAttendanceRecords;
export const getAttendanceSummary = django.getAttendanceSummary;


// ─── Clinical ─────────────────────────────────────────────────────────────────

export const getClinicalPostings = django.getClinicalPostings;
export const getClinicalAttendance = django.getClinicalAttendance;
export const recordClinicalAttendance = django.recordClinicalAttendance;
export const getStudentClinicalPostings = django.getStudentClinicalPostings;
export const saveClinicalPosting = django.saveClinicalPosting;
export const deleteClinicalPosting = django.deleteClinicalPosting;
export const updatePostingStatus = django.updatePostingStatus;

// Clinical Facilities
export const getClinicalFacilities = django.getClinicalFacilities;
export const addClinicalFacility = django.addClinicalFacility;
export const updateClinicalFacility = django.updateClinicalFacility;
export const deleteClinicalFacility = django.deleteClinicalFacility;

// Clinical Allocations
export const allocateStudentsToPosting = django.allocateStudentsToPosting;
export const getPostingAllocations = django.getPostingAllocations;
export const getStudentAllocations = django.getStudentAllocations;
export const updateAllocationStatus = django.updateAllocationStatus;
export const removeAllocation = django.removeAllocation;

// Clinical Attendance (extended)
export const getClinicalAttendanceForPosting = django.getClinicalAttendanceForPosting;
export const getStudentClinicalAttendance = django.getStudentClinicalAttendance;

// Clinical Skills
export const getSkillDefinitions = django.getSkillDefinitions;
export const addSkillDefinition = django.addSkillDefinition;
export const updateSkillDefinition = django.updateSkillDefinition;
export const deleteSkillDefinition = django.deleteSkillDefinition;
export const addSkillLog = django.addSkillLog;
export const getStudentSkillProgress = django.getStudentSkillProgress;
export const getSkillLogsForPosting = django.getSkillLogsForPosting;
export const signOffSkillLog = django.signOffSkillLog;


// ─── OSCE ─────────────────────────────────────────────────────────────────────

export const getOsceStations = django.getOsceStations;
export const getAllOsceStations = django.getAllOsceStations;
export const addOsceStation = django.addOsceStation;
export const updateOsceStation = django.updateOsceStation;
export const deleteOsceStation = django.deleteOsceStation;
export const saveOsceScore = django.saveOsceScore;
export const getOsceScoresForMount = django.getOsceScoresForMount;
export const getStudentOsceScores = django.getStudentOsceScores;


// ─── Assessment Components ────────────────────────────────────────────────────

export const getAssessmentComponents = django.getAssessmentComponents;
export const saveAssessmentComponents = django.saveAssessmentComponents;


// ─── Exam Timetable ───────────────────────────────────────────────────────────

export const getExamTimetable = django.getExamTimetable;
export const addExamSlot = django.addExamSlot;
export const updateExamSlot = django.updateExamSlot;
export const deleteExamSlot = django.deleteExamSlot;
export const getStudentExamTimetable = django.getStudentExamTimetable;


// ─── GPA ──────────────────────────────────────────────────────────────────────

export const saveGpaSnapshot = django.saveGpaSnapshot;
export const getGpaHistory = django.getGpaHistory;


// ─── Notifications ────────────────────────────────────────────────────────────

export const getNotifications = django.getNotifications;
export const markNotificationRead = django.markNotificationRead;
export const markAllNotificationsRead = django.markAllNotificationsRead;
export const createNotification = django.createNotification;


// ─── Clearance ────────────────────────────────────────────────────────────────

export const initiateClearance = django.initiateClearance;
export const updateClearanceItem = django.updateClearanceItem;
export const getClearanceRecord = django.getClearanceRecord;
export const getClearanceStatus = django.getClearanceStatus;


// ─── Graduation Records ──────────────────────────────────────────────────────

export const getGraduationRecord = django.getGraduationRecord;
export const getGraduationList = django.getGraduationList;


// ─── NMC Records ─────────────────────────────────────────────────────────────

export const getNmcRecord = django.getNmcRecord;
export const addNmcRecord = django.addNmcRecord;
export const getNmcRecordsByYear = django.getNmcRecordsByYear;


// ─── Reports ──────────────────────────────────────────────────────────────────

export const getCourseResultReport = django.getCourseResultReport;
export const getSemesterResultSummary = django.getSemesterResultSummary;
export const getOutstandingBalancesReport = django.getOutstandingBalancesReport;


// ─── Audit Logs ───────────────────────────────────────────────────────────────

export const getAuditLogs = django.getAuditLogs;
export const getAuditLogsForDocument = django.getAuditLogsForDocument;


// ─── Early Warning ────────────────────────────────────────────────────────────

export const getEarlyWarningConfig = django.getEarlyWarningConfig;
export const saveEarlyWarningConfig = django.saveEarlyWarningConfig;
export const getStudentInterventions = django.getStudentInterventions;
export const addIntervention = django.addIntervention;


// ─── Attendance (direct record) ───────────────────────────────────────────────

export const getAttendanceRecord = django.getAttendanceRecord;
export const getAttendanceToday = django.getAttendanceToday;
export const saveAttendanceRecord = django.saveAttendanceRecord;
export const saveDebarmentThreshold = django.saveDebarmentThreshold;
export const aggregateAndSaveAttendance = django.aggregateAndSaveAttendance;
export const fetchAttendanceSummaryForCourse = django.fetchAttendanceSummaryForCourse;
export const fetchDebarmentThreshold = django.fetchDebarmentThreshold;
export const runAttendanceDebarmentCheck = django.runAttendanceDebarmentCheck;
export const fetchAttendanceCorrections = django.fetchAttendanceCorrections;
export const requestAttendanceCorrection = django.requestAttendanceCorrection;
export const approveAttendanceCorrection = django.approveAttendanceCorrection;
export const rejectAttendanceCorrection = django.rejectAttendanceCorrection;
export type { AttendanceCorrection } from './api';


// ─── Export/Payment Helpers ──────────────────────────────────────────────────

export const fetchRecentPayments = django.fetchRecentPayments;
export const getPaymentCollectionSummary = django.getPaymentCollectionSummary;
export const getStudentsClearanceStatus = django.getStudentsClearanceStatus;
export const fetchRegisteredStudentIds = django.fetchRegisteredStudentIds;


// ─── Bulk Import ─────────────────────────────────────────────────────────────

export const bulkImportPastResults = django.bulkImportPastResults;
export const validatePastResultsImport = django.validatePastResultsImport;


// ─── Notification Management ─────────────────────────────────────────────────

export const deleteNotificationById = django.deleteNotificationById;
export const getUsersByRole = django.getUsersByRole;
export const getUsersByDepartment = django.getUsersByDepartment;


// ─── RBAC: Permissions & Roles ────────────────────────────────────────────────

export const getPermissionTree = django.getPermissionTree;
export const getRoleTemplates = django.getRoleTemplates;
export const getUserPermissions = django.getUserPermissions;
export const updateUserPermissions = django.updateUserPermissions;


// ═══════════════════════════════════════════════════════════════════════════════
// Compatibility Aliases
// Maps old firebaseService function names used by pages to their dataService
// equivalents. Allows pages to change just the import path without renaming.
// ═══════════════════════════════════════════════════════════════════════════════

export const fetchStudents = getStudents;
export const getAllCourses = getCourses;
export const fetchCourses = getCourses;
/** Wraps Django CourseOffering[] into Firestore-compatible { ids, types, assignments, raw } shape */
export const fetchMountedCourses = async () => {
    const offerings = await getCourseOfferings();
    const ids: string[] = [];
    const types: Record<string, string> = {};
    const assignments: Record<string, string> = {};
    const raw = offerings.map(co => {
        const mountId = String(co.id);
        const courseId = co.course?.code || mountId;
        ids.push(courseId);
        types[mountId] = co.type;
        assignments[mountId] = co.tutorId;
        return {
            mountId,
            courseId,
            courseCode: co.course?.code || '',
            academicYear: String(co.year || ''),
            semester: co.semester || '',
            tutorId: co.tutorId || '',
            tutorName: co.tutorName || '',
            type: co.type,
            programmeId: co.programmeId || '',
        };
    });
    return { ids, types, assignments, raw, instances: offerings };
};
export const fetchDepartments = getDepartments;
export const fetchProgrammes = getProgrammes;
export const fetchAnnouncements = getAnnouncements;
export const fetchAuditLogs = (
    limitOrParams?: number | { userId?: string; action?: string; entityName?: string; from?: string; to?: string; limit?: number }
) => typeof limitOrParams === 'number'
    ? getAuditLogs({ limit: limitOrParams })
    : getAuditLogs(limitOrParams);
export const fetchClinicalPostings = getClinicalPostings;
export const fetchStudentPayments = getPayments;
export const fetchRequestTypes = getRequestTypes;
export const fetchAcademicConfig = getAcademicConfig;
export const fetchLatestAcademicConfig = django.getLatestAcademicConfig;
export const fetchAcademicSessions = django.fetchAcademicSessions;
export const getPromotionCardStatus = django.getPromotionCardStatus;
export const getDashboardLevelCounts = django.getDashboardLevelCounts;
export const getDashboardProgrammeCounts = django.getDashboardProgrammeCounts;
export const getDashboardGraduationEligible = django.getDashboardGraduationEligible;
export const getDashboardEarlierCompletion = django.getDashboardEarlierCompletion;
export const getStudentAnalytics = django.getStudentAnalytics;
export const studentAnalyticsExportPath = django.studentAnalyticsExportPath;
export const exportStudentAnalyticsCsv = django.exportStudentAnalyticsCsv;
export const fetchSemesters = django.fetchSemesters;
export { formatActiveSession } from './activeSession';
export const fetchAssessmentConfig = getAssessmentConfig;
export const fetchStudentRegistrations = getStudentRegistrations;
export const fetchStudentRegisteredCourseIds = getStudentRegisteredCourseIds;
export const fetchGpaHistory = getGpaHistory;
export const fetchFullSchedule = getSchedules;
export const fetchSchedulesForCourses = getSchedulesForCourses;
export const fetchProgrammeCourses = getProgrammeCourses;
export const fetchStaffUsers = getStaffUsers;
export const fetchStudentResults = async (studentId: string) =>
    django.getResults({ student: studentId });
export const fetchAllResults = getAllResults;
export const fetchPendingResults = getDeptPendingResults;
export const fetchDeptPendingResults = getDeptPendingResults;
export const fetchPrincipalPendingResults = getPrincipalPendingResults;
export const fetchCourseResults = async (courseCode: string, semesterId?: string, mountId?: string | number) =>
    django.getAllResults({ course_code: courseCode, ...(semesterId ? { semester_id: semesterId } : {}), ...(mountId ? { mount_id: mountId } : {}) });
export const fetchReturnedResultsForTutor = async (_tutorId?: string) =>
    django.getAllResults({ status: 'RETURNED' });
export const resubmitResult = async (resultId: string, data?: Partial<AcademicResult>) =>
    django.updateResult(resultId, { ...data, status: 'SUBMITTED' as ResultStatus });
export const getAcademicBoardReport = django.getAcademicBoardReport;
export const fetchAllRegistrationCounts = getRegistrationCounts;
export const getStudentExamSchedule = getStudentExamTimetable;
export const fetchExamTimetable = getExamTimetable;
export const fetchAllAssessments = django.getAllAssessments;
export const fetchStudentAssessments = django.getStudentAssessments;
export const fetchAssessmentsForTutor = django.getAssessmentsForTutor;


// ═══════════════════════════════════════════════════════════════════════════════
// Auth (Firebase Auth sign-in + Django profile — no Firestore queries)
// ═══════════════════════════════════════════════════════════════════════════════

export { loginUserDjango as loginUser, updateUserPasswordDjango as updateUserPassword } from './api';


// ═══════════════════════════════════════════════════════════════════════════════
// Realtime Subscriptions (polling-based — replaces Firestore onSnapshot)
// ═══════════════════════════════════════════════════════════════════════════════

export const subscribeToAllRequests = polling.subscribeToAllRequests;
export const subscribeToStudentResults = polling.subscribeToStudentResults;
export const subscribeToStudentRequests = polling.subscribeToStudentRequests;
export const subscribeToStudentRegistrations = polling.subscribeToStudentRegistrations;
export const subscribeToAssessmentRules = polling.subscribeToAssessmentRules;
export const subscribeToUnreadResultsCount = polling.subscribeToUnreadResultsCount;
export const subscribeToUserNotifications = polling.subscribeToUserNotifications;


// ═══════════════════════════════════════════════════════════════════════════════
// Results & GPA Helpers (Django composite functions)
// ═══════════════════════════════════════════════════════════════════════════════

export const publishResultsWithGPAUpdate = django.publishResultsWithGPAUpdate;
export const clearReturnReasonForResults = django.clearReturnReasonForResults;
export const fetchCourseConfig = django.fetchCourseConfig;
export const saveCourseConfig = django.saveCourseConfig;
export const calculateOsceTotal = django.calculateOsceTotal;


// ═══════════════════════════════════════════════════════════════════════════════
// Pure Computation Utilities (no backend dependency)
// ═══════════════════════════════════════════════════════════════════════════════

export const validateComponentWeights = _validateComponentWeights;
export const DEFAULT_ASSESSMENT_COMPONENTS = _DEFAULT_ASSESSMENT_COMPONENTS;
export const calculateWeightedTotal = _calculateWeightedTotal;
export const detectClashes = _detectClashes;


// ═══════════════════════════════════════════════════════════════════════════════
// Session Config
// ═══════════════════════════════════════════════════════════════════════════════

export const fetchSessionConfig = django.fetchSessionConfig;
export const saveSessionConfig = django.saveSessionConfig;


// ═══════════════════════════════════════════════════════════════════════════════
// Payments & Fees (Django composite)
// ═══════════════════════════════════════════════════════════════════════════════

export const updateBillPayment = django.updateBillPayment;
export const copyFeeItemsFromSemester = django.copyFeeItemsFromSemester;
export const generateBillsForAllStudents = django.generateBillsForAllStudents;


// ═══════════════════════════════════════════════════════════════════════════════
// Clinical Helpers
// ═══════════════════════════════════════════════════════════════════════════════

export const fetchStudentClinicalPostings = getStudentClinicalPostings;
export const fetchActiveCoursesForEntry = django.fetchActiveCoursesForEntry;
export const getClinicalAbsenceCount = django.getClinicalAbsenceCount;


// ═══════════════════════════════════════════════════════════════════════════════
// Reports & Analytics (Django composite)
// ═══════════════════════════════════════════════════════════════════════════════

export const getCoursePassRates = django.getCoursePassRates;
export const getAttendanceRates = django.getAttendanceRates;
export const generateNmcExportData = django.generateNmcExportData;

// Type re-exports
export type { CoursePassRate, AttendanceRate, AcademicBoardReport, AcademicBoardReportRow, PaymentCollectionSummary } from './api';
export type { OutstandingBalanceRow } from './firebaseService';


// ═══════════════════════════════════════════════════════════════════════════════
// Admin Utilities
// ═══════════════════════════════════════════════════════════════════════════════

export const SystemIntegrity = django.SystemIntegrity;
export const checkDatabaseHealth = django.checkDatabaseHealth;
export const performDatabaseWriteTest = django.performDatabaseWriteTest;
export const seedDepartmentsToFirestore = django.seedDepartmentsToFirestore;
export const seedCoursesCatalog = django.seedCoursesCatalog;
export const adminClearCollection = django.adminClearCollection;
export const adminFullReset = django.adminFullReset;
export const purgeAllStudents = django.purgeAllStudents;


// ═══════════════════════════════════════════════════════════════════════════════
// Service Request File Upload (Firebase Storage — not Firestore data)
// ═══════════════════════════════════════════════════════════════════════════════

export const uploadServiceRequestDocument = django.uploadServiceRequestDocument;


// ═══════════════════════════════════════════════════════════════════════════════
// Registration Helpers (Django composite)
// ═══════════════════════════════════════════════════════════════════════════════

export const saveStudentRegistrations = django.saveStudentRegistrations;
export const checkPrerequisitesMet = django.checkPrerequisitesMet;
export const fetchStudentReferredCourses = django.fetchStudentReferredCourses;
export const fetchStudentResitRegistrations = django.fetchStudentResitRegistrations;
export const fetchStudentResitCourseIds = django.fetchStudentResitCourseIds;
export const fetchCourseRegistrations = django.fetchCourseRegistrationsMap;


// ═══════════════════════════════════════════════════════════════════════════════
// Assessment Question Management (Django composite via assessment-config)
// ═══════════════════════════════════════════════════════════════════════════════

export const addAssessmentQuestion = django.addAssessmentQuestion;
export const updateAssessmentQuestion = django.updateAssessmentQuestion;
export const deleteAssessmentQuestion = django.deleteAssessmentQuestion;
export const seedAssessmentQuestions = django.seedAssessmentQuestions;
export const toggleAssessmentStatus = django.toggleAssessmentStatus;
