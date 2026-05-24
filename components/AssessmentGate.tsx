
import React, { useState, useEffect } from 'react';
import { CourseOffering, AssessmentConfig, TutorAssessment } from '../types';
import {
    fetchAssessmentConfig,
    fetchStudentAssessments,
    subscribeToAssessmentRules,
    submitTutorAssessment
} from '../services/dataService';
import AssessmentModal from './AssessmentModal';
import { useToast } from './Toast';
import { useFeatures } from '../context/FeatureContext';

interface AssessmentGateProps {
    studentId: string;
    registeredCourses: CourseOffering[];
    isHOD: boolean;
    evaluationsComplete?: boolean;
    activeSemester?: string;
    activeAcademicYear?: string;
    onCompleted?: () => void;
    children: React.ReactNode;
}

const academicYearStart = (value?: string | number | null) => String(value || '').split('/')[0];

const AssessmentGate: React.FC<AssessmentGateProps> = ({ studentId, registeredCourses, isHOD, evaluationsComplete = false, activeSemester, activeAcademicYear, onCompleted, children }) => {
    const { showToast } = useToast();
    const { flags } = useFeatures();
    const [rulesActive, setRulesActive] = useState(false);
    const [config, setConfig] = useState<AssessmentConfig | null>(null);
    const [pendingEvaluations, setPendingEvaluations] = useState<CourseOffering[]>([]);
    const [allEvaluationsDone, setAllEvaluationsDone] = useState(evaluationsComplete);
    const [loading, setLoading] = useState(!evaluationsComplete);
    const [showThankYou, setShowThankYou] = useState(false);

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [courseToAssess, setCourseToAssess] = useState<CourseOffering | null>(null);

    // Admin feature flag is the outer kill switch; HOD's per-semester
    // AssessmentConfig.is_active gates enforcement within an active window.
    // Either OFF → gate is inactive.
    const isActive = !!(flags.student_lecturer_assessment && (rulesActive || config?.isActive));

    useEffect(() => {
        const unsubscribe = subscribeToAssessmentRules((active) => {
            setRulesActive(active);
        });
        return () => unsubscribe();
    }, []);

    useEffect(() => {
        const loadConfig = async () => {
            try {
                const data = await fetchAssessmentConfig();
                setConfig(data);
            } catch (e) {
                console.error("Failed to load assessment config", e);
            }
        };
        loadConfig();
    }, []);

    useEffect(() => {
        const checkCompliance = async () => {
            if (evaluationsComplete) {
                setPendingEvaluations([]);
                setAllEvaluationsDone(true);
                setLoading(false);
                return;
            }

            if (isHOD || !isActive || registeredCourses.length === 0) {
                setPendingEvaluations([]);
                setAllEvaluationsDone(true);
                setLoading(false);
                return;
            }

            setLoading(true);
            try {
                const assessments = await fetchStudentAssessments(studentId);
                const gateSemester = activeSemester || config?.semester;

                const pending = registeredCourses.filter(c => {
                    const courseYear = academicYearStart((c as any).academicYear);
                    const gateYear = academicYearStart(activeAcademicYear);
                    if (gateYear && courseYear && courseYear !== gateYear) {
                        return false;
                    }
                    if (gateSemester && c.semester && String(c.semester) !== String(gateSemester)) {
                        return false;
                    }
                    const mountId = String((c as any).mountId || c.id);
                    const hasAssessment = assessments.some(
                        a => String(a.courseId) === mountId
                    );
                    return !hasAssessment;
                });
                
                setPendingEvaluations(pending);
                setAllEvaluationsDone(pending.length === 0);
            } catch (e) {
                console.error("Failed to check assessment compliance", e);
            } finally {
                setLoading(false);
            }
        };

        checkCompliance();
    }, [studentId, registeredCourses, isActive, isHOD, config, evaluationsComplete, activeSemester, activeAcademicYear]);

    const handleOpenAssessment = (course: CourseOffering) => {
        setCourseToAssess(course);
        setIsModalOpen(true);
    };

    const handleAssessmentSubmit = async (
        responses: Record<string, number | string>, 
        questionComments: Record<string, string>,
        globalComment: string
    ) => {
        if (!courseToAssess) return;
        const mountId = String((courseToAssess as any).mountId || courseToAssess.id);

        const assessment: TutorAssessment = {
            id: `eval_${studentId}_${mountId}`,
            studentId,
            courseId: mountId,
            tutorId: courseToAssess.tutorId || 'Unknown',
            semester: courseToAssess.semester || activeSemester || config?.semester || '1',
            year: courseToAssess.year || new Date().getFullYear(),
            responses,
            questionComments, 
            comments: globalComment, 
            timestamp: new Date().toISOString()
        };

        try {
            await submitTutorAssessment(assessment);
            const remaining = pendingEvaluations.filter(c => String((c as any).mountId || c.id) !== mountId);
            setPendingEvaluations(remaining);
            
            if (remaining.length === 0) {
                setShowThankYou(true);
                setAllEvaluationsDone(true);
                onCompleted?.();
            }
            
            setIsModalOpen(false);
            setCourseToAssess(null);
        } catch (error) {
            console.error("Submit failed", error);
            showToast("Submission failed. Please check connection.", 'error');
        }
    };

    if (loading) {
        return (
            <div className="min-h-[50vh] flex flex-col items-center justify-center p-6 text-center animate-pulse">
                <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-4">
                    <i className="fa-solid fa-shield-halved text-brand-600 text-2xl"></i>
                </div>
                <p className="text-slate-500 font-bold uppercase tracking-widest text-[10px]">Verifying Academic Access...</p>
            </div>
        );
    }

    if (showThankYou) {
        return (
            <div className="min-h-[80vh] flex flex-col items-center justify-center p-6 text-center animate-fade-in max-w-2xl mx-auto">
                <div className="w-24 h-24 rounded-full bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-500 flex items-center justify-center shadow-xl mb-8 ring-8 ring-emerald-50 dark:ring-emerald-900/10 scale-110">
                    <i className="fa-solid fa-check-circle text-5xl"></i>
                </div>
                <h1 className="text-3xl font-black text-slate-900 dark:text-white mb-4">Submission Successful</h1>
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed mb-10 max-w-md">
                    Thank you for your feedback. Your tutor evaluations have been recorded successfully. You may now proceed to view your academic records.
                </p>
                <button 
                    onClick={() => setShowThankYou(false)}
                    className="px-10 py-4 bg-slate-900 dark:bg-brand-600 text-white font-black uppercase tracking-widest rounded-2xl transition-all shadow-xl hover:scale-105 active:scale-95"
                >
                    Continue to Portal
                </button>
            </div>
        );
    }

    if (!allEvaluationsDone && pendingEvaluations.length > 0) {
        const totalPending = pendingEvaluations.length;
        return (
            <div className="min-h-[80vh] flex flex-col items-center justify-center p-6 text-center animate-fade-in max-w-2xl mx-auto">
                <div className="relative mb-8">
                    <div className="w-24 h-24 rounded-full bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-500 flex items-center justify-center shadow-xl ring-8 ring-amber-50 dark:ring-amber-900/10">
                        <i className="fa-solid fa-lock-open text-4xl"></i>
                    </div>
                    <div className="absolute -bottom-2 -right-2 bg-white dark:bg-slate-900 p-1.5 rounded-full shadow-lg">
                        <i className="fa-solid fa-circle-exclamation text-amber-500"></i>
                    </div>
                </div>

                <h1 className="text-3xl font-black text-slate-900 dark:text-white mb-3">Academic Transparency Gate</h1>
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed mb-8">
                    As per standard practice, your performance results for <strong>Semester {config?.semester}</strong> are currently restricted. 
                    Please complete the professional evaluation for your <strong>{totalPending}</strong> course tutors to unlock access.
                </p>

                <div className="w-full space-y-3">
                    <div className="flex justify-between items-center px-2 mb-2">
                        <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Pending Evaluations</span>
                        <span className="text-[10px] font-black uppercase text-amber-600 bg-amber-50 dark:bg-amber-900/30 px-2 py-0.5 rounded-full">Requirement Active</span>
                    </div>
                    {pendingEvaluations.map(course => (
                        <div key={course.id} className="group bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-between text-left transition-all hover:border-brand-500 hover:shadow-md">
                            <div className="flex items-center gap-4">
                                <div className="w-12 h-12 rounded-xl bg-slate-50 dark:bg-slate-900 flex items-center justify-center text-slate-400 group-hover:text-brand-600 transition-colors">
                                    <i className="fa-solid fa-chalkboard-user text-xl"></i>
                                </div>
                                <div>
                                    <h4 className="font-bold text-slate-900 dark:text-white text-sm group-hover:text-brand-700 transition-colors">
                                        {course.course?.title || 'Unknown Course'}
                                    </h4>
                                    <p className="text-xs text-slate-500 font-medium mt-0.5">
                                        Faculty: <span className="text-slate-700 dark:text-slate-300">{course.tutorName || 'Unassigned'}</span>
                                    </p>
                                </div>
                            </div>
                            <button 
                                onClick={() => handleOpenAssessment(course)}
                                className="px-5 py-2.5 bg-slate-900 dark:bg-brand-600 text-white text-xs font-black uppercase tracking-widest rounded-xl transition-all shadow-lg shadow-brand-500/10 hover:scale-105 active:scale-95"
                            >
                                Assess Tutor
                            </button>
                        </div>
                    ))}
                </div>

                <p className="mt-10 text-[10px] text-slate-400 font-bold uppercase tracking-[0.2em] flex items-center gap-2">
                    <i className="fa-solid fa-shield-check"></i> Anonymity Guaranteed by SIS Integrity Policy
                </p>

                <AssessmentModal 
                    isOpen={isModalOpen} 
                    onClose={() => setIsModalOpen(false)}
                    onSubmit={handleAssessmentSubmit}
                    courseName={courseToAssess?.course?.title || ''}
                    tutorName={courseToAssess?.tutorName || 'Tutor'}
                    questions={config?.questions || []}
                />
            </div>
        );
    }

    return <>{children}</>;
};

export default AssessmentGate;
