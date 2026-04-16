import { CourseOffering, AcademicResult, Programme, User } from '../../types';

export interface AdminConfigPanelProps {
    targetYear: string;
    setTargetYear: (v: string) => void;
    targetSemester: string;
    setTargetSemester: (v: string) => void;
    targetDeadline: string;
    setTargetDeadline: (v: string) => void;
    targetIsOpen: boolean;
    setTargetIsOpen: (v: boolean) => void;
    targetLevel: string;
    setTargetLevel: (v: string) => void;
    targetProgrammeId: string;
    setTargetProgrammeId: (v: string) => void;
    programmes: Programme[];
    processing: boolean;
    adminChecklist: string[];
    adminFilterType: 'ALL' | 'CORE' | 'ELECTIVE' | 'UNASSIGNED';
    setAdminFilterType: (v: 'ALL' | 'CORE' | 'ELECTIVE' | 'UNASSIGNED') => void;
    adminSearch: string;
    setAdminSearch: (v: string) => void;
    staffingSummary: { total: number; unassigned: number };
    handleBatchMount: () => void;
    handleConfigSaveAndExit: () => void;
}

export interface AdminCourseCardProps {
    offering: CourseOffering;
    isMounted: boolean;
    needsAssignment: boolean;
    mount: any;
    isChecked: boolean;
    adminChecklist: string[];
    setAdminChecklist: React.Dispatch<React.SetStateAction<string[]>>;
    tutors: User[];
    handleTutorAssignment: (mountId: string, tutorId: string) => void;
    handleUnmount: (mountId: string) => void;
}

export interface StudentCourseSelectorProps {
    visibleCourses: CourseOffering[];
    selectedCourses: string[];
    isRegisteredInSession: boolean;
    isExpired: boolean;
    currentSessionConfig: { isOpen: boolean; registrationCloseDate: string };
    toggleStudentSelection: (id: string) => void;
}

export interface StudentCourseCardProps {
    offering: CourseOffering;
    isSelected: boolean;
    isRegisteredInSession: boolean;
    isExpired: boolean;
    currentSessionConfig: { isOpen: boolean; registrationCloseDate: string };
    toggleStudentSelection: (id: string) => void;
}

export interface EnrolledCoursesBarProps {
    masterConfig: { academicYear: string; semester: string };
    currentSessionConfig: { isOpen: boolean; registrationCloseDate: string };
    isRegisteredInSession: boolean;
    isExpired: boolean;
    selectedCourses: string[];
    totalCredits: number;
    processing: boolean;
    handleRegister: () => void;
    user: any;
    courseCatalog: CourseOffering[];
}

export interface ResitCoursesPanelProps {
    referredCourses: AcademicResult[];
    resitOfferings: CourseOffering[];
    selectedResitCourses: string[];
    setSelectedResitCourses: React.Dispatch<React.SetStateAction<string[]>>;
    resitRegistered: boolean;
    resitProcessing: boolean;
    handleResitRegister: () => void;
}

export interface TutorCourseViewProps {
    tutorCourses: CourseOffering[];
    regCounts: Record<string, number>;
    masterConfig: { academicYear: string; semester: string };
    tutorFilterSemester: string;
    setTutorFilterSemester: (v: string) => void;
    navigate: (path: string, options?: any) => void;
}
