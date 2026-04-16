/**
 * Centralized TanStack Query keys for the UniFlow SIS frontend.
 *
 * One object per domain. Use these everywhere — they are the contract that
 * links read hooks (useQuery) to write hooks (useMutation → invalidateQueries).
 * Never hand-roll `['students']` at the call site.
 */

export const STUDENT_KEYS = {
    all: ['students'] as const,
    detail: (id: string | number) => ['students', String(id)] as const,
    transcript: (id: string | number) => ['students', String(id), 'transcript'] as const,
};

export const RESULT_KEYS = {
    all: ['results'] as const,
    byCourseSemester: (courseCode: string, semesterId: string | number) =>
        ['results', courseCode, String(semesterId)] as const,
};

export const REGISTRATION_KEYS = {
    all: ['registrations'] as const,
    byStudent: (studentId: string | number) =>
        ['registrations', String(studentId)] as const,
};

export const OFFERING_KEYS = {
    all: ['offerings'] as const,
};

export const FINANCE_KEYS = {
    bills: ['finance', 'bills'] as const,
    billByStudent: (studentId: string | number) =>
        ['finance', 'bills', String(studentId)] as const,
    payments: ['finance', 'payments'] as const,
    feeItems: ['finance', 'fee-items'] as const,
};

export const ACADEMIC_CONFIG_KEY = ['academicConfig'] as const;

export const NOTIFICATION_KEYS = {
    all: ['notifications'] as const,
    announcements: ['announcements'] as const,
};
