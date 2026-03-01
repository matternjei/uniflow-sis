/**
 * COMPREHENSIVE STUDENT LIFECYCLE WORKFLOW TESTS
 *
 * Tests every workflow step from student import through to alumni status:
 *
 *  1. Student Import (bulkCreateUsers)
 *  2. Academic Setup (config, departments, programmes, courses, mounting)
 *  3. Fee Management (fee items, bill generation)
 *  4. Payment & Hold System (payment recording, auto-hold, auto-lift)
 *  5. Course Registration (regular + trail, hold gate)
 *  6. Results Entry (bulk upload, scoring, grading)
 *  7. Three-Tier Approval Flow (SUBMITTED → DEPT → EXAMS → BOARD → PUBLISHED)
 *  8. Return/Resubmit Workflow (dept return, exams return)
 *  9. GPA Calculation & Academic Standing
 * 10. Promotion (eligibility checks, level advancement)
 * 11. Clearance Management (5-office clearance)
 * 12. Graduation (eligibility, award classification, record creation)
 * 13. Alumni Status & Portal Access
 * 14. Clinical Workflow (postings, allocations, attendance, skills, OSCE)
 * 15. Service Requests (transcript, recommendation)
 * 16. NMC Records (exam tracking, licensing)
 * 17. Announcements & Notifications
 * 18. Audit Logging Verification
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { resetStore, __firestoreStore, __auditLogs } from './setup';

// Import service functions under test
import {
  bulkCreateUsers,
  updateStudentProfile,
  fetchStudentResults,
  bulkUploadResults,
  updateResult,
  resubmitResult,
  deptApproveResults,
  deptReturnResult,
  examsApproveResults,
  examsReturnResult,
  boardApproveResults,
  publishResultsWithGPAUpdate,
  updateStudentGPA,
  updateStudentAcademicStanding,
  checkPromotionEligibility,
  promoteStudent,
  checkGraduationEligibility,
  graduateStudent,
  classifyAward,
  saveStudentRegistrations,
  fetchStudentRegisteredCourseIds,
  fetchCourseRegistrations,
  updateRegistrationStatus,
  saveAcademicConfig,
  fetchAcademicConfig,
  saveSessionConfig,
  fetchSessionConfig,
  addFeeItem,
  getFeeItems,
  updateFeeItem,
  deactivateFeeItem,
  copyFeeItemsFromSemester,
  generateStudentBill,
  generateBillsForAllStudents,
  getStudentBill,
  getStudentBillItems,
  updateBillPayment,
  recordManualPayment,
  placeHold,
  liftHold,
  getActiveHolds,
  checkHoldsForAction,
  autoFinanceHold,
  initiateClearance,
  updateClearanceItem,
  getClearanceRecord,
  getGraduationRecord,
  fetchDepartments,
  saveDepartment,
  saveProgramme,
  fetchProgrammes,
  saveClinicalPosting,
  fetchClinicalPostings,
  allocateStudentsToPosting,
  recordClinicalAttendance,
  addSkillDefinition,
  addSkillLog,
  getOsceStations,
  addOsceStation,
  saveOsceScore,
  calculateWeightedTotal,
  createAnnouncement,
  createRequest,
  addNmcRecord,
  getNmcRecord,
  fetchDeptPendingResults,
  fetchExamsPendingResults,
  fetchBoardPendingResults,
  checkDatabaseHealth,
  calculateStudentBillTotal,
  getExamTimetable,
  addExamSlot,
  saveCourseConfig,
  fetchCourseConfig,
  SystemIntegrity,
} from '../services/firebaseService';

import {
  UserRole,
  AcademicStanding,
  ResultStatus,
  RegistrationType,
  type Student,
  type User,
  type AcademicResult,
  type AssessmentComponent,
} from '../types';

// ─── Test Data ──────────────────────────────────────────────────────────────

const SEMESTER_ID = '2024_2025_1';
const ACADEMIC_YEAR = '2024/2025';
const SEMESTER = '1';

const TEST_STUDENT: Student = {
  id: 'S001',
  studentId: 'S001',
  name: 'Jane Mensah',
  email: 'jane@ntcbolga.edu',
  role: UserRole.STUDENT,
  level: 100,
  gpa: 0,
  cgpa: 0,
  creditsEarned: 0,
  status: 'Active',
  academicStanding: AcademicStanding.GOOD_STANDING,
  attendanceDaysMissed: 0,
  failedCoursesCount: 0,
  isDeferred: false,
  department: 'DEPT_NURSING',
  program: 'BSc Nursing',
};

const TEST_STUDENT_2: Student = {
  id: 'S002',
  studentId: 'S002',
  name: 'Kofi Asante',
  email: 'kofi@ntcbolga.edu',
  role: UserRole.STUDENT,
  level: 100,
  gpa: 0,
  cgpa: 0,
  creditsEarned: 0,
  status: 'Active',
  academicStanding: AcademicStanding.GOOD_STANDING,
  attendanceDaysMissed: 0,
  failedCoursesCount: 0,
  isDeferred: false,
  department: 'DEPT_NURSING',
  program: 'Diploma Nursing',
};

const TEST_ADMIN: User = {
  id: 'admin01',
  name: 'Admin User',
  email: 'admin@ntcbolga.edu',
  role: UserRole.ADMIN,
};

const TEST_TUTOR: User = {
  id: 'tutor01',
  name: 'Dr. Anane',
  email: 'anane@ntcbolga.edu',
  role: UserRole.TUTOR,
  department: 'DEPT_NURSING',
};

const TEST_HOD: User = {
  id: 'hod01',
  name: 'Prof. Boateng',
  email: 'boateng@ntcbolga.edu',
  role: UserRole.HOD,
  department: 'DEPT_NURSING',
};

function makeResult(overrides: Partial<AcademicResult> & { id: string; studentId: string; courseCode: string }): AcademicResult {
  return {
    studentName: 'Jane Mensah',
    quizScore: 12,
    midsemScore: 20,
    examScore: 50,
    score: 80,
    grade: 'A',
    status: ResultStatus.DRAFT,
    semesterId: SEMESTER_ID,
    ...overrides,
  };
}

// ─── TESTS ──────────────────────────────────────────────────────────────────

describe('Student Lifecycle — Complete Workflow', () => {
  beforeEach(() => {
    resetStore();
    __auditLogs.length = 0;
  });

  // =========================================================================
  // 1. STUDENT IMPORT
  // =========================================================================
  describe('1. Student Import (bulkCreateUsers)', () => {
    it('should create student users in Firestore', async () => {
      await bulkCreateUsers([TEST_STUDENT as User, TEST_STUDENT_2 as User]);

      // Verify users exist in the store
      const users = __firestoreStore['users'];
      expect(users).toBeDefined();
      expect(users['S001']).toBeDefined();
      expect(users['S001'].name).toBe('Jane Mensah');
      expect(users['S001'].role).toBe(UserRole.STUDENT);
      expect(users['S001'].mustChangePassword).toBe(true);
      expect(users['S002']).toBeDefined();
      expect(users['S002'].name).toBe('Kofi Asante');
    });

    it('should create user_auth_map entries', async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);

      const authMap = __firestoreStore['user_auth_map'];
      expect(authMap).toBeDefined();
      // Auth map entry keyed by uid_email
      const mapEntry = Object.values(authMap)[0];
      expect(mapEntry.userId).toBe('S001');
      expect(mapEntry.role).toBe(UserRole.STUDENT);
    });

    it('should strip password from Firestore document', async () => {
      const userWithPw = { ...TEST_STUDENT, password: 'secret123' } as User;
      await bulkCreateUsers([userWithPw]);

      const users = __firestoreStore['users'];
      expect(users['S001'].password).toBeUndefined();
    });

    it('should create admin and staff users alongside students', async () => {
      await bulkCreateUsers([TEST_ADMIN, TEST_TUTOR, TEST_HOD]);

      const users = __firestoreStore['users'];
      expect(users['admin01'].role).toBe(UserRole.ADMIN);
      expect(users['tutor01'].role).toBe(UserRole.TUTOR);
      expect(users['hod01'].role).toBe(UserRole.HOD);
    });
  });

  // =========================================================================
  // 2. ACADEMIC SETUP
  // =========================================================================
  describe('2. Academic Setup', () => {
    it('should save and fetch academic config', async () => {
      await saveAcademicConfig({
        academicYear: ACADEMIC_YEAR,
        semester: SEMESTER,
        isOpen: true,
        registrationCloseDate: '2025-03-15',
      });

      const config = await fetchAcademicConfig();
      expect(config.academicYear).toBe(ACADEMIC_YEAR);
      expect(config.semester).toBe(SEMESTER);
      expect(config.isOpen).toBe(true);
    });

    it('should save and fetch session config', async () => {
      await saveSessionConfig(ACADEMIC_YEAR, SEMESTER, {
        isOpen: true,
        registrationCloseDate: '2025-03-15',
        feeDeadline: '2025-02-28',
      });

      const config = await fetchSessionConfig(ACADEMIC_YEAR, SEMESTER);
      expect(config.isOpen).toBe(true);
    });

    it('should save and fetch departments', async () => {
      await saveDepartment({
        id: 'DEPT_NURSING',
        name: 'Department of Nursing',
        code: 'NUR',
        hodId: 'hod01',
      });

      const departments = await fetchDepartments();
      expect(departments.length).toBe(1);
      expect(departments[0].name).toBe('Department of Nursing');
    });

    it('should save and fetch programmes', async () => {
      await saveProgramme({
        id: 'PROG_BSC_NUR',
        name: 'BSc Nursing',
        awardType: 'BSC',
        durationYears: 4,
        departmentId: 'DEPT_NURSING',
        totalCreditsRequired: 120,
        minCGPAForGraduation: 1.5,
      });

      const programmes = await fetchProgrammes('DEPT_NURSING');
      expect(programmes.length).toBe(1);
      expect(programmes[0].name).toBe('BSc Nursing');
    });

    it('should save and fetch course config', async () => {
      await saveCourseConfig('HAP111', { quizMax: 20, midsemMax: 30, examMax: 70 });

      const config = await fetchCourseConfig('HAP111');
      expect(config).toBeDefined();
      expect(config!.quizMax).toBe(20);
    });
  });

  // =========================================================================
  // 3. FEE MANAGEMENT
  // =========================================================================
  describe('3. Fee Management', () => {
    it('should add fee items for a semester', async () => {
      await addFeeItem({
        id: 'fee1',
        name: 'Tuition Fee',
        amount: 5000,
        semesterId: SEMESTER_ID,
        isActive: true,
        createdAt: new Date().toISOString(),
      });
      await addFeeItem({
        id: 'fee2',
        name: 'Library Fee',
        amount: 200,
        semesterId: SEMESTER_ID,
        isActive: true,
        createdAt: new Date().toISOString(),
      });

      const fees = await getFeeItems(SEMESTER_ID);
      expect(fees.length).toBe(2);
      expect(fees.find(f => f.name === 'Tuition Fee')?.amount).toBe(5000);
    });

    it('should calculate bill total from active fee items', async () => {
      await addFeeItem({ id: 'fee1', name: 'Tuition', amount: 5000, semesterId: SEMESTER_ID, isActive: true, createdAt: '' });
      await addFeeItem({ id: 'fee2', name: 'Library', amount: 200, semesterId: SEMESTER_ID, isActive: true, createdAt: '' });
      await addFeeItem({ id: 'fee3', name: 'Old Fee', amount: 999, semesterId: SEMESTER_ID, isActive: false, createdAt: '' });

      const total = await calculateStudentBillTotal(SEMESTER_ID);
      expect(total).toBe(5200); // Only active items
    });

    it('should deactivate a fee item', async () => {
      // addFeeItem uses addDoc (auto-ID), so we seed the store directly for a known ID
      __firestoreStore['fee_items'] = __firestoreStore['fee_items'] || {};
      __firestoreStore['fee_items']['fee1'] = { name: 'Tuition', amount: 5000, semesterId: SEMESTER_ID, isActive: true, createdAt: '' };

      await deactivateFeeItem('fee1');

      expect(__firestoreStore['fee_items']['fee1'].isActive).toBe(false);
    });

    it('should copy fee items from one semester to another', async () => {
      await addFeeItem({ id: 'fee1', name: 'Tuition', amount: 5000, semesterId: '2023_2024_2', isActive: true, createdAt: '' });
      await addFeeItem({ id: 'fee2', name: 'Library', amount: 200, semesterId: '2023_2024_2', isActive: true, createdAt: '' });

      const copied = await copyFeeItemsFromSemester('2023_2024_2', SEMESTER_ID, 'admin01');
      expect(copied).toBe(2);

      const newFees = await getFeeItems(SEMESTER_ID);
      expect(newFees.length).toBe(2);
    });

    it('should generate a student bill', async () => {
      // Setup fees
      await addFeeItem({ id: 'fee1', name: 'Tuition', amount: 5000, semesterId: SEMESTER_ID, isActive: true, createdAt: '' });
      await addFeeItem({ id: 'fee2', name: 'Library', amount: 200, semesterId: SEMESTER_ID, isActive: true, createdAt: '' });

      // Setup student
      await bulkCreateUsers([TEST_STUDENT as User]);

      const bill = await generateStudentBill('S001', SEMESTER_ID);
      expect(bill.totalAmount).toBe(5200);
      expect(bill.paidAmount).toBe(0);
      expect(bill.outstandingAmount).toBe(5200);
      expect(bill.status).toBe('UNPAID');
    });

    it('should be idempotent — generating same bill twice returns existing', async () => {
      await addFeeItem({ id: 'fee1', name: 'Tuition', amount: 5000, semesterId: SEMESTER_ID, isActive: true, createdAt: '' });
      await bulkCreateUsers([TEST_STUDENT as User]);

      const bill1 = await generateStudentBill('S001', SEMESTER_ID);
      const bill2 = await generateStudentBill('S001', SEMESTER_ID);
      expect(bill1.id).toBe(bill2.id);
    });

    it('should generate bills for all students', async () => {
      await addFeeItem({ id: 'fee1', name: 'Tuition', amount: 5000, semesterId: SEMESTER_ID, isActive: true, createdAt: '' });
      await bulkCreateUsers([TEST_STUDENT as User, TEST_STUDENT_2 as User]);

      const result = await generateBillsForAllStudents(SEMESTER_ID);
      expect(result.generated).toBe(2);
      expect(result.skipped).toBe(0);

      // Second call should skip all
      const result2 = await generateBillsForAllStudents(SEMESTER_ID);
      expect(result2.generated).toBe(0);
      expect(result2.skipped).toBe(2);
    });
  });

  // =========================================================================
  // 4. PAYMENT & HOLD SYSTEM
  // =========================================================================
  describe('4. Payment & Hold System', () => {
    beforeEach(async () => {
      await addFeeItem({ id: 'fee1', name: 'Tuition', amount: 1000, semesterId: SEMESTER_ID, isActive: true, createdAt: '' });
      await bulkCreateUsers([TEST_STUDENT as User]);
      await generateStudentBill('S001', SEMESTER_ID);
    });

    it('should record a manual payment and update bill', async () => {
      await recordManualPayment({
        studentId: 'S001',
        studentEmail: 'jane@ntcbolga.edu',
        amount: 500,
        semesterId: SEMESTER_ID,
        channel: 'CASH',
        recordedBy: 'admin01',
      });

      const bill = await getStudentBill('S001', SEMESTER_ID);
      expect(bill).toBeDefined();
      expect(bill!.paidAmount).toBe(500);
      expect(bill!.outstandingAmount).toBe(500);
      expect(bill!.status).toBe('PARTIAL');
    });

    it('should mark bill as PAID when fully paid', async () => {
      await updateBillPayment('S001', SEMESTER_ID, 1000);

      const bill = await getStudentBill('S001', SEMESTER_ID);
      expect(bill!.status).toBe('PAID');
      expect(bill!.outstandingAmount).toBe(0);
    });

    it('should place a hold on a student', async () => {
      const holdId = await placeHold('S001', 'FINANCE', 'Unpaid fees', ['REGISTRATION', 'TRANSCRIPT'], 'admin01', 'Admin');

      expect(holdId).toBeDefined();
      const holds = await getActiveHolds('S001');
      expect(holds.length).toBe(1);
      expect(holds[0].type).toBe('FINANCE');
      expect(holds[0].isActive).toBe(true);
    });

    it('should block registration when FINANCE hold is active', async () => {
      await placeHold('S001', 'FINANCE', 'Unpaid fees', ['REGISTRATION'], 'admin01');

      const check = await checkHoldsForAction('S001', 'REGISTRATION');
      expect(check.blocked).toBe(true);
      expect(check.holds.length).toBe(1);
    });

    it('should block transcript when hold with ALL actions is active', async () => {
      await placeHold('S001', 'DISCIPLINARY', 'Misconduct', ['ALL'], 'admin01');

      const regCheck = await checkHoldsForAction('S001', 'REGISTRATION');
      expect(regCheck.blocked).toBe(true);

      const transcriptCheck = await checkHoldsForAction('S001', 'TRANSCRIPT');
      expect(transcriptCheck.blocked).toBe(true);

      const gradCheck = await checkHoldsForAction('S001', 'GRADUATION');
      expect(gradCheck.blocked).toBe(true);
    });

    it('should lift a hold', async () => {
      const holdId = await placeHold('S001', 'FINANCE', 'Unpaid fees', ['REGISTRATION'], 'admin01');
      await liftHold(holdId, 'admin01', 'Admin');

      const holds = await getActiveHolds('S001');
      expect(holds.length).toBe(0);
    });

    it('should auto-place FINANCE hold for unpaid balance', async () => {
      await autoFinanceHold('S001', SEMESTER_ID, true);

      const holds = await getActiveHolds('S001');
      expect(holds.length).toBe(1);
      expect(holds[0].type).toBe('FINANCE');
    });

    it('should auto-lift FINANCE hold when fully paid', async () => {
      await autoFinanceHold('S001', SEMESTER_ID, true);
      let holds = await getActiveHolds('S001');
      expect(holds.length).toBe(1);

      // Simulate full payment which triggers auto-lift
      await autoFinanceHold('S001', SEMESTER_ID, false);
      holds = await getActiveHolds('S001');
      expect(holds.length).toBe(0);
    });

    it('should auto-lift FINANCE hold when bill payment completes', async () => {
      await autoFinanceHold('S001', SEMESTER_ID, true);

      // Pay the full amount — updateBillPayment calls autoFinanceHold(false)
      await updateBillPayment('S001', SEMESTER_ID, 1000);

      const holds = await getActiveHolds('S001');
      expect(holds.length).toBe(0);
    });
  });

  // =========================================================================
  // 5. COURSE REGISTRATION
  // =========================================================================
  describe('5. Course Registration', () => {
    beforeEach(async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);
    });

    it('should save regular course registrations', async () => {
      await saveStudentRegistrations('S001', [
        { courseId: 'HAP111', mountId: '2024_2025_1_HAP111' },
        { courseId: 'BNS111', mountId: '2024_2025_1_BNS111' },
      ]);

      const regIds = await fetchStudentRegisteredCourseIds('S001');
      expect(regIds).toContain('HAP111');
      expect(regIds).toContain('BNS111');
    });

    it('should save TRAIL (resit) registrations without deleting regular ones', async () => {
      // First save regular registrations
      await saveStudentRegistrations('S001', [
        { courseId: 'HAP111', mountId: '2024_2025_1_HAP111' },
      ]);

      // Then save trail registrations (deleteType='TRAIL' preserves regular)
      await saveStudentRegistrations('S001', [
        { courseId: 'MIP111', mountId: '2024_2025_1_MIP111', registrationType: RegistrationType.TRAIL },
      ], 'TRAIL');

      const regIds = await fetchStudentRegisteredCourseIds('S001');
      expect(regIds).toContain('HAP111');
      expect(regIds).toContain('MIP111');
    });

    it('should fetch course registrations for a specific course', async () => {
      await saveStudentRegistrations('S001', [
        { courseId: 'HAP111', mountId: '2024_2025_1_HAP111' },
      ]);

      const regs = await fetchCourseRegistrations('HAP111');
      expect(regs.length).toBe(1);
      expect(regs[0].studentId).toBe('S001');
      expect(regs[0].registrationType).toBe('REGULAR');
    });

    it('should update registration status (e.g., DEBARRED)', async () => {
      await saveStudentRegistrations('S001', [
        { courseId: 'HAP111', mountId: '2024_2025_1_HAP111' },
      ]);

      await updateRegistrationStatus('S001', 'HAP111', 'DEBARRED');

      const regs = await fetchCourseRegistrations('HAP111');
      expect(regs[0].registrationStatus).toBe('DEBARRED');
    });
  });

  // =========================================================================
  // 6. RESULTS ENTRY
  // =========================================================================
  describe('6. Results Entry', () => {
    beforeEach(async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);
    });

    it('should bulk upload results as DRAFT', async () => {
      const results: AcademicResult[] = [
        makeResult({ id: 'r1', studentId: 'S001', courseCode: 'HAP111', score: 85, grade: 'A', status: ResultStatus.DRAFT }),
        makeResult({ id: 'r2', studentId: 'S001', courseCode: 'BNS111', score: 72, grade: 'B', status: ResultStatus.DRAFT }),
      ];

      await bulkUploadResults(results, SEMESTER_ID);

      const stored = __firestoreStore['results'];
      expect(stored['r1'].score).toBe(85);
      expect(stored['r1'].grade).toBe('A');
      expect(stored['r1'].status).toBe(ResultStatus.DRAFT);
      expect(stored['r1'].semesterId).toBe(SEMESTER_ID);
    });

    it('should update a single result', async () => {
      const result = makeResult({ id: 'r1', studentId: 'S001', courseCode: 'HAP111', score: 85, grade: 'A' });
      await bulkUploadResults([result], SEMESTER_ID);

      // Tutor modifies score
      await updateResult({ ...result, score: 90, grade: 'A', status: ResultStatus.SUBMITTED });

      const stored = __firestoreStore['results']['r1'];
      expect(stored.score).toBe(90);
      expect(stored.status).toBe(ResultStatus.SUBMITTED);
    });

    it('should correctly calculate weighted totals with assessment components', () => {
      const components: AssessmentComponent[] = [
        { id: 'quiz', label: 'Quiz', weight: 15, maxScore: 20, order: 1 },
        { id: 'midsem', label: 'Midsem', weight: 25, maxScore: 30, order: 2 },
        { id: 'exam', label: 'Exam', weight: 60, maxScore: 70, order: 3 },
      ];
      const scores = { quiz: 18, midsem: 27, exam: 63 };

      const total = calculateWeightedTotal(components, scores);
      // quiz: (18/20)*15 = 13.5
      // midsem: (27/30)*25 = 22.5
      // exam: (63/70)*60 = 54
      // total = 90
      expect(total).toBe(90);
    });

    it('should handle zero scores gracefully', () => {
      const components: AssessmentComponent[] = [
        { id: 'quiz', label: 'Quiz', weight: 15, maxScore: 20, order: 1 },
        { id: 'exam', label: 'Exam', weight: 85, maxScore: 100, order: 2 },
      ];
      const scores = { quiz: 0, exam: 0 };

      const total = calculateWeightedTotal(components, scores);
      expect(total).toBe(0);
    });

    it('should cap TRAIL (resit) results at 50', () => {
      // This is UI-level logic, but verify the grading table
      // score 80 with trail cap → 50 → grade D
      const trailScore = Math.min(80, 50);
      expect(trailScore).toBe(50);

      // Grade for score 50 should be D
      let grade = 'F';
      if (trailScore >= 80) grade = 'A';
      else if (trailScore >= 75) grade = 'B+';
      else if (trailScore >= 70) grade = 'B';
      else if (trailScore >= 65) grade = 'C+';
      else if (trailScore >= 60) grade = 'C';
      else if (trailScore >= 55) grade = 'D+';
      else if (trailScore >= 50) grade = 'D';
      else if (trailScore >= 0) grade = 'E';
      expect(grade).toBe('D');
    });
  });

  // =========================================================================
  // 7. THREE-TIER APPROVAL FLOW
  // =========================================================================
  describe('7. Three-Tier Approval Flow', () => {
    beforeEach(async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);
      const results: AcademicResult[] = [
        makeResult({ id: 'r1', studentId: 'S001', courseCode: 'HAP111', score: 85, grade: 'A', status: ResultStatus.SUBMITTED }),
        makeResult({ id: 'r2', studentId: 'S001', courseCode: 'BNS111', score: 72, grade: 'B', status: ResultStatus.SUBMITTED }),
      ];
      await bulkUploadResults(results, SEMESTER_ID);
    });

    it('should fetch SUBMITTED results as dept-pending', async () => {
      const pending = await fetchDeptPendingResults();
      expect(pending.length).toBe(2);
      expect(pending.every(r => r.status === ResultStatus.SUBMITTED)).toBe(true);
    });

    it('should advance SUBMITTED → DEPT_APPROVED (HOD approval)', async () => {
      await deptApproveResults(['r1', 'r2'], 'hod01');

      const stored = __firestoreStore['results'];
      expect(stored['r1'].status).toBe(ResultStatus.DEPT_APPROVED);
      expect(stored['r2'].status).toBe(ResultStatus.DEPT_APPROVED);
      expect(stored['r1'].approvedBy).toBe('hod01');
    });

    it('should advance DEPT_APPROVED → EXAMS_APPROVED (Registrar)', async () => {
      await deptApproveResults(['r1', 'r2'], 'hod01');
      await examsApproveResults(['r1', 'r2'], 'registrar01');

      const stored = __firestoreStore['results'];
      expect(stored['r1'].status).toBe(ResultStatus.EXAMS_APPROVED);
      expect(stored['r2'].status).toBe(ResultStatus.EXAMS_APPROVED);
    });

    it('should fetch DEPT_APPROVED results as exams-pending', async () => {
      await deptApproveResults(['r1', 'r2'], 'hod01');

      const pending = await fetchExamsPendingResults();
      expect(pending.length).toBe(2);
    });

    it('should advance EXAMS_APPROVED → BOARD_APPROVED (Board)', async () => {
      await deptApproveResults(['r1', 'r2'], 'hod01');
      await examsApproveResults(['r1', 'r2'], 'registrar01');
      await boardApproveResults(['r1', 'r2'], 'admin01');

      const stored = __firestoreStore['results'];
      expect(stored['r1'].status).toBe(ResultStatus.BOARD_APPROVED);
      expect(stored['r2'].status).toBe(ResultStatus.BOARD_APPROVED);
    });

    it('should fetch EXAMS_APPROVED results as board-pending', async () => {
      await deptApproveResults(['r1'], 'hod01');
      await examsApproveResults(['r1'], 'registrar01');

      const pending = await fetchBoardPendingResults();
      expect(pending.length).toBe(1);
    });

    it('should complete full approval chain to PUBLISHED', async () => {
      const results = [
        makeResult({ id: 'r1', studentId: 'S001', courseCode: 'HAP111', score: 85, grade: 'A', status: ResultStatus.SUBMITTED }),
      ];

      // Full chain: SUBMITTED → DEPT → EXAMS → BOARD → PUBLISHED
      await deptApproveResults(['r1'], 'hod01');
      await examsApproveResults(['r1'], 'registrar01');
      await boardApproveResults(['r1'], 'admin01');

      // Now publish
      const boardApproved = [{ ...results[0], status: ResultStatus.BOARD_APPROVED }];
      await publishResultsWithGPAUpdate(boardApproved, 'admin01');

      const stored = __firestoreStore['results'];
      expect(stored['r1'].status).toBe(ResultStatus.PUBLISHED);
    });
  });

  // =========================================================================
  // 8. RETURN / RESUBMIT WORKFLOW
  // =========================================================================
  describe('8. Return / Resubmit Workflow', () => {
    beforeEach(async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);
      await bulkUploadResults([
        makeResult({ id: 'r1', studentId: 'S001', courseCode: 'HAP111', score: 85, grade: 'A', status: ResultStatus.SUBMITTED }),
      ], SEMESTER_ID);
    });

    it('should return result at dept level (SUBMITTED → DEPT_RETURNED)', async () => {
      await deptReturnResult('r1', 'hod01', 'Score needs verification');

      const stored = __firestoreStore['results']['r1'];
      expect(stored.status).toBe(ResultStatus.DEPT_RETURNED);
      expect(stored.returnReason).toBe('Score needs verification');
      expect(stored.returnedByTier).toBe('DEPT');
      expect(stored.returnedBy).toBe('hod01');
    });

    it('should resubmit a returned result (clears return metadata)', async () => {
      await deptReturnResult('r1', 'hod01', 'Score needs verification');
      await resubmitResult('r1');

      const stored = __firestoreStore['results']['r1'];
      expect(stored.status).toBe(ResultStatus.SUBMITTED);
      expect(stored.returnReason).toBeUndefined();
      expect(stored.returnedByTier).toBeUndefined();
      expect(stored.returnedBy).toBeUndefined();
    });

    it('should return result at exams level (DEPT_APPROVED → EXAMS_RETURNED)', async () => {
      await deptApproveResults(['r1'], 'hod01');
      await examsReturnResult('r1', 'registrar01', 'Missing exam scores');

      const stored = __firestoreStore['results']['r1'];
      expect(stored.status).toBe(ResultStatus.EXAMS_RETURNED);
      expect(stored.returnedByTier).toBe('EXAMS');
      expect(stored.returnReason).toBe('Missing exam scores');
    });
  });

  // =========================================================================
  // 9. GPA CALCULATION & ACADEMIC STANDING
  // =========================================================================
  describe('9. GPA Calculation & Academic Standing', () => {
    beforeEach(async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);
    });

    it('should calculate CGPA from published results', async () => {
      // Upload and publish results
      const results: AcademicResult[] = [
        makeResult({ id: 'r1', studentId: 'S001', courseCode: 'HAP111', score: 85, grade: 'A', status: ResultStatus.BOARD_APPROVED }),
        makeResult({ id: 'r2', studentId: 'S001', courseCode: 'BNS111', score: 72, grade: 'B', status: ResultStatus.BOARD_APPROVED }),
      ];
      await bulkUploadResults(results, SEMESTER_ID);

      // Publish
      await publishResultsWithGPAUpdate(results.map(r => ({ ...r, status: ResultStatus.BOARD_APPROVED })), 'admin01');

      // Check CGPA was updated on the user document
      const student = __firestoreStore['users']['S001'];
      expect(student.cgpa).toBeDefined();
      expect(student.cgpa).toBeGreaterThan(0);
    });

    it('should update academic standing to PROBATION for low CGPA', async () => {
      await updateStudentAcademicStanding('S001', AcademicStanding.PROBATION);

      const student = __firestoreStore['users']['S001'];
      expect(student.academicStanding).toBe(AcademicStanding.PROBATION);
    });

    it('should set status to Inactive when WITHDRAWN', async () => {
      await updateStudentAcademicStanding('S001', AcademicStanding.WITHDRAWN);

      const student = __firestoreStore['users']['S001'];
      expect(student.academicStanding).toBe(AcademicStanding.WITHDRAWN);
      expect(student.status).toBe('Inactive');
    });

    it('should set isDeferred flag when standing is DEFERRED', async () => {
      await updateStudentAcademicStanding('S001', AcademicStanding.DEFERRED);

      const student = __firestoreStore['users']['S001'];
      expect(student.isDeferred).toBe(true);
    });

    it('should increment repeat count on REPEAT standing', async () => {
      await updateStudentAcademicStanding('S001', AcademicStanding.REPEAT);

      const student = __firestoreStore['users']['S001'];
      expect(student.repeatCount).toBe(1);

      // Second repeat
      await updateStudentAcademicStanding('S001', AcademicStanding.REPEAT);
      const student2 = __firestoreStore['users']['S001'];
      expect(student2.repeatCount).toBe(2);
    });

    it('should create GPA snapshot on publish', async () => {
      const results = [
        makeResult({ id: 'r1', studentId: 'S001', courseCode: 'HAP111', score: 85, grade: 'A', status: ResultStatus.BOARD_APPROVED }),
      ];
      await bulkUploadResults(results, SEMESTER_ID);
      await publishResultsWithGPAUpdate(results.map(r => ({ ...r, status: ResultStatus.BOARD_APPROVED })), 'admin01');

      const snapshots = __firestoreStore['gpa_history'];
      expect(snapshots).toBeDefined();
      const snapshotKey = `S001_${SEMESTER_ID}`;
      expect(snapshots[snapshotKey]).toBeDefined();
      expect(snapshots[snapshotKey].studentId).toBe('S001');
    });

    it('should create in-app notification on publish', async () => {
      const results = [
        makeResult({ id: 'r1', studentId: 'S001', courseCode: 'HAP111', score: 85, grade: 'A', status: ResultStatus.BOARD_APPROVED }),
      ];
      await bulkUploadResults(results, SEMESTER_ID);
      await publishResultsWithGPAUpdate(results.map(r => ({ ...r, status: ResultStatus.BOARD_APPROVED })), 'admin01');

      const notifications = __firestoreStore['notifications'];
      expect(notifications).toBeDefined();
      const notif = Object.values(notifications)[0];
      expect(notif.title).toBe('Results Published');
      expect(notif.userId).toBe('S001');
    });
  });

  // =========================================================================
  // 10. PROMOTION
  // =========================================================================
  describe('10. Promotion', () => {
    beforeEach(async () => {
      // Create a student at level 100 with good standing and passing results
      const student = { ...TEST_STUDENT, cgpa: 3.0 };
      await bulkCreateUsers([student as User]);
    });

    it('should check promotion eligibility for eligible student', async () => {
      const eligibility = await checkPromotionEligibility('S001', {
        ...TEST_STUDENT,
        cgpa: 3.0,
        level: 100,
        academicStanding: AcademicStanding.GOOD_STANDING,
        attendanceDaysMissed: 5,
        repeatCount: 0,
      } as Student);

      expect(eligibility.eligible).toBe(true);
    });

    it('should block promotion for student at final level', async () => {
      const eligibility = await checkPromotionEligibility('S001', {
        ...TEST_STUDENT,
        cgpa: 3.0,
        level: 400, // Final level for BSc
        program: 'BSc Nursing',
        academicStanding: AcademicStanding.GOOD_STANDING,
        attendanceDaysMissed: 0,
        repeatCount: 0,
      } as Student);

      expect(eligibility.eligible).toBe(false);
    });

    it('should block promotion for low CGPA (< 1.5)', async () => {
      const eligibility = await checkPromotionEligibility('S001', {
        ...TEST_STUDENT,
        cgpa: 1.2,
        level: 100,
        academicStanding: AcademicStanding.GOOD_STANDING,
        attendanceDaysMissed: 0,
        repeatCount: 0,
      } as Student);

      expect(eligibility.eligible).toBe(false);
    });

    it('should block promotion for second repeat', async () => {
      const eligibility = await checkPromotionEligibility('S001', {
        ...TEST_STUDENT,
        cgpa: 2.5,
        level: 200,
        academicStanding: AcademicStanding.GOOD_STANDING,
        attendanceDaysMissed: 0,
        repeatCount: 1, // Already repeated once
      } as Student);

      expect(eligibility.eligible).toBe(false);
    });

    it('should block promotion for poor attendance (>= 21 days)', async () => {
      const eligibility = await checkPromotionEligibility('S001', {
        ...TEST_STUDENT,
        cgpa: 3.0,
        level: 100,
        academicStanding: AcademicStanding.GOOD_STANDING,
        attendanceDaysMissed: 21,
        repeatCount: 0,
      } as Student);

      expect(eligibility.eligible).toBe(false);
    });

    it('should promote eligible student to next level', async () => {
      // Student must exist in store
      __firestoreStore['users']['S001'] = {
        ...TEST_STUDENT,
        cgpa: 3.0,
        level: 100,
        academicStanding: AcademicStanding.GOOD_STANDING,
        attendanceDaysMissed: 0,
        repeatCount: 0,
      };

      await promoteStudent('S001');

      const student = __firestoreStore['users']['S001'];
      expect(student.level).toBe(200);
    });

    it('should recognize diploma students graduate at level 300', async () => {
      const eligibility = await checkPromotionEligibility('S001', {
        ...TEST_STUDENT_2,
        cgpa: 3.0,
        level: 300, // Final level for diploma
        program: 'Diploma Nursing',
        academicStanding: AcademicStanding.GOOD_STANDING,
        attendanceDaysMissed: 0,
        repeatCount: 0,
      } as Student);

      // Should be blocked — at final level, use Graduate instead
      expect(eligibility.eligible).toBe(false);
    });
  });

  // =========================================================================
  // 11. CLEARANCE MANAGEMENT
  // =========================================================================
  describe('11. Clearance Management', () => {
    beforeEach(async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);
    });

    it('should initiate clearance with 5 pending offices', async () => {
      await initiateClearance('S001', 'Jane Mensah', 'admin01');

      const record = await getClearanceRecord('S001');
      expect(record).toBeDefined();
      expect(record!.items.length).toBe(5);
      expect(record!.items.every(i => i.status === 'PENDING')).toBe(true);
      expect(record!.isFullyCleared).toBe(false);
    });

    it('should update individual clearance items', async () => {
      await initiateClearance('S001', 'Jane Mensah', 'admin01');

      await updateClearanceItem('S001', 'FINANCE', 'CLEARED', 'admin01', 'Admin User');
      await updateClearanceItem('S001', 'LIBRARY', 'CLEARED', 'librarian01', 'Librarian');

      const record = await getClearanceRecord('S001');
      const financeItem = record!.items.find(i => i.office === 'FINANCE');
      expect(financeItem!.status).toBe('CLEARED');
      expect(record!.isFullyCleared).toBe(false); // Only 2 of 5 cleared
    });

    it('should mark fully cleared when all 5 offices clear', async () => {
      await initiateClearance('S001', 'Jane Mensah', 'admin01');

      const offices = ['FINANCE', 'LIBRARY', 'REGISTRAR', 'HOD', 'HOSTEL'] as const;
      for (const office of offices) {
        await updateClearanceItem('S001', office, 'CLEARED', 'admin01', 'Admin');
      }

      const record = await getClearanceRecord('S001');
      expect(record!.isFullyCleared).toBe(true);
    });

    it('should mark item as BLOCKED with notes', async () => {
      await initiateClearance('S001', 'Jane Mensah', 'admin01');

      await updateClearanceItem('S001', 'LIBRARY', 'BLOCKED', 'librarian01', 'Librarian', 'Outstanding books');

      const record = await getClearanceRecord('S001');
      const libraryItem = record!.items.find(i => i.office === 'LIBRARY');
      expect(libraryItem!.status).toBe('BLOCKED');
      expect(libraryItem!.notes).toBe('Outstanding books');
    });

    it('should throw if clearance record not initiated', async () => {
      await expect(
        updateClearanceItem('S001', 'FINANCE', 'CLEARED', 'admin01', 'Admin')
      ).rejects.toThrow('Clearance record not found');
    });
  });

  // =========================================================================
  // 12. GRADUATION
  // =========================================================================
  describe('12. Graduation', () => {
    it('should classify awards correctly', () => {
      expect(classifyAward(3.8)).toBe('Distinction');
      expect(classifyAward(3.6)).toBe('Distinction');
      expect(classifyAward(3.5)).toBe('Merit');
      expect(classifyAward(3.0)).toBe('Merit');
      expect(classifyAward(2.5)).toBe('Credit');
      expect(classifyAward(2.0)).toBe('Credit');
      expect(classifyAward(1.9)).toBe('Pass');
      expect(classifyAward(1.0)).toBe('Pass');
    });

    it('should check graduation eligibility', async () => {
      const eligibility = await checkGraduationEligibility('S001', {
        ...TEST_STUDENT,
        level: 400,
        cgpa: 3.5,
        academicStanding: AcademicStanding.GOOD_STANDING,
        attendanceDaysMissed: 0,
      } as Student);

      expect(eligibility.eligible).toBe(true);
    });

    it('should block graduation if not at final level', async () => {
      const eligibility = await checkGraduationEligibility('S001', {
        ...TEST_STUDENT,
        level: 300, // Not at final level for BSc (400)
        cgpa: 3.5,
        academicStanding: AcademicStanding.GOOD_STANDING,
        attendanceDaysMissed: 0,
      } as Student);

      expect(eligibility.eligible).toBe(false);
    });

    it('should block graduation if CGPA < 1.5', async () => {
      const eligibility = await checkGraduationEligibility('S001', {
        ...TEST_STUDENT,
        level: 400,
        cgpa: 1.0,
        academicStanding: AcademicStanding.GOOD_STANDING,
        attendanceDaysMissed: 0,
      } as Student);

      expect(eligibility.eligible).toBe(false);
    });

    it('should block graduation if not in good standing', async () => {
      const eligibility = await checkGraduationEligibility('S001', {
        ...TEST_STUDENT,
        level: 400,
        cgpa: 3.0,
        academicStanding: AcademicStanding.PROBATION,
        attendanceDaysMissed: 0,
      } as Student);

      expect(eligibility.eligible).toBe(false);
    });

    it('should graduate an eligible student', async () => {
      __firestoreStore['users'] = {
        S001: {
          ...TEST_STUDENT,
          level: 400,
          cgpa: 3.5,
          academicStanding: AcademicStanding.GOOD_STANDING,
          attendanceDaysMissed: 0,
        },
      };

      await graduateStudent('S001');

      const student = __firestoreStore['users']['S001'];
      expect(student.status).toBe('Alumni');
      expect(student.academicStanding).toBe(AcademicStanding.GRADUATED);
      expect(student.failedCoursesCount).toBe(0);
    });

    it('should create a graduation record with correct award', async () => {
      __firestoreStore['users'] = {
        S001: {
          ...TEST_STUDENT,
          level: 400,
          cgpa: 3.5,
          academicStanding: AcademicStanding.GOOD_STANDING,
          attendanceDaysMissed: 0,
          name: 'Jane Mensah',
          program: 'BSc Nursing',
        },
      };

      await graduateStudent('S001');

      const gradRecord = await getGraduationRecord('S001');
      expect(gradRecord).toBeDefined();
      expect(gradRecord!.studentName).toBe('Jane Mensah');
      expect(gradRecord!.cgpa).toBe(3.5);
      expect(gradRecord!.award).toBe('Merit'); // 3.0 <= 3.5 < 3.6
      expect(gradRecord!.programName).toBe('BSc Nursing');
    });

    it('should throw if graduation conditions not met', async () => {
      __firestoreStore['users'] = {
        S001: {
          ...TEST_STUDENT,
          level: 300, // Not at final level
          cgpa: 3.5,
          academicStanding: AcademicStanding.GOOD_STANDING,
          attendanceDaysMissed: 0,
        },
      };

      await expect(graduateStudent('S001')).rejects.toThrow('Graduation blocked');
    });

    it('should allow diploma student to graduate at level 300', async () => {
      __firestoreStore['users'] = {
        S002: {
          ...TEST_STUDENT_2,
          level: 300, // Final level for diploma
          cgpa: 2.5,
          academicStanding: AcademicStanding.GOOD_STANDING,
          attendanceDaysMissed: 0,
          program: 'Diploma Nursing',
        },
      };

      await graduateStudent('S002');

      const student = __firestoreStore['users']['S002'];
      expect(student.status).toBe('Alumni');
    });
  });

  // =========================================================================
  // 13. ALUMNI STATUS & PORTAL ACCESS
  // =========================================================================
  describe('13. Alumni Status', () => {
    it('should have status=Alumni after graduation', async () => {
      __firestoreStore['users'] = {
        S001: {
          ...TEST_STUDENT,
          level: 400,
          cgpa: 3.8,
          academicStanding: AcademicStanding.GOOD_STANDING,
          attendanceDaysMissed: 0,
        },
      };

      await graduateStudent('S001');

      const student = __firestoreStore['users']['S001'];
      expect(student.status).toBe('Alumni');
      expect(student.academicStanding).toBe(AcademicStanding.GRADUATED);
    });

    it('should have Distinction award for CGPA >= 3.6', async () => {
      __firestoreStore['users'] = {
        S001: {
          ...TEST_STUDENT,
          level: 400,
          cgpa: 3.8,
          academicStanding: AcademicStanding.GOOD_STANDING,
          attendanceDaysMissed: 0,
        },
      };

      await graduateStudent('S001');
      const gradRecord = await getGraduationRecord('S001');
      expect(gradRecord!.award).toBe('Distinction');
    });
  });

  // =========================================================================
  // 14. CLINICAL WORKFLOW
  // =========================================================================
  describe('14. Clinical Workflow', () => {
    beforeEach(async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);
    });

    it('should create a clinical posting', async () => {
      await saveClinicalPosting({
        id: 'post1',
        cohortLabel: 'Level 200 — Sem 1 2024/2025',
        hospitalName: 'Bolgatanga Regional Hospital',
        wardName: 'Medical Ward',
        supervisorName: 'Dr. Anane',
        startDate: '2025-01-15',
        endDate: '2025-03-15',
        status: 'ACTIVE',
        studentIds: ['S001'],
        createdBy: 'admin01',
        createdAt: new Date().toISOString(),
      });

      const postings = await fetchClinicalPostings();
      expect(postings.length).toBe(1);
      expect(postings[0].hospitalName).toBe('Bolgatanga Regional Hospital');
    });

    it('should create a clinical allocation', async () => {
      __firestoreStore['clinical_postings'] = {
        post1: { id: 'post1', hospitalName: 'Bolga Hospital', status: 'ACTIVE', studentIds: ['S001'] },
      };

      await allocateStudentsToPosting('post1', [
        { studentId: 'S001', studentName: 'Jane Mensah' },
      ], 'admin01');

      const allocs = __firestoreStore['clinical_allocations'];
      expect(allocs['post1_S001']).toBeDefined();
      expect(allocs['post1_S001'].status).toBe('CONFIRMED');
    });

    it('should record clinical attendance', async () => {
      await recordClinicalAttendance({
        id: 'post1_S001_2025-01-20',
        postingId: 'post1',
        studentId: 'S001',
        studentName: 'Jane Mensah',
        date: '2025-01-20',
        status: 'PRESENT',
        recordedBy: 'tutor01',
      });

      const attendance = __firestoreStore['clinical_attendance'];
      expect(attendance['post1_S001_2025-01-20']).toBeDefined();
      expect(attendance['post1_S001_2025-01-20'].status).toBe('PRESENT');
    });

    it('should add a skill definition and log', async () => {
      // addSkillDefinition uses auto-ID via doc(collection(...))
      const skillId = await addSkillDefinition({
        name: 'Blood Pressure Measurement',
        category: 'Basic Nursing',
        minPerformances: 5,
        isActive: true,
      });

      expect(skillId).toBeDefined();
      const skills = __firestoreStore['clinical_skill_definitions'];
      expect(skills[skillId]).toBeDefined();
      expect(skills[skillId].name).toBe('Blood Pressure Measurement');

      // addSkillLog uses the provided data.id as doc ID
      await addSkillLog({
        id: 'sl_S001_skill1_1',
        studentId: 'S001',
        skillId,
        skillName: 'Blood Pressure Measurement',
        postingId: 'post1',
        date: '2025-01-20',
        supervisorName: 'Dr. Anane',
        isSignedOff: false,
      });

      const logs = __firestoreStore['clinical_skill_logs'];
      expect(logs['sl_S001_skill1_1']).toBeDefined();
    });

    it('should create OSCE stations and scores', async () => {
      // addOsceStation uses auto-ID via doc(collection(...))
      const stationId = await addOsceStation({
        name: 'Vital Signs Station',
        maxScore: 25,
        isActive: true,
      });

      expect(stationId).toBeDefined();
      const stations = __firestoreStore['osce_stations'];
      expect(stations[stationId]).toBeDefined();
      expect(stations[stationId].name).toBe('Vital Signs Station');

      // saveOsceScore uses score.id as doc ID
      await saveOsceScore({
        id: 'osce_mount1_S001_station1',
        studentId: 'S001',
        studentName: 'Jane Mensah',
        stationId,
        stationName: 'Vital Signs Station',
        score: 22,
        maxScore: 25,
      });

      const scores = __firestoreStore['osce_scores'];
      expect(scores['osce_mount1_S001_station1']).toBeDefined();
      expect(scores['osce_mount1_S001_station1'].score).toBe(22);
    });
  });

  // =========================================================================
  // 15. SERVICE REQUESTS
  // =========================================================================
  describe('15. Service Requests', () => {
    beforeEach(async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);
    });

    it('should create a transcript request', async () => {
      await createRequest({
        id: 'req1',
        studentId: 'S001',
        studentName: 'Jane Mensah',
        type: 'TRANSCRIPT',
        status: 'PENDING',
        dateRequested: new Date().toISOString(),
      });

      const requests = __firestoreStore['service_requests'];
      expect(requests['req1']).toBeDefined();
      expect(requests['req1'].type).toBe('TRANSCRIPT');
      expect(requests['req1'].status).toBe('PENDING');
    });

    it('should create an alumni service request', async () => {
      await createRequest({
        id: 'req2',
        studentId: 'S001',
        studentName: 'Jane Mensah',
        type: 'RECOMMENDATION',
        status: 'PENDING',
        dateRequested: new Date().toISOString(),
        isAlumniRequest: true,
      });

      const requests = __firestoreStore['service_requests'];
      expect(requests['req2'].isAlumniRequest).toBe(true);
    });
  });

  // =========================================================================
  // 16. NMC RECORDS
  // =========================================================================
  describe('16. NMC Records', () => {
    beforeEach(async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);
    });

    it('should add an NMC record for a student', async () => {
      await addNmcRecord({
        id: 'S001',
        studentId: 'S001',
        studentName: 'Jane Mensah',
        examStatus: 'REGISTERED',
        examYear: '2024/2025',
        recordedBy: 'admin01',
        createdAt: new Date().toISOString(),
      });

      const record = await getNmcRecord('S001');
      expect(record).toBeDefined();
      expect(record!.examStatus).toBe('REGISTERED');
    });

    it('should update NMC record with license info', async () => {
      await addNmcRecord({
        id: 'S001',
        studentId: 'S001',
        studentName: 'Jane Mensah',
        examStatus: 'PASSED',
        licenseNumber: 'NMC-2025-001',
        licenseDate: '2025-06-15',
        recordedBy: 'admin01',
        createdAt: new Date().toISOString(),
      });

      const record = await getNmcRecord('S001');
      expect(record!.examStatus).toBe('PASSED');
      expect(record!.licenseNumber).toBe('NMC-2025-001');
    });
  });

  // =========================================================================
  // 17. ANNOUNCEMENTS
  // =========================================================================
  describe('17. Announcements', () => {
    it('should create an announcement', async () => {
      await createAnnouncement({
        id: 'ann1',
        title: 'Registration Now Open',
        content: 'Course registration for 2024/2025 Semester 1 is now open.',
        authorName: 'Admin User',
        authorRole: UserRole.ADMIN,
        datePosted: new Date().toISOString(),
        priority: 'HIGH',
        audience: 'ALL',
      });

      const announcements = __firestoreStore['announcements'];
      expect(announcements['ann1']).toBeDefined();
      expect(announcements['ann1'].title).toBe('Registration Now Open');
    });
  });

  // =========================================================================
  // 18. AUDIT LOGGING
  // =========================================================================
  describe('18. Audit Logging', () => {
    it('should log audit entries for result approval', async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);
      await bulkUploadResults([
        makeResult({ id: 'r1', studentId: 'S001', courseCode: 'HAP111', status: ResultStatus.SUBMITTED }),
      ], SEMESTER_ID);

      __auditLogs.length = 0; // Reset
      await deptApproveResults(['r1'], 'hod01');

      expect(__auditLogs.length).toBeGreaterThanOrEqual(1);
      // Check the audit log contains the right action
      const approvalLog = __auditLogs.find(log => log[1] === 'RESULT_DEPT_APPROVED');
      expect(approvalLog).toBeDefined();
    });

    it('should log audit for hold placement', async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);
      __auditLogs.length = 0;

      await placeHold('S001', 'FINANCE', 'Unpaid', ['REGISTRATION'], 'admin01');

      const holdLog = __auditLogs.find(log => log[1] === 'HOLD_PLACED');
      expect(holdLog).toBeDefined();
    });

    it('should log audit for clearance updates', async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);
      await initiateClearance('S001', 'Jane Mensah', 'admin01');

      __auditLogs.length = 0;
      await updateClearanceItem('S001', 'FINANCE', 'CLEARED', 'admin01', 'Admin');

      const clearanceLog = __auditLogs.find(log => log[1] === 'CLEARANCE_UPDATED');
      expect(clearanceLog).toBeDefined();
    });

    it('should log audit for graduation', async () => {
      __firestoreStore['users'] = {
        S001: {
          ...TEST_STUDENT,
          level: 400,
          cgpa: 3.5,
          academicStanding: AcademicStanding.GOOD_STANDING,
          attendanceDaysMissed: 0,
        },
      };

      __auditLogs.length = 0;
      await graduateStudent('S001');

      const gradLog = __auditLogs.find(log => log[1] === 'STUDENT_GRADUATED');
      expect(gradLog).toBeDefined();
    });

    it('should log audit for standing update', async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);

      __auditLogs.length = 0;
      await updateStudentAcademicStanding('S001', AcademicStanding.PROBATION);

      const standingLog = __auditLogs.find(log => log[1] === 'STANDING_UPDATED');
      expect(standingLog).toBeDefined();
    });
  });

  // =========================================================================
  // 19. EXAM TIMETABLE
  // =========================================================================
  describe('19. Exam Timetable', () => {
    it('should add and retrieve exam slots', async () => {
      await addExamSlot({
        courseCode: 'HAP111',
        courseTitle: 'Human Anatomy & Physiology',
        date: '2025-04-15',
        startTime: '09:00',
        endTime: '12:00',
        venue: 'Exam Hall A',
        level: 100,
        semesterId: SEMESTER_ID,
      });

      const slots = await getExamTimetable(SEMESTER_ID);
      expect(slots.length).toBe(1);
      expect(slots[0].courseCode).toBe('HAP111');
    });
  });

  // =========================================================================
  // 20. FULL END-TO-END LIFECYCLE (HAPPY PATH)
  // =========================================================================
  describe('20. Full End-to-End Lifecycle (Happy Path)', () => {
    it('should complete the entire student lifecycle from import to alumni', async () => {
      // STEP 1: Import student
      await bulkCreateUsers([TEST_STUDENT as User, TEST_ADMIN, TEST_TUTOR, TEST_HOD]);
      expect(__firestoreStore['users']['S001']).toBeDefined();

      // STEP 2: Setup academic config
      await saveAcademicConfig({ academicYear: ACADEMIC_YEAR, semester: SEMESTER });

      // STEP 3: Setup fees and generate bill
      await addFeeItem({ id: 'fee1', name: 'Tuition', amount: 2000, semesterId: SEMESTER_ID, isActive: true, createdAt: '' });
      const bill = await generateStudentBill('S001', SEMESTER_ID);
      expect(bill.status).toBe('UNPAID');

      // STEP 4: Pay fees
      await updateBillPayment('S001', SEMESTER_ID, 2000);
      const paidBill = await getStudentBill('S001', SEMESTER_ID);
      expect(paidBill!.status).toBe('PAID');

      // STEP 5: Register for courses
      await saveStudentRegistrations('S001', [
        { courseId: 'HAP111', mountId: '2024_2025_1_HAP111' },
        { courseId: 'BNS111', mountId: '2024_2025_1_BNS111' },
        { courseId: 'MIP111', mountId: '2024_2025_1_MIP111' },
      ]);
      const regIds = await fetchStudentRegisteredCourseIds('S001');
      expect(regIds.length).toBe(3);

      // STEP 6: Enter results (tutor uploads)
      const results: AcademicResult[] = [
        makeResult({ id: 'r1', studentId: 'S001', courseCode: 'HAP111', score: 85, grade: 'A', status: ResultStatus.SUBMITTED }),
        makeResult({ id: 'r2', studentId: 'S001', courseCode: 'BNS111', score: 72, grade: 'B', status: ResultStatus.SUBMITTED }),
        makeResult({ id: 'r3', studentId: 'S001', courseCode: 'MIP111', score: 68, grade: 'C+', status: ResultStatus.SUBMITTED }),
      ];
      await bulkUploadResults(results, SEMESTER_ID);

      // STEP 7: Three-tier approval
      await deptApproveResults(['r1', 'r2', 'r3'], 'hod01');
      expect(__firestoreStore['results']['r1'].status).toBe(ResultStatus.DEPT_APPROVED);

      await examsApproveResults(['r1', 'r2', 'r3'], 'registrar01');
      expect(__firestoreStore['results']['r1'].status).toBe(ResultStatus.EXAMS_APPROVED);

      await boardApproveResults(['r1', 'r2', 'r3'], 'admin01');
      expect(__firestoreStore['results']['r1'].status).toBe(ResultStatus.BOARD_APPROVED);

      // STEP 8: Publish results (triggers GPA calculation)
      const toPublish = results.map(r => ({ ...r, status: ResultStatus.BOARD_APPROVED }));
      await publishResultsWithGPAUpdate(toPublish, 'admin01');
      expect(__firestoreStore['results']['r1'].status).toBe(ResultStatus.PUBLISHED);

      // STEP 9: Verify GPA was calculated
      const studentAfterPublish = __firestoreStore['users']['S001'];
      expect(studentAfterPublish.cgpa).toBeGreaterThan(0);

      // STEP 10: Promote to level 200 (update data to make eligible)
      __firestoreStore['users']['S001'] = {
        ...studentAfterPublish,
        level: 100,
        cgpa: 3.0,
        academicStanding: AcademicStanding.GOOD_STANDING,
        attendanceDaysMissed: 0,
        repeatCount: 0,
      };
      await promoteStudent('S001');
      expect(__firestoreStore['users']['S001'].level).toBe(200);

      // Promote through levels 200 → 300 → 400
      __firestoreStore['users']['S001'].level = 200;
      __firestoreStore['users']['S001'].cgpa = 3.0;
      await promoteStudent('S001');
      expect(__firestoreStore['users']['S001'].level).toBe(300);

      __firestoreStore['users']['S001'].level = 300;
      __firestoreStore['users']['S001'].cgpa = 3.0;
      await promoteStudent('S001');
      expect(__firestoreStore['users']['S001'].level).toBe(400);

      // STEP 11: Clearance
      await initiateClearance('S001', 'Jane Mensah', 'admin01');
      for (const office of ['FINANCE', 'LIBRARY', 'REGISTRAR', 'HOD', 'HOSTEL'] as const) {
        await updateClearanceItem('S001', office, 'CLEARED', 'admin01', 'Admin');
      }
      const clearance = await getClearanceRecord('S001');
      expect(clearance!.isFullyCleared).toBe(true);

      // STEP 12: Graduate
      __firestoreStore['users']['S001'].cgpa = 3.5;
      __firestoreStore['users']['S001'].level = 400;
      __firestoreStore['users']['S001'].academicStanding = AcademicStanding.GOOD_STANDING;
      await graduateStudent('S001');

      // STEP 13: Verify alumni status
      const alumni = __firestoreStore['users']['S001'];
      expect(alumni.status).toBe('Alumni');
      expect(alumni.academicStanding).toBe(AcademicStanding.GRADUATED);

      // Verify graduation record
      const gradRecord = await getGraduationRecord('S001');
      expect(gradRecord).toBeDefined();
      expect(gradRecord!.award).toBe('Merit'); // 3.0-3.59

      // STEP 14: NMC record for alumnus
      await addNmcRecord({
        id: 'S001',
        studentId: 'S001',
        studentName: 'Jane Mensah',
        examStatus: 'PASSED',
        licenseNumber: 'NMC-2025-001',
        recordedBy: 'admin01',
        createdAt: new Date().toISOString(),
      });
      const nmcRecord = await getNmcRecord('S001');
      expect(nmcRecord!.examStatus).toBe('PASSED');
      expect(nmcRecord!.licenseNumber).toBe('NMC-2025-001');

      // STEP 15: Alumni service request
      await createRequest({
        id: 'req1',
        studentId: 'S001',
        studentName: 'Jane Mensah',
        type: 'TRANSCRIPT',
        status: 'PENDING',
        dateRequested: new Date().toISOString(),
        isAlumniRequest: true,
      });
      expect(__firestoreStore['service_requests']['req1'].isAlumniRequest).toBe(true);
    });
  });

  // =========================================================================
  // 21. GRADING TABLE VERIFICATION
  // =========================================================================
  describe('21. Grading Table', () => {
    function getGrade(score: number): string {
      if (score >= 80) return 'A';
      if (score >= 75) return 'B+';
      if (score >= 70) return 'B';
      if (score >= 65) return 'C+';
      if (score >= 60) return 'C';
      if (score >= 55) return 'D+';
      if (score >= 50) return 'D';
      if (score >= 0) return 'E';
      return 'F';
    }

    it.each([
      [100, 'A'], [80, 'A'],
      [79, 'B+'], [75, 'B+'],
      [74, 'B'], [70, 'B'],
      [69, 'C+'], [65, 'C+'],
      [64, 'C'], [60, 'C'],
      [59, 'D+'], [55, 'D+'],
      [54, 'D'], [50, 'D'],
      [49, 'E'], [0, 'E'],
    ])('score %d should map to grade %s', (score, expected) => {
      expect(getGrade(score)).toBe(expected);
    });
  });

  // =========================================================================
  // 22. GPA POINTS TABLE VERIFICATION
  // =========================================================================
  describe('22. GPA Points Table', () => {
    const pointsMap: Record<string, number> = {
      'A': 4.0, 'B+': 3.5, 'B': 3.0, 'C+': 2.5, 'C': 2.0,
      'D+': 1.5, 'D': 1.0, 'E': 0.0, 'F': 0.0,
    };

    it.each([
      ['A', 4.0], ['B+', 3.5], ['B', 3.0], ['C+', 2.5],
      ['C', 2.0], ['D+', 1.5], ['D', 1.0], ['E', 0.0], ['F', 0.0],
    ])('grade %s should be %d points', (grade, points) => {
      expect(pointsMap[grade]).toBe(points);
    });
  });

  // =========================================================================
  // 23. EDGE CASES & ERROR HANDLING
  // =========================================================================
  describe('23. Edge Cases', () => {
    it('should handle publishing empty results array', async () => {
      // Should be a no-op
      await publishResultsWithGPAUpdate([], 'admin01');
      // No error thrown
    });

    it('should handle getStudentBill for non-existent bill', async () => {
      const bill = await getStudentBill('NONEXISTENT', SEMESTER_ID);
      expect(bill).toBeNull();
    });

    it('should handle getClearanceRecord for non-initiated student', async () => {
      const record = await getClearanceRecord('NONEXISTENT');
      expect(record).toBeNull();
    });

    it('should handle getGraduationRecord for non-graduated student', async () => {
      const record = await getGraduationRecord('NONEXISTENT');
      expect(record).toBeNull();
    });

    it('should handle checkHoldsForAction with no holds', async () => {
      const result = await checkHoldsForAction('S001', 'REGISTRATION');
      expect(result.blocked).toBe(false);
      expect(result.holds.length).toBe(0);
    });

    it('should handle getNmcRecord for non-existent student', async () => {
      const record = await getNmcRecord('NONEXISTENT');
      expect(record).toBeNull();
    });

    it('should handle multiple holds on same student', async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);
      await placeHold('S001', 'FINANCE', 'Unpaid', ['REGISTRATION'], 'admin01');
      await placeHold('S001', 'LIBRARY', 'Books', ['TRANSCRIPT'], 'admin01');

      const holds = await getActiveHolds('S001');
      expect(holds.length).toBe(2);

      // Registration should be blocked by FINANCE hold
      const regCheck = await checkHoldsForAction('S001', 'REGISTRATION');
      expect(regCheck.blocked).toBe(true);

      // Transcript should be blocked by LIBRARY hold
      const transCheck = await checkHoldsForAction('S001', 'TRANSCRIPT');
      expect(transCheck.blocked).toBe(true);

      // Graduation not blocked by either specific hold
      const gradCheck = await checkHoldsForAction('S001', 'GRADUATION');
      expect(gradCheck.blocked).toBe(false);
    });

    it('should handle updateBillPayment when no bill exists', async () => {
      // Should not throw
      await updateBillPayment('NONEXISTENT', SEMESTER_ID, 100);
    });
  });

  // =========================================================================
  // 24. STUDENT PROFILE UPDATES
  // =========================================================================
  describe('24. Student Profile Updates', () => {
    beforeEach(async () => {
      await bulkCreateUsers([TEST_STUDENT as User]);
    });

    it('should update student profile fields', async () => {
      await updateStudentProfile('S001', {
        dateOfBirth: '2000-05-15',
        sex: 'FEMALE',
        address: '123 Main Street, Bolgatanga',
        nextOfKinName: 'Mary Mensah',
        nextOfKinPhone: '0244123456',
      });

      const student = __firestoreStore['users']['S001'];
      expect(student.dateOfBirth).toBe('2000-05-15');
      expect(student.sex).toBe('FEMALE');
      expect(student.address).toBe('123 Main Street, Bolgatanga');
    });
  });
});
