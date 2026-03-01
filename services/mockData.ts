
import { User, UserRole, CourseOffering, AcademicResult, ResultStatus, AuditLog, AuditAction, ServiceRequest, RequestType, RequestStatus, Student, AcademicStanding, ClassSchedule } from '../types';

export const SCHOOL_ASSETS = {
  logoUrl: '/logo.jpeg',
  logoFallback: '/logo.jpeg',
  name: 'Bolga NTC',
  schoolName: 'Nursing Training College, Bolgatanga'
};

export const CURRENT_USER_MOCKS: Record<string, User> = {
  student: {
    id: 'S1001', // Standardized ID matching STUDENTS_LIST_MOCK
    name: 'Alex Johnson',
    email: 'alex.j@ntcbolga.edu',
    role: UserRole.STUDENT,
    department: 'Nursing',
    program: 'Diploma in Registered General Nursing',
    avatarUrl: 'https://picsum.photos/seed/alex/200/200'
  },
  tutor: {
    id: 'u2',
    name: 'Mrs. Sarah Smith',
    email: 's.smith@ntcbolga.edu',
    role: UserRole.TUTOR,
    department: 'Nursing',
    avatarUrl: 'https://picsum.photos/seed/sarah/200/200'
  },
  hod: {
    id: 'u3',
    name: 'Mr. James Oconnell',
    email: 'j.oconnell@ntcbolga.edu',
    role: UserRole.HOD,
    department: 'Nursing',
    avatarUrl: 'https://picsum.photos/seed/james/200/200'
  },
  admin: {
    id: 'admin1',
    name: 'System Administrator',
    email: 'admin@ntcbolga.edu',
    role: UserRole.ADMIN,
    department: 'IT Services',
    avatarUrl: 'https://ui-avatars.com/api/?name=System+Admin&background=000000&color=fff'
  }
};

// Updated Departments and Programs for Nursing & Midwifery
export const DEPARTMENTS_MOCK = [
  { 
    id: 'dept_nursing', 
    name: 'Department of Nursing', 
    code: 'NUR', 
    hodId: 'u3',
    programs: ['Diploma in Registered General Nursing', 'BSc. Nursing']
  },
  { 
    id: 'dept_midwifery', 
    name: 'Department of Midwifery', 
    code: 'MID', 
    hodId: null,
    programs: ['Diploma in Midwifery', 'BSc. Midwifery']
  },
  { 
    id: 'dept_ph', 
    name: 'Public Health', 
    code: 'PUB', 
    hodId: null,
    programs: ['Public Health Nursing']
  },
];

export const STAFF_LIST_MOCK = [
  { id: 'u2', name: 'Mrs. Sarah Smith', role: UserRole.TUTOR, department: 'Nursing' },
  { id: 'u3', name: 'Mr. James Oconnell', role: UserRole.HOD, department: 'Nursing' },
  { id: 'u4', name: 'Mr. John Doe', role: UserRole.TUTOR, department: 'Nursing' },
  { id: 'u5', name: 'Ms. Emily Blunt', role: UserRole.TUTOR, department: 'Midwifery' },
  { id: 'u6', name: 'Dr. Albert Einstein', role: UserRole.TUTOR, department: 'Public Health' },
];

const RGN_COURSES = [
  // Year 1 Semester 1
  { code: 'HAP 111', title: 'Human Anatomy & Physiology I', credits: 3 },
  { code: 'BNS 111', title: 'Basic Nursing', credits: 3 },
  { code: 'MIP 111', title: 'Microbiology & Infection Prevention/Control', credits: 2 },
  { code: 'TCM 111', title: 'Therapeutic Communication', credits: 3 },
  { code: 'ADJ 111', title: 'Professional Adjustment in Nursing', credits: 2 },
  { code: 'NMI 111', title: 'Nursing Informatics', credits: 2 },
  { code: 'FED 111', title: 'First Aid, Emergency & Disaster Management', credits: 3 },
  
  // Year 1 Semester 2
  { code: 'HAP 122', title: 'Human Anatomy & Physiology II', credits: 3 },
  { code: 'RGN 122', title: 'Advanced Nursing I', credits: 2 },
  { code: 'NAD 122', title: 'Nutrition and Dietetics', credits: 3 },
  { code: 'BHS 122', title: 'Behavioral Sciences', credits: 3 },
  { code: 'CPA 122', title: 'Child Protection and Abuse', credits: 3 },
  { code: 'NPN 122', title: 'Nursing Process', credits: 3 },

  // Year 2 Semester 1
  { code: 'RGN 211', title: 'Advanced Nursing II', credits: 2 },
  { code: 'RGN 213', title: 'Medicine and Medical Nursing I', credits: 3 },
  { code: 'RGN 215', title: 'Surgery and Surgical Nursing I', credits: 3 },
  { code: 'RGN 217', title: 'Pharmacology, Therapeutics and Pharmacovigilance I', credits: 3 },
  { code: 'GHN 211', title: 'Gerontology and Home Nursing', credits: 3 },
  { code: 'STA 211', title: 'Statistics', credits: 2 },

  // Year 2 Semester 2
  { code: 'MHN 222', title: 'Mental Health Nursing', credits: 3 },
  { code: 'MAN 222', title: 'Management and Administration in Nursing', credits: 3 },
  { code: 'RGN 222', title: 'Medicine and Medical Nursing II', credits: 3 },
  { code: 'RGN 224', title: 'Surgery and Surgical Nursing II', credits: 3 },
  { code: 'RES 222', title: 'Research Methods', credits: 3 },
  { code: 'RGN 226', title: 'Pharmacology, Therapeutics & Pharmacovigilance II', credits: 2 }, 

  // Year 3 Semester 1
  { code: 'RGN 311', title: 'Patient/Family-Centred Care Study', credits: 3 },
  { code: 'RGN 313', title: 'Paediatric Nursing I', credits: 3 },
  { code: 'RGN 315', title: 'Medicine and Medical Nursing III', credits: 3 },
  { code: 'RGN 317', title: 'Surgery and Surgical Nursing III', credits: 3 },
  { code: 'OBS 311', title: 'Obstetric Nursing', credits: 3 },
  { code: 'SCM 311', title: 'Supply Chain Management', credits: 2 },

  // Year 3 Semester 2
  { code: 'CBR 322', title: 'Community-Based Rehabilitation', credits: 3 },
  { code: 'RGN 322', title: 'Paediatric Nursing II', credits: 3 },
  { code: 'RGN 324', title: 'Complementary and Traditional/Alternative Medicine', credits: 3 },
  { code: 'PHN 322', title: 'Public Health Nursing', credits: 3 },
  { code: 'RSE 322', title: 'Relationship Marketing Strategy and Entrepreneurship', credits: 3 },
  { code: 'IFL 322', title: 'Introductory French Language', credits: 1 },
  { code: 'ISL 322', title: 'Introductory Sign Language', credits: 1 },
];

const RGN_OFFERINGS: CourseOffering[] = RGN_COURSES.map((course, index) => {
  const semester = index < 13 ? (index < 7 ? '1' : '2') : (index < 25 ? (index < 19 ? '1' : '2') : (index < 31 ? '1' : '2'));
  const year = index < 13 ? 2023 : 2024;

  // Make ISL 322 and IFL 322 Electives for demonstration
  const type = (course.code === 'ISL 322' || course.code === 'IFL 322') ? 'ELECTIVE' : 'CORE';

  return {
    id: `c_${course.code.replace(/\s/g, '')}`,
    course: {
      code: course.code,
      title: course.title,
      credits: course.credits,
      department: 'Nursing',
      description: `Core module for RGN programme.`
    },
    tutorId: 'u2',
    tutorName: 'Mrs. Sarah Smith',
    semester: semester,
    year: year,
    enrolled: Math.floor(Math.random() * 50) + 50,
    capacity: 120,
    schedule: 'Mon/Wed 10:00 AM',
    type: type
  };
});

// Vacation Practicum offerings — single exam score (no quiz/midsem).
// VP I–II: Level 100 (after Sem 1 & 2)
// VP III–IV: Level 200 (after Sem 3 & 4)
// VP V: Level 300 — start of final semester for Diploma; after Sem 5 for Degree
// VP VI: Level 300 — Degree only (after Sem 6)
// VP VII: Level 400 — Degree only, start of final semester
const VP_OFFERINGS: CourseOffering[] = [
  { id: 'c_VPI',   course: { code: 'VP I',   title: 'Vacation Practicum I',   credits: 3, department: 'Nursing', description: 'Clinical practical assessment after Semester 1.' },   tutorId: 'u2', tutorName: 'Mrs. Sarah Smith', semester: '1', year: 2023, enrolled: 0, capacity: 120, schedule: 'Practical Assessment', type: 'CORE' },
  { id: 'c_VPII',  course: { code: 'VP II',  title: 'Vacation Practicum II',  credits: 3, department: 'Nursing', description: 'Clinical practical assessment after Semester 2.' },  tutorId: 'u2', tutorName: 'Mrs. Sarah Smith', semester: '2', year: 2023, enrolled: 0, capacity: 120, schedule: 'Practical Assessment', type: 'CORE' },
  { id: 'c_VPIII', course: { code: 'VP III', title: 'Vacation Practicum III', credits: 3, department: 'Nursing', description: 'Clinical practical assessment after Semester 3.' }, tutorId: 'u2', tutorName: 'Mrs. Sarah Smith', semester: '1', year: 2024, enrolled: 0, capacity: 120, schedule: 'Practical Assessment', type: 'CORE' },
  { id: 'c_VPIV',  course: { code: 'VP IV',  title: 'Vacation Practicum IV',  credits: 3, department: 'Nursing', description: 'Clinical practical assessment after Semester 4.' },  tutorId: 'u2', tutorName: 'Mrs. Sarah Smith', semester: '2', year: 2024, enrolled: 0, capacity: 120, schedule: 'Practical Assessment', type: 'CORE' },
  { id: 'c_VPV',   course: { code: 'VP V',   title: 'Vacation Practicum V',   credits: 3, department: 'Nursing', description: 'Clinical practical assessment — written at the start of the final semester for Diploma; after Semester 5 for Degree.' },   tutorId: 'u2', tutorName: 'Mrs. Sarah Smith', semester: '1', year: 2025, enrolled: 0, capacity: 120, schedule: 'Practical Assessment', type: 'CORE' },
  { id: 'c_VPVI',  course: { code: 'VP VI',  title: 'Vacation Practicum VI',  credits: 3, department: 'Nursing', description: 'Clinical practical assessment after Semester 6. Degree programmes only.' },  tutorId: 'u2', tutorName: 'Mrs. Sarah Smith', semester: '2', year: 2025, enrolled: 0, capacity: 120, schedule: 'Practical Assessment', type: 'CORE' },
  { id: 'c_VPVII', course: { code: 'VP VII', title: 'Vacation Practicum VII', credits: 3, department: 'Nursing', description: 'Final clinical practical assessment — written at the start of Semester 8. Degree programmes only.' }, tutorId: 'u2', tutorName: 'Mrs. Sarah Smith', semester: '1', year: 2026, enrolled: 0, capacity: 120, schedule: 'Practical Assessment', type: 'CORE' },
];

export const COURSE_CATALOG_MOCK: CourseOffering[] = [...RGN_OFFERINGS, ...VP_OFFERINGS];

export const COURSES_MOCK = COURSE_CATALOG_MOCK;

// Normalized grades: A (80+), B+ (75-79), B (70-74), C+ (65-69), C (60-64), D+ (55-59), D (50-54), E (0-49)
// Breakdown: Quiz (15%), Midsem (25%), Exam (60%)
export const RESULTS_MOCK: AcademicResult[] = [
  { id: 'r1', studentName: 'Alex Johnson', studentId: 'S1001', courseCode: 'HAP 111', quizScore: 85, midsemScore: 88, examScore: 89, score: 88, grade: 'A', status: ResultStatus.PUBLISHED },
  { id: 'r2', studentName: 'Alex Johnson', studentId: 'S1001', courseCode: 'BNS 111', quizScore: 90, midsemScore: 92, examScore: 93, score: 92, grade: 'A', status: ResultStatus.PUBLISHED }, 
  { id: 'r3', studentName: 'Alex Johnson', studentId: 'S1001', courseCode: 'MIP 111', quizScore: 70, midsemScore: 72, examScore: 78, score: 75, grade: 'B+', status: ResultStatus.PUBLISHED }, 
  { id: 'r4', studentName: 'Maria Garcia', studentId: 'S1002', courseCode: 'HAP 111', quizScore: 75, midsemScore: 78, examScore: 79, score: 78, grade: 'B+', status: ResultStatus.APPROVED },
  { id: 'r5', studentName: 'John Doe', studentId: 'S1003', courseCode: 'HAP 111', quizScore: 60, midsemScore: 62, examScore: 68, score: 65, grade: 'C+', status: ResultStatus.SUBMITTED }, 
  { id: 'r6', studentName: 'Alex Johnson', studentId: 'S1001', courseCode: 'TCM 111', quizScore: 80, midsemScore: 82, examScore: 87, score: 85, grade: 'A', status: ResultStatus.SUBMITTED },
  { id: 'r7', studentName: 'Alex Johnson', studentId: 'S1001', courseCode: 'ADJ 111', quizScore: 75, midsemScore: 76, examScore: 81, score: 79, grade: 'B+', status: ResultStatus.DRAFT },
];

// Enhanced Student Mock to support Demotion/Promotion logic
export const STUDENTS_LIST_MOCK: Student[] = [
  { 
    id: 'S1001', 
    name: 'Alex Johnson', 
    email: 'alex@ntcbolga.edu',
    role: UserRole.STUDENT,
    avatarUrl: 'https://ui-avatars.com/api/?name=Alex+Johnson&background=0D8ABC&color=fff',
    studentId: 'S1001',
    level: 100,
    gpa: 3.8,
    cgpa: 3.75, // First Class
    creditsEarned: 24,
    status: 'Active',
    academicStanding: AcademicStanding.GOOD_STANDING,
    attendanceDaysMissed: 2,
    failedCoursesCount: 0,
    isDeferred: false,
    dateOfBirth: '2000-05-15',
    program: 'Diploma in Registered General Nursing'
  },
  { 
    id: 'S1002', 
    name: 'Maria Garcia', 
    email: 'maria@ntcbolga.edu',
    role: UserRole.STUDENT,
    avatarUrl: 'https://ui-avatars.com/api/?name=Maria+Garcia&background=random',
    studentId: 'S1002',
    level: 200,
    gpa: 2.1,
    cgpa: 2.2, // Third Class Division (2.0 - 2.4)
    creditsEarned: 20,
    status: 'Active',
    academicStanding: AcademicStanding.GOOD_STANDING,
    attendanceDaysMissed: 5,
    failedCoursesCount: 1,
    isDeferred: false,
    dateOfBirth: '1999-11-20',
    program: 'BSc. Nursing'
  },
  { 
    id: 'S1003', 
    name: 'John Doe', 
    email: 'john@ntcbolga.edu',
    role: UserRole.STUDENT,
    avatarUrl: 'https://ui-avatars.com/api/?name=John+Doe&background=random',
    studentId: 'S1003',
    level: 100,
    gpa: 1.2,
    cgpa: 1.3, // Pass (1.0 - 1.9), but Demote Rule applies (< 1.5)
    creditsEarned: 12,
    status: 'Active',
    academicStanding: AcademicStanding.PROBATION,
    attendanceDaysMissed: 0,
    failedCoursesCount: 2,
    isDeferred: false,
    dateOfBirth: '2001-02-10',
    program: 'Diploma in Midwifery'
  },
  { 
    id: 'S1004', 
    name: 'Emily Davis', 
    email: 'emily@ntcbolga.edu',
    role: UserRole.STUDENT,
    avatarUrl: 'https://ui-avatars.com/api/?name=Emily+Davis&background=random',
    studentId: 'S1004',
    level: 100,
    gpa: 0.8,
    cgpa: 0.9, // Fail (< 1.0)
    creditsEarned: 6,
    status: 'Active',
    academicStanding: AcademicStanding.PROBATION,
    attendanceDaysMissed: 1,
    failedCoursesCount: 4, 
    isDeferred: false,
    dateOfBirth: '2000-08-05',
    program: 'Public Health Nursing'
  },
  { 
    id: 'S1005', 
    name: 'Chris Wilson', 
    email: 'chris@ntcbolga.edu',
    role: UserRole.STUDENT,
    avatarUrl: 'https://ui-avatars.com/api/?name=Chris+Wilson&background=random',
    studentId: 'S1005',
    level: 300,
    gpa: 3.0,
    cgpa: 2.8, // Second Class Lower
    creditsEarned: 22,
    status: 'Active',
    academicStanding: AcademicStanding.GOOD_STANDING,
    attendanceDaysMissed: 22, 
    failedCoursesCount: 0,
    isDeferred: false,
    dateOfBirth: '1999-03-25',
    program: 'BSc. Midwifery'
  },
  { 
    id: 'S1006', 
    name: 'Sarah Brown', 
    email: 'sarah@ntcbolga.edu',
    role: UserRole.STUDENT,
    avatarUrl: 'https://ui-avatars.com/api/?name=Sarah+Brown&background=random',
    studentId: 'S1006',
    level: 200,
    gpa: 3.2,
    cgpa: 3.1, // Second Class Upper
    creditsEarned: 22,
    status: 'Active',
    academicStanding: AcademicStanding.DEFERRED,
    attendanceDaysMissed: 0,
    failedCoursesCount: 0,
    isDeferred: true,
    dateOfBirth: '2001-06-30',
    program: 'Diploma in Registered General Nursing'
  },
];


// Extended Request Interface for Mock Data to include display details
interface ExtendedServiceRequest extends ServiceRequest {
  studentName: string;
  department: string;
}

export const REQUESTS_MOCK: ExtendedServiceRequest[] = [
  { 
    id: 'req1', 
    studentId: 'S1001', 
    studentName: 'Alex Johnson',
    department: 'Nursing',
    type: RequestType.TRANSCRIPT, 
    status: RequestStatus.PROCESSING, 
    dateRequested: '2023-10-24', 
    notes: 'For Grad School Application' 
  },
  { 
    id: 'req2', 
    studentId: 'S1001', 
    studentName: 'Alex Johnson',
    department: 'Nursing',
    type: RequestType.RECOMMENDATION, 
    status: RequestStatus.READY, 
    dateRequested: '2023-10-10', 
    notes: 'Ref: Mrs. Sarah Smith',
    uploadedAt: '2023-10-12T10:30:00Z',
    documentUrl: '/docs/recommendation_req2.pdf'
  },
  { 
    id: 'req3', 
    studentId: 'S1001', 
    studentName: 'Alex Johnson',
    department: 'Nursing',
    type: RequestType.ENGLISH_PROFICIENCY, 
    status: RequestStatus.PENDING, 
    dateRequested: '2023-10-26', 
    notes: 'Urgent request' 
  },
  { 
    id: 'req4', 
    studentId: 'u5', 
    studentName: 'Emily Blunt',
    department: 'Midwifery',
    type: RequestType.TRANSCRIPT, 
    status: RequestStatus.PENDING,
    dateRequested: '2023-10-27',
    notes: 'Placement confirmation'
  },
];

// Sample weekly class schedule entries — seeded to Firestore when the collection is empty
export const CLASS_SCHEDULES_MOCK: ClassSchedule[] = [
  { id: 'sch_001', courseId: 'c_HAP111', courseCode: 'HAP 111', courseTitle: 'Human Anatomy & Physiology I', dayOfWeek: 'Monday',    startTime: '08:00', endTime: '10:00', venue: 'Lecture Hall A', tutorId: 'u2' },
  { id: 'sch_002', courseId: 'c_BNS111', courseCode: 'BNS 111', courseTitle: 'Basic Nursing',                 dayOfWeek: 'Monday',    startTime: '10:00', endTime: '12:00', venue: 'Lecture Hall B', tutorId: 'u4' },
  { id: 'sch_003', courseId: 'c_MIP111', courseCode: 'MIP 111', courseTitle: 'Microbiology & Infection Prevention/Control', dayOfWeek: 'Tuesday',   startTime: '08:00', endTime: '10:00', venue: 'Science Lab 1',  tutorId: 'u6' },
  { id: 'sch_004', courseId: 'c_TCM111', courseCode: 'TCM 111', courseTitle: 'Therapeutic Communication',    dayOfWeek: 'Tuesday',   startTime: '10:00', endTime: '12:00', venue: 'Seminar Room 2', tutorId: 'u5' },
  { id: 'sch_005', courseId: 'c_HAP111', courseCode: 'HAP 111', courseTitle: 'Human Anatomy & Physiology I', dayOfWeek: 'Wednesday', startTime: '08:00', endTime: '10:00', venue: 'Lecture Hall A', tutorId: 'u2' },
  { id: 'sch_006', courseId: 'c_BNS111', courseCode: 'BNS 111', courseTitle: 'Basic Nursing',                 dayOfWeek: 'Thursday',  startTime: '10:00', endTime: '12:00', venue: 'Clinical Skills Lab', tutorId: 'u4' },
  { id: 'sch_007', courseId: 'c_FED111', courseCode: 'FED 111', courseTitle: 'First Aid, Emergency & Disaster Management', dayOfWeek: 'Friday',    startTime: '09:00', endTime: '11:00', venue: 'Simulation Lab', tutorId: 'u2' },
  { id: 'sch_008', courseId: 'c_NMI111', courseCode: 'NMI 111', courseTitle: 'Nursing Informatics',          dayOfWeek: 'Wednesday', startTime: '14:00', endTime: '16:00', venue: 'Computer Lab',  tutorId: 'u3' },
];
