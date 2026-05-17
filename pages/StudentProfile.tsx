import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import {
    AcademicResult,
    AcademicSession,
    AcademicStanding,
    CourseOffering,
    ResultStatus,
    Student,
    UserRole,
} from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import {
    correctStudentResult,
    fetchAcademicSessions,
    fetchCourseResults,
    fetchStudentRegistrations,
    fetchStudentResults,
    getStudentById,
    updateUserProfile,
} from '../services/dataService';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';
import StudentTimeline from '../components/StudentTimeline';
import {
    areResultCorrectionMaxScoresLocked,
    semesterIdForOffering,
    sessionLabelForYear,
    validateResultCorrectionScores,
} from '../utils/resultCorrection';

type Tab = 'PROFILE' | 'CORRECTION' | 'TIMELINE';

interface CorrectionForm {
    sessionLabel: string;
    semester: string;
    offeringId: string;
    quizScore: string;
    midsemScore: string;
    examScore: string;
    quizMax: string;
    midsemMax: string;
    examMax: string;
}

const emptyCorrectionForm: CorrectionForm = {
    sessionLabel: '',
    semester: '',
    offeringId: '',
    quizScore: '',
    midsemScore: '',
    examScore: '',
    quizMax: '100',
    midsemMax: '100',
    examMax: '100',
};

const ProfileSkeleton = () => (
    <div className="space-y-6 animate-pulse">
        <div className="bg-white dark:bg-slate-800 rounded-[24px] border border-[#bec9c5]/70 dark:border-slate-700 p-6 shadow-soft">
            <div className="flex gap-6">
                <div className="w-24 h-24 rounded-xl bg-slate-200 dark:bg-slate-700" />
                <div className="flex-1 space-y-3 mt-2">
                    <div className="h-6 bg-slate-200 dark:bg-slate-700 rounded w-1/3" />
                    <div className="h-4 bg-slate-100 dark:bg-slate-700 rounded w-1/4" />
                    <div className="h-6 bg-slate-100 dark:bg-slate-700 rounded-full w-28" />
                </div>
            </div>
        </div>
    </div>
);

const readOnlyField = (label: string, value: React.ReactNode) => (
    <div className="rounded-2xl border border-[#bec9c5]/70 dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900/40 p-3">
        <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</p>
        <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white break-words">{value || 'Not recorded'}</p>
    </div>
);

const statusVariant = (status?: string) => {
    if (status === ResultStatus.PUBLISHED) return 'success';
    if (status === ResultStatus.PRINCIPAL_APPROVED || status === ResultStatus.DEPT_APPROVED) return 'default';
    if (status === ResultStatus.DEPT_RETURNED) return 'warning';
    return 'neutral';
};

const StudentProfile: React.FC = () => {
    const { studentId } = useParams<{ studentId: string }>();
    const navigate = useNavigate();
    const { user } = useAuth();
    const { showToast } = useToast();
    const hasAccess = !!user && (user.role === UserRole.HOD || user.role === UserRole.ADMIN);

    const [student, setStudent] = useState<Student | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<Tab>('PROFILE');
    const [isImageZoomed, setIsImageZoomed] = useState(false);
    const [editName, setEditName] = useState('');
    const [editEmail, setEditEmail] = useState('');
    const [savingProfile, setSavingProfile] = useState(false);

    const [academicSessions, setAcademicSessions] = useState<AcademicSession[]>([]);
    const [registeredCourses, setRegisteredCourses] = useState<CourseOffering[]>([]);
    const [studentResults, setStudentResults] = useState<AcademicResult[]>([]);
    const [loadingCorrectionData, setLoadingCorrectionData] = useState(false);
    const [savingCorrection, setSavingCorrection] = useState(false);
    const [correction, setCorrection] = useState<CorrectionForm>(emptyCorrectionForm);

    useEffect(() => {
        if (!studentId) return;
        const loadStudent = async () => {
            setLoading(true);
            setError(null);
            try {
                const data = await getStudentById(studentId);
                if (!data) {
                    setError('Student not found.');
                    return;
                }
                const normalized: Student = {
                    ...data,
                    studentId: (data as any).studentId || data.id,
                    name: data.name || 'Unknown',
                    email: data.email || '',
                    level: data.level || 100,
                    program: data.program || 'General Nursing',
                    department: data.department || 'Nursing',
                    status: data.status || 'Active',
                    gpa: data.gpa !== undefined ? data.gpa : 0.0,
                    cgpa: data.cgpa !== undefined ? data.cgpa : 0.0,
                    creditsEarned: data.creditsEarned !== undefined ? data.creditsEarned : 0,
                    academicStanding: data.academicStanding || AcademicStanding.GOOD_STANDING,
                    attendanceDaysMissed: (data as any).attendanceDaysMissed || 0,
                    failedCoursesCount: (data as any).failedCoursesCount || 0,
                    isDeferred: !!(data as any).isDeferred,
                    avatarUrl: (data as any).avatarUrl,
                };
                setStudent(normalized);
                setEditName(normalized.name);
                setEditEmail(normalized.email);
            } catch (e: unknown) {
                setError(e instanceof Error ? e.message : 'Failed to load student.');
            } finally {
                setLoading(false);
            }
        };
        loadStudent();
    }, [studentId]);

    useEffect(() => {
        if (!student) return;
        const loadCorrectionData = async () => {
            setLoadingCorrectionData(true);
            try {
                const [sessions, registrations, results] = await Promise.all([
                    fetchAcademicSessions().catch(() => []),
                    fetchStudentRegistrations(student.studentId),
                    fetchStudentResults(student.studentId),
                ]);
                setAcademicSessions(sessions);
                setRegisteredCourses(registrations);
                setStudentResults(results);
            } catch (err) {
                console.error('Failed to load correction data:', err);
                setRegisteredCourses([]);
                setStudentResults([]);
                showToast('Could not load registered courses for correction.', 'error');
            } finally {
                setLoadingCorrectionData(false);
            }
        };
        loadCorrectionData();
    }, [student?.studentId, showToast]);

    const sessionOptions = useMemo(() => {
        const labels = new Set(registeredCourses.map(course => sessionLabelForYear(Number(course.year))));
        const sessionOrder = new Map(academicSessions.map(session => [session.label, session.startYear]));
        return [...labels].sort((a, b) => {
            const yearA = sessionOrder.get(a) ?? Number(a.slice(0, 4));
            const yearB = sessionOrder.get(b) ?? Number(b.slice(0, 4));
            return yearB - yearA;
        });
    }, [academicSessions, registeredCourses]);

    const semesterOptions = useMemo(() => {
        if (!correction.sessionLabel) return [];
        const semesters = new Set(
            registeredCourses
                .filter(course => sessionLabelForYear(Number(course.year)) === correction.sessionLabel)
                .map(course => String(course.semester)),
        );
        return [...semesters].sort((a, b) => Number(a) - Number(b));
    }, [correction.sessionLabel, registeredCourses]);

    const courseOptions = useMemo(() => (
        registeredCourses.filter(course =>
            sessionLabelForYear(Number(course.year)) === correction.sessionLabel &&
            String(course.semester) === correction.semester
        )
    ), [correction.sessionLabel, correction.semester, registeredCourses]);

    useEffect(() => {
        setCorrection(prev => {
            const sessionLabel = sessionOptions.includes(prev.sessionLabel)
                ? prev.sessionLabel
                : (sessionOptions[0] ?? '');
            const semesters = sessionLabel
                ? [...new Set(
                    registeredCourses
                        .filter(course => sessionLabelForYear(Number(course.year)) === sessionLabel)
                        .map(course => String(course.semester)),
                )].sort((a, b) => Number(a) - Number(b))
                : [];
            const semester = semesters.includes(prev.semester) ? prev.semester : (semesters[0] ?? '');
            const courses = registeredCourses.filter(course =>
                sessionLabelForYear(Number(course.year)) === sessionLabel &&
                String(course.semester) === semester
            );
            const offeringId = courses.some(course => String(course.id) === prev.offeringId)
                ? prev.offeringId
                : (courses[0]?.id ? String(courses[0].id) : '');
            if (prev.sessionLabel === sessionLabel && prev.semester === semester && prev.offeringId === offeringId) {
                return prev;
            }
            return { ...prev, sessionLabel, semester, offeringId };
        });
    }, [
        correction.offeringId,
        correction.semester,
        correction.sessionLabel,
        registeredCourses,
        sessionOptions,
    ]);

    const selectedCourse = useMemo(
        () => courseOptions.find(course => String(course.id) === correction.offeringId) ?? null,
        [courseOptions, correction.offeringId],
    );
    const selectedSemesterId = selectedCourse
        ? semesterIdForOffering(Number(selectedCourse.year), selectedCourse.semester)
        : '';
    const selectedResult = useMemo(() => {
        if (!selectedCourse || !selectedSemesterId) return undefined;
        const selectedMountId = String(selectedCourse.id);
        return studentResults.find(result => {
            if (result.mountId && String(result.mountId) === selectedMountId) return true;
            return result.courseCode === selectedCourse.course.code && result.semesterId === selectedSemesterId;
        });
    }, [selectedCourse, selectedSemesterId, studentResults]);
    const correctionMaxScoresLocked = areResultCorrectionMaxScoresLocked(selectedResult);
    const isResitAttempt = !!selectedCourse && (
        selectedCourse.registrationType === 'TRAIL' ||
        selectedCourse.registrationType === 'RESIT' ||
        selectedCourse.semesterType === 'RESIT'
    );

    useEffect(() => {
        setCorrection(prev => ({
            ...prev,
            quizScore: selectedResult?.quizScore != null ? String(selectedResult.quizScore) : '',
            midsemScore: selectedResult?.midsemScore != null ? String(selectedResult.midsemScore) : '',
            examScore: selectedResult?.examScore != null ? String(selectedResult.examScore) : '',
            quizMax: selectedResult?.quizMax != null ? String(selectedResult.quizMax) : '100',
            midsemMax: selectedResult?.midsemMax != null ? String(selectedResult.midsemMax) : '100',
            examMax: selectedResult?.examMax != null ? String(selectedResult.examMax) : '100',
        }));
    }, [selectedResult?.id, selectedCourse?.id]);

    useEffect(() => {
        if (!student || !studentId || !selectedCourse || !selectedSemesterId || selectedResult) return;
        let cancelled = false;
        const loadSelectedCourseResult = async () => {
            try {
                const rows = await fetchCourseResults(
                    selectedCourse.course.code,
                    selectedSemesterId,
                    selectedCourse.id,
                );
                const match = rows.find(result =>
                    String(result.studentId) === String(student.studentId) ||
                    String(result.studentId) === String(studentId)
                );
                if (cancelled || !match) return;
                setStudentResults(prev => [
                    match,
                    ...prev.filter(result => String(result.id) !== String(match.id)),
                ]);
            } catch (err) {
                console.error('Failed to load selected course result:', err);
            }
        };
        loadSelectedCourseResult();
        return () => {
            cancelled = true;
        };
    }, [selectedCourse, selectedResult, selectedSemesterId, student, studentId]);

    const handleUpdateProfile = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!student) return;
        setSavingProfile(true);
        try {
            await updateUserProfile(student.id, { name: editName, email: editEmail });
            setStudent(prev => prev ? { ...prev, name: editName, email: editEmail } : prev);
            showToast(`Profile updated for ${editName}`, 'success');
        } catch (err) {
            console.error('Failed to update profile:', err);
            showToast('Failed to update profile. Please try again.', 'error');
        } finally {
            setSavingProfile(false);
        }
    };

    const handleCorrectionSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!student || !selectedCourse) return;
        const validation = validateResultCorrectionScores(correction, isResitAttempt);
        if ('error' in validation) {
            showToast(validation.error, 'error');
            return;
        }

        setSavingCorrection(true);
        try {
            const scores = validation.valid && correctionMaxScoresLocked && selectedResult ? {
                ...validation.scores,
                quizMax: selectedResult.quizMax ?? validation.scores.quizMax,
                midsemMax: selectedResult.midsemMax ?? validation.scores.midsemMax,
                examMax: selectedResult.examMax ?? validation.scores.examMax ?? 100,
            } : validation.scores;
            const response = await correctStudentResult({
                studentId: student.studentId,
                offeringId: selectedCourse.id,
                semesterId: selectedSemesterId,
                ...scores,
            });
            setStudentResults(prev => [
                response.result,
                ...prev.filter(result => String(result.id) !== String(response.result.id)),
            ]);
            showToast('Correction saved and reset to Submitted for approval.', 'success');
        } catch (err) {
            console.error('Failed to correct result:', err);
            showToast(err instanceof Error ? err.message : 'Failed to save correction.', 'error');
        } finally {
            setSavingCorrection(false);
        }
    };

    const navigateToTranscript = () => {
        if (student) {
            navigate('/results', { state: { targetStudentId: student.studentId, targetStudentName: student.name } });
        }
    };

    if (!hasAccess) {
        return <Navigate to="/" replace />;
    }

    if (loading) {
        return (
            <div className="space-y-5 pb-20">
                <PageHeader
                    title="Student Record"
                    subtitle="Loading student details..."
                    actions={<Button variant="secondary" size="sm" icon="fa-solid fa-arrow-left" onClick={() => navigate('/student-directory')}>Back to Directory</Button>}
                />
                <ProfileSkeleton />
            </div>
        );
    }

    if (error || !student) {
        return (
            <div className="space-y-5 pb-20">
                <PageHeader
                    title="Student Record"
                    subtitle="Student not found"
                    actions={<Button variant="secondary" size="sm" icon="fa-solid fa-arrow-left" onClick={() => navigate('/student-directory')}>Back to Directory</Button>}
                />
                <EmptyState
                    icon={<i className="fa-solid fa-user-slash text-4xl text-slate-300"></i>}
                    title={error || 'Student not found'}
                    description="The student record could not be found. Check the student ID and try again."
                />
            </div>
        );
    }

    const tabs: { key: Tab; label: string; icon: string }[] = [
        { key: 'PROFILE', label: 'Record', icon: 'fa-solid fa-id-card-clip' },
        { key: 'CORRECTION', label: 'Result Correction', icon: 'fa-solid fa-pen-to-square' },
        { key: 'TIMELINE', label: 'Timeline', icon: 'fa-solid fa-timeline' },
    ];

    return (
        <div className="space-y-5 pb-20">
            <PageHeader
                title="Student Record"
                subtitle={`${student.name} - ${student.studentId}`}
                actions={<Button variant="secondary" size="sm" icon="fa-solid fa-arrow-left" onClick={() => navigate('/student-directory')}>Back to Directory</Button>}
            />

            <div className="flex flex-col items-start justify-between gap-5 rounded-[28px] border border-[#bec9c5]/70 bg-white p-5 shadow-soft dark:border-slate-700 dark:bg-slate-800 lg:flex-row">
                <div className="flex flex-col sm:flex-row gap-5">
                    <button type="button" className="relative group cursor-zoom-in text-left" onClick={() => setIsImageZoomed(true)}>
                        <img
                            src={student.avatarUrl || `https://ui-avatars.com/api/?name=${encodeURIComponent(student.name)}`}
                            alt={student.name}
                            className="h-24 w-24 rounded-2xl border border-[#bec9c5]/70 bg-white object-cover shadow-soft transition-transform duration-300 group-hover:scale-105 dark:border-slate-700"
                        />
                        <span className="absolute inset-0 flex items-center justify-center rounded-2xl bg-brand-900/30 opacity-0 transition-opacity group-hover:opacity-100">
                            <i className="fa-solid fa-magnifying-glass-plus text-white"></i>
                        </span>
                    </button>
                    <div>
                        <h2 className="text-2xl font-bold leading-tight text-brand-900 dark:text-white">{student.name}</h2>
                        <p className="mt-1 font-mono text-base text-slate-500 dark:text-slate-400">{student.studentId}</p>
                        <div className="flex gap-2 mt-3 flex-wrap">
                            <Badge variant="neutral" size="sm">Level {student.level}</Badge>
                            <Badge variant="default" size="sm">{student.program}</Badge>
                            <Badge variant={student.status === 'Active' || student.status === 'Alumni' ? 'success' : 'warning'} size="sm">{student.status}</Badge>
                        </div>
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-4 text-sm w-full lg:w-auto">
                    <div className="rounded-2xl bg-[#f1f8f7] px-4 py-3 text-center dark:bg-slate-900/70">
                        <p className="text-2xl font-black text-brand-800 dark:text-teal-100">{student.gpa ? student.gpa.toFixed(2) : '0.00'}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">GPA</p>
                    </div>
                    <div className="rounded-2xl bg-[#f1f8f7] px-4 py-3 text-center dark:bg-slate-900/70">
                        <p className="text-2xl font-black text-brand-800 dark:text-teal-100">{student.cgpa ? student.cgpa.toFixed(2) : '0.00'}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">CGPA</p>
                    </div>
                    <div className="rounded-2xl bg-[#f1f8f7] px-4 py-3 text-center dark:bg-slate-900/70">
                        <p className="text-2xl font-black text-brand-800 dark:text-teal-100">{student.creditsEarned || 0}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">Credits</p>
                    </div>
                </div>
            </div>

            <div className="flex gap-2 overflow-x-auto rounded-[24px] border border-[#bec9c5]/70 bg-white p-2 shadow-soft dark:border-slate-700 dark:bg-slate-800">
                {tabs.map(tab => (
                    <button
                        key={tab.key}
                        type="button"
                        onClick={() => setActiveTab(tab.key)}
                        className={`min-w-[160px] flex-1 py-3 px-4 text-sm font-bold transition-all relative rounded-2xl ${
                            activeTab === tab.key
                                ? 'text-white bg-brand-700 dark:bg-brand-500/20 dark:text-brand-100'
                                : 'text-slate-500 hover:text-brand-800 hover:bg-brand-50 dark:text-slate-400 dark:hover:bg-slate-700'
                        }`}
                    >
                        <i className={`${tab.icon} mr-2`}></i>{tab.label}
                    </button>
                ))}
            </div>

            <div className="rounded-[24px] border border-[#bec9c5]/70 bg-white p-5 shadow-soft dark:border-slate-700 dark:bg-slate-800 md:p-6">
                {activeTab === 'PROFILE' && (
                    <div className="space-y-5 animate-slide-up">
                        <form onSubmit={handleUpdateProfile} className="space-y-5">
                            <div className="flex items-center justify-between gap-4 border-b border-[#bec9c5]/60 dark:border-slate-700 pb-3">
                                <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200">Identity</h3>
                                <Button type="submit" variant="primary" size="sm" loading={savingProfile} icon="fa-solid fa-floppy-disk">
                                    Save Identity
                                </Button>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                <label className="block">
                                    <span className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Full Name</span>
                                    <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full p-2.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-600/20 outline-none shadow-sm transition-all" />
                                </label>
                                <label className="block">
                                    <span className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Email Address</span>
                                    <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full p-2.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-600/20 outline-none shadow-sm transition-all" />
                                </label>
                            </div>
                        </form>

                        <div>
                            <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 border-b border-[#bec9c5]/60 dark:border-slate-700 pb-3 mb-4">Academic And Biodata</h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                {readOnlyField('Programme', student.program)}
                                {readOnlyField('Department', student.department)}
                                {readOnlyField('Admission Year', (student as any).admissionYear)}
                                {readOnlyField('Sex', (student as any).sex)}
                                {readOnlyField('Date of Birth', (student as any).dateOfBirth)}
                                {readOnlyField('Admission No.', (student as any).admissionNumber)}
                                {readOnlyField('National ID', (student as any).nationalId)}
                                {readOnlyField('NMC Index No.', (student as any).nmcIndexNumber)}
                                {readOnlyField('Sponsor Type', (student as any).sponsorType)}
                                {readOnlyField('Next of Kin', (student as any).nextOfKinName)}
                                {readOnlyField('Kin Phone', (student as any).nextOfKinPhone)}
                                {readOnlyField('Relationship', (student as any).nextOfKinRelation)}
                            </div>
                        </div>

                        <div>
                            <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 border-b border-[#bec9c5]/60 dark:border-slate-700 pb-3 mb-4">Actions</h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <button onClick={navigateToTranscript} className="flex items-center gap-4 p-4 rounded-2xl border border-[#bec9c5]/70 dark:border-slate-700 hover:border-brand-500 hover:bg-brand-50 dark:hover:bg-brand-900/20 transition-all duration-200 group text-left shadow-sm">
                                    <span className="w-11 h-11 rounded-2xl bg-brand-100 text-brand-600 flex items-center justify-center group-hover:bg-brand-600 group-hover:text-white transition-colors duration-300"><i className="fa-solid fa-file-invoice text-lg"></i></span>
                                    <span className="flex-1"><span className="block font-bold text-slate-900 dark:text-white">Academic Transcript</span><span className="text-xs text-slate-500">Open student results and transcript tools</span></span>
                                    <i className="fa-solid fa-chevron-right ml-auto text-slate-300 group-hover:translate-x-1 transition-transform"></i>
                                </button>
                                <button onClick={() => setActiveTab('CORRECTION')} className="flex items-center gap-4 p-4 rounded-2xl border border-[#bec9c5]/70 dark:border-slate-700 hover:border-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-all duration-200 group text-left shadow-sm">
                                    <span className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center group-hover:bg-amber-600 group-hover:text-white transition-colors duration-300"><i className="fa-solid fa-pen-to-square text-lg"></i></span>
                                    <span className="flex-1"><span className="block font-bold text-slate-900 dark:text-white">Correct Result</span><span className="text-xs text-slate-500">Reset a result to Submitted after editing</span></span>
                                    <i className="fa-solid fa-chevron-right ml-auto text-slate-300 group-hover:translate-x-1 transition-transform"></i>
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {activeTab === 'CORRECTION' && (
                    <div className="space-y-6 animate-slide-up">
                        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-[#bec9c5]/60 dark:border-slate-700 pb-4">
                            <div>
                                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Result Correction</h3>
                                <p className="text-sm text-slate-500 mt-1">Corrections save as Submitted and must pass approval and publishing again.</p>
                            </div>
                            {selectedResult ? (
                                <Badge variant={statusVariant(selectedResult.status) as any} size="sm">
                                    Current: {selectedResult.status}
                                </Badge>
                            ) : (
                                <Badge variant="neutral" size="sm">Blank correction form</Badge>
                            )}
                        </div>

                        {loadingCorrectionData ? (
                            <div className="flex items-center justify-center gap-3 py-10 text-slate-500">
                                <i className="fa-solid fa-circle-notch fa-spin text-brand-500 text-xl"></i>
                                <span className="text-sm font-medium">Loading registrations...</span>
                            </div>
                        ) : registeredCourses.length === 0 ? (
                            <EmptyState
                                icon="fa-solid fa-book-open-reader"
                                title="No registered courses found"
                                description="Corrections are limited to courses the student registered for."
                            />
                        ) : (
                            <form onSubmit={handleCorrectionSave} className="space-y-6">
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                    <label className="block">
                                        <span className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Academic Session</span>
                                        <select
                                            value={correction.sessionLabel}
                                            onChange={(e) => setCorrection(prev => ({ ...prev, sessionLabel: e.target.value, semester: '', offeringId: '' }))}
                                            className="w-full p-3 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-600/20 outline-none"
                                        >
                                            {sessionOptions.map(label => <option key={label} value={label}>{label}</option>)}
                                        </select>
                                    </label>
                                    <label className="block">
                                        <span className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Semester</span>
                                        <select
                                            value={correction.semester}
                                            onChange={(e) => setCorrection(prev => ({ ...prev, semester: e.target.value, offeringId: '' }))}
                                            className="w-full p-3 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-600/20 outline-none"
                                        >
                                            {semesterOptions.map(semester => <option key={semester} value={semester}>Semester {semester}</option>)}
                                        </select>
                                    </label>
                                    <label className="block">
                                        <span className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Registered Course</span>
                                        <select
                                            value={correction.offeringId}
                                            onChange={(e) => setCorrection(prev => ({ ...prev, offeringId: e.target.value }))}
                                            className="w-full p-3 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-600/20 outline-none"
                                        >
                                            {courseOptions.map(course => (
                                                <option key={course.id} value={course.id}>
                                                    {course.course.code} - {course.course.title}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                </div>

                                {selectedCourse && (
                                    <Card padding="md" className="shadow-none">
                                        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-sm">
                                            {readOnlyField('Semester ID', selectedSemesterId)}
                                            {readOnlyField('Attempt', isResitAttempt ? 'Resit/Trail' : 'Regular')}
                                            {readOnlyField('Existing Score', selectedResult?.score ?? 'Blank')}
                                            {readOnlyField('Existing Grade', selectedResult?.grade ?? 'Blank')}
                                        </div>
                                    </Card>
                                )}

                                {isResitAttempt ? (
                                    <div className="max-w-md">
                                        <label className="block">
                                            <span className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Resit/Trail Score (0-100)</span>
                                            <input
                                                type="number"
                                                min="0"
                                                max="100"
                                                step="0.01"
                                                value={correction.examScore}
                                                onChange={(e) => setCorrection(prev => ({ ...prev, examScore: e.target.value }))}
                                                required
                                                className="w-full p-3 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-600/20 outline-none font-mono font-bold text-lg"
                                            />
                                        </label>
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                                        {[
                                            ['Quiz', 'quizScore', 'quizMax'],
                                            ['Midsem', 'midsemScore', 'midsemMax'],
                                            ['Exam', 'examScore', 'examMax'],
                                        ].map(([label, scoreKey, maxKey]) => (
                                            <div key={label} className="rounded-2xl border border-[#bec9c5]/70 dark:border-slate-700 p-4">
                                                <p className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-3">{label}</p>
                                                <div className="grid grid-cols-2 gap-3">
                                                    <label className="block">
                                                        <span className="block text-xs font-medium text-slate-500 mb-1">Score</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="0.01"
                                                            value={(correction as any)[scoreKey]}
                                                            onChange={(e) => setCorrection(prev => ({ ...prev, [scoreKey]: e.target.value }))}
                                                            required
                                                            className="w-full p-2.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-600/20 outline-none font-mono"
                                                        />
                                                    </label>
                                                    <label className="block">
                                                        <span className="block text-xs font-medium text-slate-500 mb-1">Max</span>
                                                            <input
                                                                type="number"
                                                                min="1"
                                                                max="100"
                                                                step="0.01"
                                                                value={(correction as any)[maxKey]}
                                                                onChange={(e) => setCorrection(prev => ({ ...prev, [maxKey]: e.target.value }))}
                                                                required
                                                                disabled
                                                                title="Assessment max scores are locked for result corrections"
                                                                className="w-full p-2.5 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-600/20 outline-none font-mono disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:disabled:bg-slate-900 dark:disabled:text-slate-500"
                                                            />
                                                    </label>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                <div className="flex flex-col sm:flex-row sm:justify-end gap-3 pt-2">
                                    <Button type="button" variant="secondary" icon="fa-solid fa-rotate-left" onClick={() => {
                                        setCorrection(prev => ({
                                            ...prev,
                                            quizScore: selectedResult?.quizScore != null ? String(selectedResult.quizScore) : '',
                                            midsemScore: selectedResult?.midsemScore != null ? String(selectedResult.midsemScore) : '',
                                            examScore: selectedResult?.examScore != null ? String(selectedResult.examScore) : '',
                                            quizMax: selectedResult?.quizMax != null ? String(selectedResult.quizMax) : '100',
                                            midsemMax: selectedResult?.midsemMax != null ? String(selectedResult.midsemMax) : '100',
                                            examMax: selectedResult?.examMax != null ? String(selectedResult.examMax) : '100',
                                        }));
                                    }}>
                                        Reset Form
                                    </Button>
                                    <Button type="submit" variant="primary" loading={savingCorrection} icon="fa-solid fa-floppy-disk">
                                        Save Correction
                                    </Button>
                                </div>
                            </form>
                        )}
                    </div>
                )}

                {activeTab === 'TIMELINE' && (
                    <div className="animate-slide-up">
                        <StudentTimeline student={student} />
                    </div>
                )}
            </div>

            {isImageZoomed && (
                <div className="fixed inset-0 z-[60] bg-black/90 backdrop-blur-md flex items-center justify-center animate-fade-in cursor-zoom-out p-4" onClick={() => setIsImageZoomed(false)}>
                    <div className="relative w-full max-w-4xl h-full flex flex-col items-center justify-center">
                        <img src={student.avatarUrl || `https://ui-avatars.com/api/?name=${encodeURIComponent(student.name)}`} alt={student.name} className="max-h-[85vh] max-w-full rounded-lg shadow-2xl animate-zoom-in object-contain" />
                        <div className="mt-4 text-center">
                            <h2 className="text-white text-2xl font-bold">{student.name}</h2>
                            <p className="text-slate-400 font-mono">{student.studentId}</p>
                        </div>
                        <button type="button" onClick={() => setIsImageZoomed(false)} className="absolute top-4 right-4 text-white/50 hover:text-white p-2 rounded-full bg-black/20 hover:bg-white/10 transition-colors">
                            <i className="fa-solid fa-xmark text-3xl"></i>
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default StudentProfile;
