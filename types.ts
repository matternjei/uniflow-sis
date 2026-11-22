export enum UserRole {
  STUDENT = 'STUDENT',
  TUTOR = 'TUTOR',
  HOD = 'HOD', // Head of Department
  PRINCIPAL = 'PRINCIPAL',
  ADMIN = 'ADMIN',
  GUARDIAN = 'GUARDIAN',
  REGISTRAR = 'REGISTRAR',
}

export enum AcademicStanding {
  GOOD_STANDING = 'GOOD_STANDING',
  PROBATION = 'PROBATION',
  REPEAT = 'REPEAT',           // Demoted to previous class
  WITHDRAWN = 'WITHDRAWN',     // Removed from programme
  BARRED_EXAM = 'BARRED_EXAM', // Due to attendance
  DEFERRED = 'DEFERRED',
  SUSPENDED = 'SUSPENDED',
  DISMISSED = 'DISMISSED',     // Dismissed from programme
  GRADUATED = 'GRADUATED'      // Successfully completed programme
}

export enum RegistrationType {
  REGULAR = 'REGULAR',
  TRAIL = 'TRAIL', // Resit of a failed course
  RESIT = 'RESIT'  // Alias for Trail
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatarUrl?: string;
  department?: string;
  program?: string; // Specific program of study
  sex?: 'MALE' | 'FEMALE';

  // Auth Fields
  password?: string; // Legacy plaintext — removed from Firestore after Firebase Auth migration
  mustChangePassword?: boolean; // Flag to force password reset on first login
  authUid?: string; // Firebase Auth UID — written after account is created in Firebase Auth
  userId?: number | string; // Canonical Django User PK supplied by /me and staff profiles

  // RBAC — flat array of effective permission codenames (e.g. 'results.approve_dept')
  permissions?: string[];
}

export interface Student extends User {
  studentId: string; // Index Number (Primary Key Concept)
  level: number; // 100, 200, 300, 400
  gpa: number; // Current Semester GPA
  cgpa: number; // Cumulative GPA (Rule: < 1.5 demote, <= 1.0 withdraw)
  creditsEarned: number;
  status: 'Active' | 'Suspended' | 'Alumni' | 'Withdrawn' | 'Graduated';

  // Firestore timestamps (optional — present on Firestore-sourced records)
  createdAt?: any;
  updatedAt?: any;

  // Academic standing and promotion logic
  academicStanding: AcademicStanding;
  attendanceDaysMissed: number; // Rule: >= 21 days bars exam
  failedCoursesCount: number;   // Rule: 3 = Repeat, >3 = Withdraw
  isDeferred: boolean;
  repeatCount?: number; // Tracks repeat count; withdrawal on 2nd repeat

  // Personal details
  dateOfBirth?: string;         // YYYY-MM-DD
  admissionNumber?: string;     // Registry admission reference
  nationalId?: string;          // National ID / passport number
  address?: string;
  admissionYear?: number;       // e.g. 2024

  // Next of kin
  nextOfKinName?: string;
  nextOfKinPhone?: string;
  nextOfKinRelation?: string;

  // Sponsorship
  sponsorType?: 'GOVERNMENT' | 'PRIVATE' | 'FOREIGN' | 'SELF';

  // Licensing
  nmcIndexNumber?: string; // Assigned by Nursing & Midwifery Council

  // Phase 6 — NMC exam tracking
  nmcExamStatus?: NmcExamStatus;
  licenseNumber?: string;
  licenseDate?: string;      // ISO date string e.g. '2025-03-15'
}

// ============================================================================
// PHASE 6 — NMC EXAM STATUS
// ============================================================================

export type NmcExamStatus = 'NOT_REGISTERED' | 'REGISTERED' | 'PASSED' | 'REFERRED' | 'FAILED';

export interface NmcRecord {
  id: string;               // studentId (one record per student)
  studentId: string;
  studentName: string;
  programme?: string;
  nmcIndexNumber?: string;
  examStatus: NmcExamStatus;
  examYear?: string;         // Academic year of exam e.g. '2024/2025'
  licenseNumber?: string;
  licenseDate?: string;      // ISO date string
  notes?: string;
  recordedBy: string;        // userId of staff who recorded
  createdAt: any;            // serverTimestamp
  updatedAt?: any;           // serverTimestamp on update
}

export interface Course {
  code: string;
  title: string;
  credits: number;
  department: string;
  description?: string;
  programme?: string;   // programme code / name the course belongs to
  type?: CourseType;    // CORE | ELECTIVE | CLINICAL
  level?: number;       // e.g. 100, 200, 300, 400
  semester?: number;    // semester number within the level
}

export type CourseType = 'CORE' | 'ELECTIVE' | 'CLINICAL';

export interface CourseOffering {
  id: string;
  course: Course;
  tutorId: string;
  tutorName: string;
  semester: string;
  year: number;
  enrolled: number;
  capacity: number;
  schedule: string; // Legacy string, kept for backward compatibility if needed
  type: CourseType;
  level?: number; // 100, 200, 300 — student year level
  programmeId?: string; // Links mount to a specific programme
  // Extended fields from Django mapCourseOffering
  coursePk?: number;
  courseId?: string;
  courseCode?: string;
  courseDepartment?: string;
  academicYear?: string;
  mountId?: string;
  status?: string;
  code?: string;
  is_registration_open?: boolean;
  isRegistrationOpen?: boolean;
  registrationDeadline?: string;
  semesterType?: 'REGULAR' | 'RESIT';
  trailCount?: number;
  gradingType?: 'STANDARD' | 'VACATION_PRACTICAL' | 'PATIENT_FAMILY_CARE';
  registrationType?: RegistrationType | string;
}

// ── AcademicSession (AcademicSession model) ────────────────────────────────────
export interface AcademicSession {
  id: string;
  startYear: number;
  label: string;        // e.g. "2025/2026"
  resitWindowClosed?: boolean;
  bypassAttendanceCheck?: boolean;
}

export interface DashboardGenderBreakdown {
  Male: number;
  Female: number;
  Unknown: number;
  [key: string]: number;
}

export interface DashboardLevelCount {
  level: number;
  total: number;
  gender: DashboardGenderBreakdown;
}

export interface DashboardProgrammeCount {
  department: string;
  programme: string;
  total: number;
  gender: DashboardGenderBreakdown;
  completionSessions?: Record<string, number>;
}

export interface DashboardLevelCountsResponse {
  academicSessionId: number;
  academicSessionLabel: string;
  total: number;
  levels: DashboardLevelCount[];
}

export interface DashboardProgrammeCountsResponse {
  academicSessionId: number;
  academicSessionLabel: string;
  total: number;
  programmes: DashboardProgrammeCount[];
}

export interface StudentAnalyticsRow {
  studentId: string;
  name: string;
  department: string;
  programme: string;
  level: number;
  gender: string;
  completionSession: string;
  graduationYear: number | null;
  graduationEligible: boolean;
}

export interface StudentAnalyticsResponse {
  academicSessionId: number;
  academicSessionLabel: string;
  count: number;
  page: number;
  pageSize: number;
  numPages: number;
  results: StudentAnalyticsRow[];
}

export interface StudentAnalyticsFilters {
  academicSessionId?: string | number;
  department?: string;
  programme?: string;
  level?: string | number;
  gender?: string;
  completionYear?: string | number;
  graduationYear?: string | number;
  search?: string;
  page?: number;
  pageSize?: number;
}

// ── Semester (Semester model) ──────────────────────────────────────────────────
export interface Semester {
  id: string;
  academicSession: string;
  academicSessionLabel: string;
  label: string;
  semesterType: 'REGULAR' | 'RESIT';
  sequence: number;
  semesterNumber: number;
  parentSemester?: string | null;
}

export interface CreateSemesterPayload {
  academicSession: string;
  label: string;
  semesterType: 'REGULAR' | 'RESIT';
  sequence: number;
  semesterNumber: number;
  parentSemester?: string | null;
}

export interface ClassSchedule {
  id: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  courseName?: string; // alias for courseTitle — some API responses use this key
  dayOfWeek: string; // 'Monday', 'Tuesday', etc.
  startTime: string; // '09:00' (24h format)
  endTime: string;   // '11:00'
  venue: string;
  tutorId?: string;
  tutorName?: string;
}

// Harmonized Result Status — Two-Tier Approval: HOD → Principal/Admin
export enum ResultStatus {
  DRAFT = 'DRAFT',              // Entered by Tutor/HOD, not visible to student
  SUBMITTED = 'SUBMITTED',      // Submitted to HOD, CA visible
  DEPT_APPROVED = 'DEPT_APPROVED',   // Approved at department level (HOD)
  DEPT_RETURNED = 'DEPT_RETURNED',   // Returned by HOD to tutor for correction
  PRINCIPAL_APPROVED = 'PRINCIPAL_APPROVED', // Approved by Principal/Admin — ready to publish
  APPROVED = 'APPROVED',        // Legacy: single-tier final approval. Treated as PUBLISHED-equivalent for viewing; publish endpoint accepts it. No new code writes this value.
  PUBLISHED = 'PUBLISHED',      // Released by Principal/Admin (Final)
  ARCHIVED = 'ARCHIVED'         // Historical
}

export interface AcademicResult {
  id: string;
  studentName: string;
  studentId: string;
  courseCode: string;
  courseTitle?: string;
  courseDepartment?: string;

  // Assessment Breakdown (Scores are raw, relative to their respective max)
  quizScore?: number;   // 15% Weight (raw, 0-quizMax)
  midsemScore?: number; // 25% Weight (raw, 0-midsemMax)
  examScore?: number;   // 60% Weight (raw, 0-examMax)

  // Max scores used for normalization — stored when saving so Approvals
  // can recalculate totals correctly without fetching courseConfig separately.
  quizMax?: number;
  midsemMax?: number;
  examMax?: number;

  score: number; // Final Weighted Total (0-100)
  grade: string;
  status: ResultStatus;
  registrationType?: RegistrationType; // REGULAR (default) | TRAIL (resit, capped at 50)

  // Traceability
  semesterId?: string; // e.g. '2023_2024_1' — set at time of upload
  mountId?: string;    // Links result to the specific course offering mount
  publishedAt?: string | null;
  isActiveForGpa?: boolean;
  isCarriedForward?: boolean;

  // Visibility Flags
  isCAPublished?: boolean; // Tier 1: Controls visibility of Quiz/Midsem to students

  // Notification Flag
  isViewed?: boolean; // Controls red dot notification for students

  // Return tracking
  returnReason?: string;             // Reason text provided by reviewer when returning
  returnedAt?: string;               // ISO timestamp of when the result was returned
  returnedBy?: string;               // userId of reviewer who returned the result

  // Two-tier return tracking
  returnedByTier?: 'DEPT'; // which tier returned the result

  // Phase 3 — flexible assessment components
  // If present, these override the legacy quizScore/midsemScore/examScore fields for total calculation.
  componentScores?: Record<string, number>; // componentId -> raw score
}

export enum AuditAction {
  LOGIN                  = 'LOGIN',
  PASSWORD_CHANGE        = 'PASSWORD_CHANGE',
  RESULT_UPLOAD          = 'RESULT_UPLOAD',
  RESULT_APPROVED        = 'RESULT_APPROVED',
  RESULT_UNAPPROVED      = 'RESULT_UNAPPROVED',
  RESULT_PUBLISHED       = 'RESULT_PUBLISHED',
  RESULT_RETURNED        = 'RESULT_RETURNED',
  RESULT_DEPT_APPROVED   = 'RESULT_DEPT_APPROVED',
  RESULT_DEPT_RETURNED   = 'RESULT_DEPT_RETURNED',
  RESULT_PRINCIPAL_APPROVED = 'RESULT_PRINCIPAL_APPROVED',
  STUDENT_PROMOTED       = 'STUDENT_PROMOTED',
  STUDENT_GRADUATED      = 'STUDENT_GRADUATED',
  STANDING_UPDATED       = 'STANDING_UPDATED',
  USER_CREATED           = 'USER_CREATED',
  HOLD_PLACED            = 'HOLD_PLACED',
  HOLD_LIFTED            = 'HOLD_LIFTED',
  CLEARANCE_INITIATED    = 'CLEARANCE_INITIATED',
  CLEARANCE_UPDATED      = 'CLEARANCE_UPDATED',
  NMC_RECORD_ADDED       = 'NMC_RECORD_ADDED',
  TRANSCRIPT_DOWNLOADED  = 'TRANSCRIPT_DOWNLOADED',
}

export interface AuditLog {
  id: string;
  userId: string;
  action: AuditAction;
  entityName: string;  // Firestore collection name e.g. 'results', 'users'
  entityId: string;    // Document ID being acted on
  timestamp: string;   // ISO string
  oldValue?: Record<string, any>;
  newValue?: Record<string, any>;
  details?: string;
}

// ============================================================================
// REGISTRATION STATUS
// ============================================================================
export type RegistrationStatus = 'REGISTERED' | 'PAID' | 'DROPPED' | 'WITHDRAWN' | 'DEBARRED';

// ============================================================================
// ACADEMIC STRUCTURE — Programmes and Curriculum Map
// ============================================================================

export interface Department {
  id: string;
  name: string;
  code: string;
  hodId: string | null;
}

export interface Programme {
  id: string;
  name: string;
  awardType: 'DIPLOMA' | 'BSC' | 'CERTIFICATE';
  durationYears: number;
  departmentId: string;
  totalCreditsRequired: number;
  minCGPAForGraduation: number;
}

export interface ProgrammeCourse {
  id: string;
  programmeId: string;
  courseId: string;
  levelId: number;       // 100, 200, 300, 400
  semesterNumber: number; // 1 or 2
  isCompulsory: boolean;
}

export type PromotionRuleScope = 'SYSTEM' | 'PROGRAMME' | 'SESSION';
export type PromotionRuleKey =
  | 'cgpaWithdrawal'
  | 'cgpaRepeat'
  | 'cgpaPromotion'
  | 'cgpaGraduation'
  | 'failedCoursesRepeat'
  | 'failedCoursesWithdrawal'
  | 'carryForwardLimit'
  | 'attendanceDaysLimit';

export interface PromotionRuleConfig {
  id: number;
  scope: PromotionRuleScope;
  programme?: number | string | null;
  programmeName?: string;
  academicSession?: number | string | null;
  academicSessionLabel?: string;
  cgpaWithdrawal: string | number | null;
  cgpaRepeat: string | number | null;
  cgpaPromotion: string | number | null;
  cgpaGraduation: string | number | null;
  failedCoursesRepeat: number | null;
  failedCoursesWithdrawal: number | null;
  carryForwardLimit: number | null;
  attendanceDaysLimit: number | null;
  createdAt?: string;
  updatedAt?: string;
  updatedBy?: number | null;
  updatedByName?: string;
}

export interface PromotionRuleSource {
  scope: 'SESSION' | 'PROGRAMME' | 'SYSTEM' | 'PROGRAMME_FIELD' | 'HARD_DEFAULT';
  configId?: number;
  programmeId?: number;
  programmeName?: string;
  academicSessionId?: number;
  academicSessionLabel?: string;
  field?: string;
}

export interface ResolvedPromotionRules {
  programmeId: number;
  programmeName: string;
  academicSessionId: number;
  academicSessionLabel: string;
  values: Record<PromotionRuleKey, number | string>;
  sources: Record<PromotionRuleKey, PromotionRuleSource>;
  rules: Array<{ key: PromotionRuleKey; value: number | string; source: PromotionRuleSource }>;
}

export interface PromotionCardCheck {
  label: string;
  passed: boolean;
  detail: string;
  code: string;
  meta?: Record<string, unknown>;
}

export type PromotionCardPrimaryAction =
  | 'PROMOTE'
  | 'PROMOTE_WITH_CARRY_FORWARD'
  | 'GRADUATE'
  | 'REPEAT'
  | 'WITHDRAWN'
  | 'BARRED_EXAM'
  | 'DEFERRED'
  | 'BLOCKED';

export interface PromotionCardStatus {
  studentId: string;
  studentPk: number;
  name: string;
  department: string;
  program: string;
  status: Student['status'] | string;
  academicStanding: AcademicStanding | string;
  currentYear: number;
  currentLevel: number;
  programmeDurationYears: number;
  programmeName: string;
  academicSessionId: number;
  academicSessionLabel: string;
  primaryAction: PromotionCardPrimaryAction;
  statusLabel: string;
  reason: string;
  blockers: string[];
  checks: PromotionCardCheck[];
  actions: {
    canPromote: boolean;
    canGraduate: boolean;
    canSetRepeat: boolean;
    canDemoteYear: boolean;
    promoteLabel: string;
    graduateLabel: string;
    setRepeatLabel: string;
    demoteYearLabel: string;
    promoteReason: string;
    graduateReason: string;
    demoteYearReason: string;
  };
  carryForwardCourseCodes: string[];
  failedCourseCodes: string[];
  ruleSources?: Partial<Record<PromotionRuleKey, PromotionRuleSource>>;
}

export interface PromotionCardStatusResponse {
  academicSessionId: number;
  count: number;
  students: PromotionCardStatus[];
}

export interface CoursePrerequisite {
  id: string;
  courseId: string;             // The course that has a prerequisite (catalog id)
  prerequisiteCourseId: string; // The catalog courseId that must be passed first
  minGrade?: string;            // Optional minimum grade (e.g. 'D', 'C')
}

export interface AnalyticsMetric {
  label: string;
  value: string | number;
  trend?: number; // percentage
  trendUp?: boolean;
}

export enum RequestType {
  INTERNATIONAL_TRANSCRIPT = 'INTERNATIONAL_TRANSCRIPT',
  LOCAL_TRANSCRIPT = 'LOCAL_TRANSCRIPT',
  RECOMMENDATION = 'RECOMMENDATION',
  ENGLISH_PROFICIENCY = 'ENGLISH_PROFICIENCY'
}

export enum RequestStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  READY = 'READY',
  REJECTED = 'REJECTED'
}

export interface ServiceRequest {
  id: string;
  studentId: string;
  studentName?: string;   // Denormalized student name for display
  department?: string;
  studentStatus?: 'Active' | 'Suspended' | 'Alumni' | 'Withdrawn' | string;
  type: RequestType | string; // Supports both enum values and dynamic request type names
  status: RequestStatus;
  dateRequested: string;
  notes?: string;
  rejectionReason?: string;
  documentUrl?: string; // Path to the uploaded PDF/Doc
  uploadedAt?: string;  // ISO timestamp of upload
  isAlumniRequest?: boolean; // true when submitted by an alumni user
}

export enum AnnouncementPriority {
  NORMAL = 'NORMAL',
  HIGH = 'HIGH',
  URGENT = 'URGENT'
}

export enum AnnouncementAudience {
  ALL = 'ALL',
  STUDENTS = 'STUDENTS',
  STAFF = 'STAFF',
  DEPT = 'DEPT'
}

export interface Announcement {
  id: string;
  title: string;
  content: string;
  authorName: string;
  authorRole: UserRole;
  datePosted: string;
  priority: AnnouncementPriority;
  audience: AnnouncementAudience;
  department?: string;           // Optional filter if Audience is DEPT
  targetDepartmentId?: string;   // Optional department ID filter (alternative to department name)
  departmentId?: string;         // Department ID of the posting author
  attachmentUrl?: string;
  createdAt?: any;               // Firestore serverTimestamp — alias for datePosted on some paths
}

// --- DYNAMIC ASSESSMENT TYPES ---

export type AssessmentQuestionType = 'RATING_5_STAR' | 'TEXT';

export interface AssessmentQuestion {
  id: string;
  text: string;
  type: AssessmentQuestionType;
  category: string; // e.g., 'Performance', 'Punctuality'
  order?: number; // New field for ordering
}

export interface AssessmentConfig {
  isActive: boolean; // Master Switch
  semester: string;
  questions: AssessmentQuestion[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface TutorAssessment {
  id: string;
  studentId: string;
  courseId: string;
  tutorId: string;
  semester: string;
  year: number;
  // Dynamic Map: questionId -> value (number for stars, string for text)
  responses: Record<string, number | string>; 
  // Dynamic Map: questionId -> specific comment (optional)
  questionComments?: Record<string, string>; 
  timestamp: string;
  // Legacy support fields (optional)
  ratings?: Record<string, number>;
  comments?: string; // Global comment
}

// Helper interface for the fixed star rating form (deprecated/legacy usage)
export interface AnonymousTutorAssessment {
  courseId: string;
  tutorId: string;
  semester: string;
  year: number;
  responses: Record<string, number | string>;
  questionComments: Record<string, string>;
  comments: string;
  timestamp: string; // YYYY-MM-DD for teaching-staff reads
}

export type TutorAssessmentRead = TutorAssessment | AnonymousTutorAssessment;

export interface TutorAssessmentRating {
  [key: string]: number;
}

// ============================================================================
// ACADEMIC CONFIGURATION TYPES
// ============================================================================

export interface AcademicConfig {
  academicYear: string;   // e.g. '2024/2025'
  semester: string;       // e.g. '1' or '2'
  isOpen?: boolean;       // optional — saveAcademicConfig uses merge:true, so partial updates are valid
  registrationCloseDate?: string; // ISO date string
  // PR 4 / B1 — scheduled gates. When autoGateEnabled is true, the
  // Celery task `enforce_scheduled_gates_task` flips isOpen / feeGateOpen
  // automatically when these moments pass.
  registrationOpenAt?: string | null;  // ISO datetime string
  registrationCloseAt?: string | null; // ISO datetime string
  autoGateEnabled?: boolean;
  lateRegistrationMode?: boolean;
  lateRegistrationEnabledAt?: string | null;
  lateRegistrationEnabledBy?: string | number | null;
  lateRegistrationEnabledByName?: string;
  // Presence-of-policy fee gate (see CLAUDE.md). When True, registration also
  // requires StudentBill.status='PAID'. Exposed on the Open Registration
  // footer band in Academic Setup → Semesters.
  feeGateOpen?: boolean;
  // PR 7 / B4 — when true, principal-approve also publishes immediately.
  autoPublishOnFinalApproval?: boolean;
}

export interface RegistrationClearance {
  id: string;
  student: string | number;
  studentIdNumber: string;
  studentName: string;
  studentDepartment: string;
  studentProgram: string;
  studentLevel: number;
  academicConfig: string | number;
  academicYear: string;
  semester: string;
  registrationType: 'REGULAR' | 'TRAIL';
  status: 'CLEARED' | 'DENIED';
  reason?: string;
  grantedBy?: string | number | null;
  grantedByName?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface RegistrationClearancePendingStudent {
  id: string | number;
  studentId: string;
  name: string;
  department: string;
  program: string;
  level: number;
}

export interface SessionConfig {
  isOpen: boolean;
  registrationCloseAt?: string | null;
  lateRegistrationMode?: boolean;
  registrationCloseDate?: string; // ISO date string
  feeDeadline?: string;           // ISO date string — fee payment deadline
}

export interface CourseConfig {
  quizMax?: number;
  midsemMax?: number;
  examMax?: number;
  [key: string]: unknown; // Allow additional per-course config fields
}

/** Shape of a mounted_courses Firestore document as returned by fetchMountedCourses(). */
export interface MountedCourse {
  mountId: string;      // Firestore document ID for this mount
  courseId: string;     // Reference to the base course catalog entry
  tutorId?: string;
  tutorName?: string;
  academicYear?: string;
  semester?: string;
  type?: CourseType;
  programmeId?: string;
  [key: string]: unknown; // Allow additional mount-level fields
}

export interface SystemFeatureFlags {
  // Student Modules
  student_course_registration: boolean;
  student_results_viewing: boolean;
  student_lecturer_assessment: boolean;
  clinical_skills_logbook: boolean;
  
  // Staff Modules
  staff_result_entry: boolean;
  staff_course_mounting: boolean; // For HODs
  
  // System Wide
  maintenance_mode: boolean; // Global lock
}

// ============================================================================
// PAYMENTS
// ============================================================================

export interface PaymentRecord {
  id: string;
  studentId: string;
  studentEmail: string;
  amount: number;       // in GHS (display value)
  reference: string;    // Paystack transaction reference
  description: string;
  currency: string;     // 'GHS'
  status: 'PAID';
  timestamp: any;       // Firestore serverTimestamp() — use .toDate() to format
  // Phase 4 extensions
  semesterId?: string;
  channel?: 'CASH' | 'BANK_TRANSFER' | 'MOBILE_MONEY' | 'PAYSTACK';
  method?: string; // alias for channel — some API responses use this key
  studentBillId?: string;
  recordedBy?: string;  // userId of staff who recorded a manual payment
  studentName?: string;
}

// ============================================================================
// PHASE 4 — FEE ITEMS
// ============================================================================

export interface FeeItem {
  id: string;
  name: string;
  amount: number;
  semesterId: string;   // e.g. '2024_2025_1'
  description?: string;
  isActive: boolean;
  createdAt: any;
  createdBy?: string;
}

// ============================================================================
// PHASE 4 — STUDENT BILLS
// ============================================================================

export type StudentBillStatus = 'UNPAID' | 'PARTIAL' | 'PAID';

export interface StudentBill {
  id: string;           // bill_{semesterId}_{studentId}
  studentId: string;
  semesterId: string;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  status: StudentBillStatus;
  dueDate?: string;
  createdAt: any;
  updatedAt?: any;
}

export interface StudentBillItem {
  id: string;
  billId: string;
  studentId: string;
  semesterId: string;
  feeItemId: string;
  feeName: string;
  amount: number;
  createdAt: any;
}

// ============================================================================
// PHASE 4 — HOLDS
// ============================================================================

export type HoldType = 'FINANCE' | 'ACADEMIC' | 'DISCIPLINARY' | 'LIBRARY' | 'OTHER';
export type HoldBlockedAction = 'REGISTRATION' | 'TRANSCRIPT' | 'GRADUATION' | 'RESULT' | 'ALL';

export interface Hold {
  id: string;
  studentId: string;
  studentName?: string;
  type: HoldType;
  reason: string;
  blockedActions: HoldBlockedAction[];
  placedBy: string;
  placedByName?: string;
  placedAt: any;
  liftedBy?: string;
  liftedByName?: string;
  liftedAt?: any;
  isActive: boolean;
  courseCode?: string; // When set with RESULT hold, only applies to this specific course
}

/** Dynamic request type configuration (replaces hardcoded RequestType enum for new types) */
export interface RequestTypeConfig {
  id: string;
  name: string;
  label: string;
  description?: string;
  fee?: number;
  isActive: boolean;
  createdAt: any;
}

/**
 * Returns the final level (graduating year) for a given program.
 * Diploma programmes are 3-year (level 300); degree programmes are 4-year (level 400).
 */
export function getGraduatingLevel(program?: string): number {
  if (!program) return 400;
  return program.toLowerCase().includes('diploma') ? 300 : 400;
}

export const DEFAULT_FEATURE_FLAGS: SystemFeatureFlags = {
  student_course_registration: true,
  student_results_viewing: true,
  // Off by default: tutor-evaluation surfaces must stay hidden until admin
  // explicitly enables the feature in Admin → Feature Control.
  student_lecturer_assessment: false,
  clinical_skills_logbook: false,
  staff_result_entry: true,
  staff_course_mounting: true,
  maintenance_mode: false,
};

// ============================================================================
// ATTENDANCE
// ============================================================================

export enum AttendanceStatus {
  PRESENT = 'PRESENT',
  ABSENT  = 'ABSENT',
  LATE    = 'LATE',
}

// ============================================================================
// CLINICAL POSTINGS
// ============================================================================

export type ClinicalPostingStatus = 'UPCOMING' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export interface ClinicalPosting {
  id: string;
  cohortLabel: string;        // e.g. "Level 200 — Sem 1 2024/2025"
  hospitalName: string;
  wardName: string;
  wardLocation?: string;
  supervisorName: string;
  supervisorId?: string;      // links to users collection if supervisor is staff
  startDate: string;          // YYYY-MM-DD
  endDate: string;            // YYYY-MM-DD
  status: ClinicalPostingStatus;
  programmeId?: string;
  studentIds: string[];       // student IDs assigned to this posting
  notes?: string;
  createdBy: string;
  createdAt: string;
}

// ============================================================================
// GPA HISTORY SNAPSHOTS
// ============================================================================

export interface GpaSnapshot {
  id: string;               // `${studentId}_${semesterId}`
  studentId: string;
  semesterId: string;       // e.g. '2024_2025_1'
  academicYear: string;     // e.g. '2024/2025'
  semester: string;         // '1' or '2'
  semesterGpa: number;      // GPA for this semester only
  cgpa: number;             // cumulative GPA at time of publish
  creditsAttempted: number;
  timestamp: string;
}

/** P5-T3: Type alias so the rest of Phase 5 can reference SemesterGpaRecord clearly. */
export type SemesterGpaRecord = GpaSnapshot;

// ============================================================================
// PHASE 5 — CLEARANCE RECORDS
// ============================================================================

export type ClearanceOffice = 'FINANCE' | 'LIBRARY' | 'REGISTRAR' | 'HOD' | 'HOSTEL';
export type ClearanceItemStatus = 'PENDING' | 'CLEARED' | 'BLOCKED';

export interface ClearanceItem {
  id?: string | number;
  office: ClearanceOffice;
  status: ClearanceItemStatus;
  clearedBy?: string;       // userId of staff who acted
  clearedByName?: string;
  clearedAt?: string;       // ISO timestamp
  notes?: string;
}

export interface ClearanceRecord {
  id: string;               // studentId (one record per student)
  studentId: string;
  studentName?: string;
  items: ClearanceItem[];
  isFullyCleared: boolean;  // true when every item is CLEARED
  initiatedAt: any;         // serverTimestamp
  initiatedBy?: string;
  updatedAt?: any;
}

// ============================================================================
// PHASE 5 — GRADUATION RECORDS
// ============================================================================

export type AwardClassification = 'Distinction' | 'Merit' | 'Credit' | 'Pass';

export interface GraduationRecord {
  id: string;               // studentId
  studentId: string;
  studentName: string;
  cgpa: number;
  award: AwardClassification;
  programName?: string;
  graduationYear: number;   // e.g. 2025
  graduationSemester?: string;
  graduatedBy: string;      // userId of admin/HOD who confirmed
  graduatedAt: any;         // serverTimestamp
  creditsEarned?: number;
}

// ============================================================================
// NOTIFICATIONS
// ============================================================================

export type NotificationType = 'RESULT' | 'ANNOUNCEMENT' | 'POSTING' | 'SYSTEM';

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  isRead: boolean;
  createdAt: string;  // ISO string
  linkTo?: string;    // e.g. '/results'
}

// ============================================================================
// PHASE 3 — FLEXIBLE ASSESSMENT COMPONENTS
// ============================================================================

/**
 * Defines one assessment component (e.g. Quiz, Mid-Semester, Final Exam, Practical).
 * A course mount's components are stored in assessment_components/{mountId}.
 * The DEFAULT template is: quiz 15%, midsem 25%, exam 60%.
 */
export interface AssessmentComponent {
  id: string;           // e.g. 'quiz', 'midsem', 'exam', 'practical', 'project'
  label: string;        // Display name shown in the results table header
  weight: number;       // Contribution to total (0–100). All weights must sum to 100.
  maxScore: number;     // Maximum achievable raw score for this component
  isExamOnly?: boolean; // If true, only HOD/Admin can enter scores (restricts tutors)
  order: number;        // Column display order (ascending)
}

/**
 * Snapshot of a student's scores across all assessment components for one result.
 * Stored inside AcademicResult as componentScores: Record<componentId, rawScore>.
 */
export interface AssessmentScore {
  componentId: string;
  rawScore: number;
  maxScore: number;
  weight: number;
  weightedScore: number; // (rawScore / maxScore) * weight
}

// ============================================================================
// PHASE 3 — EXAM TIMETABLE
// ============================================================================

/** @deprecated Use ExamSlot. Kept for backward compatibility. */
export type ExamTimetableEntry = ExamSlot;

export interface ExamSlot {
  id: string;
  courseCode: string;
  courseTitle: string;
  courseName?: string; // alias for courseTitle — some API responses use this key
  mountId?: string;           // Links to mounted_courses document
  date: string;               // YYYY-MM-DD
  startTime: string;          // HH:MM (24h)
  endTime: string;            // HH:MM (24h)
  venue: string;
  level?: number;             // 100 | 200 | 300 | 400 — for filtering by level
  semesterId?: string;        // e.g. '2024_2025_1'
  invigilators?: string[];    // names or user IDs
  notes?: string;
  createdAt: string;
}

// ============================================================================
// PHASE 2 — CLINICAL MODULE
// ============================================================================

export type ClinicalFacilityType = 'HOSPITAL' | 'CLINIC' | 'HEALTH_CENTER' | 'OTHER';

export interface ClinicalFacility {
  id: string;
  name: string;
  type: ClinicalFacilityType;
  location: string;       // City / region
  address?: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  wards: string[];        // Ward / unit names available at this facility
  isActive: boolean;
  createdAt: string;      // ISO string
}

export type ClinicalAllocationStatus = 'PENDING' | 'CONFIRMED' | 'WITHDRAWN';

export interface ClinicalAllocation {
  id: string;
  postingId: string;
  studentId: string;
  studentName: string;
  status: ClinicalAllocationStatus;
  allocatedBy: string;   // userId of coordinator
  allocatedAt: string;   // ISO string
  notes?: string;
}

export type ClinicalAttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';

export interface ClinicalAttendance {
  id: string;
  postingId: string;
  studentId: string;
  studentName: string;
  date: string;               // YYYY-MM-DD
  status: ClinicalAttendanceStatus;
  recordedBy: string;         // userId
  notes?: string;
  createdAt: string;          // ISO string
}

export interface ClinicalSkillDefinition {
  id: string;
  name: string;
  category: string;           // e.g. 'Basic Nursing', 'Midwifery', 'Critical Care'
  description?: string;
  minPerformances: number;    // required repetitions before sign-off eligible
  isActive: boolean;
  createdAt: string;
}

export interface ClinicalSkillLog {
  id: string;
  studentId: string;
  skillId: string;
  skillName: string;
  postingId: string;
  date: string;               // YYYY-MM-DD
  supervisorName: string;
  notes?: string;
  isSignedOff: boolean;
  signedOffBy?: string;       // userId of coordinator
  signedOffAt?: string;       // ISO string
  createdAt: string;          // ISO string
}

export interface OsceStation {
  id: string;
  name: string;
  description?: string;
  maxScore: number;
  mountId?: string;           // links to mounted_courses
  semesterId?: string;        // e.g. '2024_2025_1'
  isActive: boolean;
  createdAt: string;
}

export interface OsceScore {
  id: string;
  studentId: string;
  studentName: string;
  stationId: string;
  stationName: string;
  score: number;
  maxScore: number;
  examinerName?: string;
  mountId?: string;
  semesterId?: string;
  createdAt: string;
}

// ─── Phase 4: Onboarding ─────────────────────────────────────────────────────

export interface OnboardingChecklist {
  id: number;
  student: number;
  studentId: string;
  studentName: string;
  passwordChanged: boolean;
  profileVerified: boolean;
  documentsUploaded: boolean;
  enrollmentConfirmed: boolean;
  completedAt: string | null;
  createdAt: string;
}

// ─── Phase 4: Guardian Portal ────────────────────────────────────────────────

export interface GuardianProfile {
  id: number;
  firebaseUid: string;
  name: string;
  email: string;
  phone: string;
  relationship: string;
  wardIds: number[];
}

export interface GuardianDashboardWard {
  studentId: string;
  name: string;
  level: number;
  department: string;
  gpa: number;
  cgpa: number;
  attendanceMissed: number;
  outstandingFees: number;
  holds: string[];
  academicStanding: string;
  semesterGpa: number | null;
}

export interface GuardianDashboard {
  guardianName: string;
  wards: GuardianDashboardWard[];
}

// ─── Phase 4: Hostel / Accommodation ─────────────────────────────────────────

export interface Hostel {
  id: number;
  name: string;
  code: string;
  gender: 'MALE' | 'FEMALE' | 'MIXED';
  capacity: number;
  address: string;
  isActive: boolean;
  occupancy: number;
}

export interface HRoom {
  id: number;
  hostel: number;
  hostelName: string;
  roomNumber: string;
  floor: number;
  capacity: number;
  roomType: 'SINGLE' | 'DOUBLE' | 'DORMITORY';
  isAvailable: boolean;
  currentOccupants: number;
}

export interface RoomAllocation {
  id: number;
  student: number;
  studentId: string;
  studentName: string;
  room: number;
  roomNumber: string;
  hostelName: string;
  semesterId: string;
  checkInDate: string | null;
  checkOutDate: string | null;
  status: 'ACTIVE' | 'CHECKED_OUT' | 'TRANSFERRED';
  createdAt: string;
}

// ─── Phase 4: SMS ────────────────────────────────────────────────────────────

export interface SmsLogEntry {
  id: number;
  recipient: string;
  message: string;
  status: 'PENDING' | 'SENT' | 'DELIVERED' | 'FAILED';
  providerRef: string;
  errorMessage: string;
  createdAt: string;
}

// ─── Phase 4: Calendar Events ────────────────────────────────────────────────

export interface CalendarEvent {
  id: number;
  academicConfig: number | null;
  title: string;
  eventType: string;
  date: string;
  autoAction: string;
  executed: boolean;
  executedAt: string | null;
  createdAt: string;
}

// ─── Phase 4: Job Run Log ────────────────────────────────────────────────────

export interface JobRunLog {
  id: number;
  commandName: string;
  startedAt: string;
  finishedAt: string | null;
  status: 'RUNNING' | 'SUCCESS' | 'FAILED';
  recordsAffected: number;
  output: string;
}

export interface ResitMountRecord {
  id: number;
  courseCode: string;
  courseTitle: string;
  semesterId: string;
  date: string;
  venue: string;
  isActive: boolean;
}

// ─── Phase 2: Transcripts ───────────────────────────────────────────────────

export interface TranscriptResult {
  resultId: string;
  courseCode: string;
  courseTitle: string;
  creditUnits: number;
  score: number | null;
  gradeLetter: string;
  gradePoint: number;
  attemptNumber: number;
  isActiveForGpa: boolean;
  gradingType: string;
}

export interface TranscriptSemester {
  semesterLabel: string;
  semesterType: 'REGULAR' | 'RESIT';
  sequence: number;
  results: TranscriptResult[];
  semesterGpa: number;
  semesterCreditCount: number;
  cumulativeCreditCount: number;
  cumulativeGpa: number;
}

export interface TranscriptYear {
  programmeYear: number;
  academicSessionLabel: string;
  semesters: TranscriptSemester[];
}

export interface GradeScaleRow {
  gradingType: string;
  minScore: number;
  maxScore: number;
  gradeLetter: string;
  gradePoint: number;
}

export interface InstitutionSettings {
  shortName?: string;
  displayName?: string;
  signoffName?: string;
  footerName?: string;
  subtitle?: string;
  accountEmailDomain?: string;
  id?: number;
  name: string;
  address: string;
  contact: string;
  website: string;
  email: string;
  headOfInstitution: string;
  updatedAt?: string;
}

export interface TranscriptResponse {
  studentId: string;
  studentName: string;
  programme: string;
  dateOfAdmission: string | null;
  generatedAt: string;
  years: TranscriptYear[];
  finalCgpa: number;
  totalCreditsEarned: number;
  gradingScales: GradeScaleRow[];
  glossary: Record<string, string>;
  // Extended student info fields
  dateOfBirth?: string | null;
  gender?: string | null;
  dateOfAward?: string | null;
  periodOfTraining?: string;
  institution?: InstitutionSettings;
}
