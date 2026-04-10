import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Navigate } from 'react-router-dom';
import { Student, UserRole, ResultStatus, AcademicStanding, AcademicResult, CourseOffering } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import {
    getStudentById,
    updateUserProfile,
    updateResult,
    submitResult,
    fetchStudentRegisteredCourseIds,
    fetchAcademicConfig,
    getAllCourses,
} from '../services/dataService';
import { PageHeader, Badge, Button, Card, EmptyState } from '../components/ui';
import StudentTimeline from '../components/StudentTimeline';

type Tab = 'PROFILE' | 'UPLOAD' | 'TIMELINE';

const ProfileSkeleton = () => (
    <div className="space-y-6 animate-pulse">
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6">
            <div className="flex gap-6">
                <div className="w-24 h-24 rounded-xl bg-slate-200 dark:bg-slate-700" />
                <div className="flex-1 space-y-3 mt-2">
                    <div className="h-6 bg-slate-200 dark:bg-slate-700 rounded w-1/3" />
                    <div className="h-4 bg-slate-100 dark:bg-slate-700 rounded w-1/4" />
                    <div className="flex gap-2 mt-2">
                        <div className="h-6 bg-slate-100 dark:bg-slate-700 rounded-full w-20" />
                        <div className="h-6 bg-slate-100 dark:bg-slate-700 rounded-full w-28" />
                    </div>
                </div>
            </div>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-4">
            <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-1/4" />
            <div className="grid grid-cols-2 gap-4">
                <div className="h-10 bg-slate-100 dark:bg-slate-700 rounded-lg" />
                <div className="h-10 bg-slate-100 dark:bg-slate-700 rounded-lg" />
            </div>
        </div>
    </div>
);

const StudentProfile: React.FC = () => {
    const { studentId } = useParams<{ studentId: string }>();
    const navigate = useNavigate();
    const { user } = useAuth();
    const { showToast } = useToast();

    // Access control
    if (!user || (user.role !== UserRole.HOD && user.role !== UserRole.ADMIN)) {
        return <Navigate to="/" replace />;
    }

    // Student data
    const [student, setStudent] = useState<Student | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // Tab state
    const [activeTab, setActiveTab] = useState<Tab>('PROFILE');

    // Image zoom
    const [isImageZoomed, setIsImageZoomed] = useState(false);

    // Edit Profile Form
    const [editName, setEditName] = useState('');
    const [editEmail, setEditEmail] = useState('');
    const [savingProfile, setSavingProfile] = useState(false);

    // Upload Result Form
    const [uploadCourseId, setUploadCourseId] = useState('');
    const [uploadScore, setUploadScore] = useState('');
    const [registeredCourses, setRegisteredCourses] = useState<CourseOffering[]>([]);
    const [loadingCourses, setLoadingCourses] = useState(false);
    const [savingUpload, setSavingUpload] = useState(false);

    // Load student data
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
                const s: Student = {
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
                setStudent(s);
                setEditName(s.name);
                setEditEmail(s.email);
            } catch (e: unknown) {
                setError(e instanceof Error ? e.message : 'Failed to load student.');
            } finally {
                setLoading(false);
            }
        };
        loadStudent();
    }, [studentId]);

    // Load registered courses for upload tab
    useEffect(() => {
        if (!student) return;
        const loadCourses = async () => {
            setLoadingCourses(true);
            try {
                const [config, allCourses] = await Promise.all([fetchAcademicConfig(), getAllCourses()]);
                const registeredIds = await fetchStudentRegisteredCourseIds(
                    student.studentId,
                    config.academicYear,
                    config.semester,
                );
                const filtered = allCourses.filter(c => registeredIds.includes(c.id));
                setRegisteredCourses(filtered);
                if (filtered.length > 0) {
                    setUploadCourseId(filtered[0].id);
                }
            } catch (err) {
                console.error('Failed to load registered courses:', err);
                setRegisteredCourses([]);
            } finally {
                setLoadingCourses(false);
            }
        };
        loadCourses();
    }, [student?.studentId]);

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

    const handleUploadResult = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!student) return;
        const course = registeredCourses.find(c => c.id === uploadCourseId);
        if (!course) return;
        const scoreNum = Number(uploadScore);
        const grade = scoreNum >= 80 ? 'A' : scoreNum >= 75 ? 'B+' : scoreNum >= 70 ? 'B' : scoreNum >= 65 ? 'C+' : scoreNum >= 60 ? 'C' : scoreNum >= 55 ? 'D+' : scoreNum >= 50 ? 'D' : 'E';
        const newResult: AcademicResult = {
            id: `${student.studentId}_${course.course.code.replace(/\s/g, '')}_manual_${Date.now()}`,
            studentName: student.name,
            studentId: student.studentId,
            courseCode: course.course.code,
            quizScore: 0,
            midsemScore: 0,
            examScore: scoreNum,
            score: scoreNum,
            grade,
            status: ResultStatus.SUBMITTED,
            isCAPublished: false,
        };
        setSavingUpload(true);
        try {
            await submitResult(newResult);
            showToast(`Result submitted for ${student.name}`, 'success');
            setUploadScore('');
        } catch (err) {
            console.error('Failed to save result:', err);
            showToast('Failed to save result. Please try again.', 'error');
        } finally {
            setSavingUpload(false);
        }
    };

    const navigateToTranscript = () => {
        if (student) {
            navigate('/results', { state: { targetStudentId: student.studentId, targetStudentName: student.name } });
        }
    };

    if (loading) {
        return (
            <div className="space-y-6 pb-20">
                <PageHeader
                    title="Student Profile"
                    subtitle="Loading student details..."
                    actions={
                        <Button variant="secondary" size="sm" icon="fa-solid fa-arrow-left" onClick={() => navigate('/student-directory')}>
                            Back to Directory
                        </Button>
                    }
                />
                <ProfileSkeleton />
            </div>
        );
    }

    if (error || !student) {
        return (
            <div className="space-y-6 pb-20">
                <PageHeader
                    title="Student Profile"
                    subtitle="Student not found"
                    actions={
                        <Button variant="secondary" size="sm" icon="fa-solid fa-arrow-left" onClick={() => navigate('/student-directory')}>
                            Back to Directory
                        </Button>
                    }
                />
                <EmptyState
                    icon={<i className="fa-solid fa-user-slash text-4xl text-slate-300"></i>}
                    title={error || 'Student not found'}
                    description="The student you are looking for could not be found. They may have been removed or the ID is incorrect."
                />
            </div>
        );
    }

    const tabs: { key: Tab; label: string; icon: string }[] = [
        { key: 'PROFILE', label: 'Profile & Actions', icon: 'fa-solid fa-user-pen' },
        { key: 'UPLOAD', label: 'Upload Result', icon: 'fa-solid fa-file-arrow-up' },
        { key: 'TIMELINE', label: 'Timeline', icon: 'fa-solid fa-timeline' },
    ];

    return (
        <div className="space-y-6 pb-20">
            <PageHeader
                title="Student Profile"
                subtitle={`${student.name} — ${student.studentId}`}
                actions={
                    <Button variant="secondary" size="sm" icon="fa-solid fa-arrow-left" onClick={() => navigate('/student-directory')}>
                        Back to Directory
                    </Button>
                }
            />

            {/* Student Header Card */}
            <div className="bg-slate-900 text-white rounded-2xl p-6 flex flex-col sm:flex-row justify-between items-start gap-4">
                <div className="flex gap-6">
                    <div className="relative group cursor-zoom-in" onClick={() => setIsImageZoomed(true)}>
                        <img
                            src={student.avatarUrl || `https://ui-avatars.com/api/?name=${student.name}`}
                            alt={student.name}
                            className="w-24 h-24 rounded-xl border-4 border-slate-800 bg-white object-cover shadow-lg transition-transform duration-300 group-hover:scale-105"
                        />
                        <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity rounded-xl">
                            <i className="fa-solid fa-magnifying-glass-plus text-white drop-shadow-md"></i>
                        </div>
                    </div>
                    <div className="mt-1">
                        <h2 className="text-2xl font-bold">{student.name}</h2>
                        <p className="text-slate-400 font-mono text-lg">{student.studentId}</p>
                        <div className="flex gap-2 mt-3 flex-wrap">
                            <Badge variant="neutral" size="sm">Level {student.level}</Badge>
                            <Badge variant="default" size="sm">{student.program}</Badge>
                            <Badge variant={student.status === 'Active' || student.status === 'Alumni' ? 'success' : 'warning'} size="sm">{student.status}</Badge>
                        </div>
                    </div>
                </div>
                <div className="flex items-center gap-4 text-sm">
                    <div className="text-center">
                        <p className={`text-2xl font-black ${student.cgpa >= 3.0 ? 'text-emerald-400' : student.cgpa >= 2.0 ? 'text-blue-400' : student.cgpa >= 1.5 ? 'text-amber-400' : 'text-red-400'}`}>
                            {student.cgpa ? student.cgpa.toFixed(2) : '0.00'}
                        </p>
                        <p className="text-slate-400 text-xs">CGPA</p>
                    </div>
                    <div className="text-center">
                        <p className="text-2xl font-black text-white">{student.creditsEarned || 0}</p>
                        <p className="text-slate-400 text-xs">Credits</p>
                    </div>
                </div>
            </div>

            {/* Tab Bar */}
            <div className="flex border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-t-2xl overflow-hidden">
                {tabs.map(tab => (
                    <button
                        key={tab.key}
                        onClick={() => setActiveTab(tab.key)}
                        className={`flex-1 py-4 text-sm font-bold uppercase tracking-wider transition-all relative ${
                            activeTab === tab.key
                                ? 'text-brand-600 bg-white dark:bg-slate-900'
                                : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                        }`}
                    >
                        <i className={`${tab.icon} mr-2`}></i>{tab.label}
                        {activeTab === tab.key && <div className="absolute top-0 left-0 right-0 h-1 bg-brand-600"></div>}
                    </button>
                ))}
            </div>

            {/* Tab Content */}
            <div className="bg-white dark:bg-slate-800 rounded-b-2xl border border-t-0 border-slate-200 dark:border-slate-700 p-8">
                {activeTab === 'PROFILE' && (
                    <div className="space-y-8 animate-slide-up">
                        <form onSubmit={handleUpdateProfile} className="space-y-5">
                            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-800 pb-2">Edit Details</h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                <div>
                                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Full Name</label>
                                    <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none shadow-sm transition-all" />
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Email Address</label>
                                    <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none shadow-sm transition-all" />
                                </div>
                            </div>
                            <div className="flex justify-end">
                                <Button type="submit" variant="primary" loading={savingProfile} className="bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 shadow-lg">
                                    {savingProfile ? 'Saving...' : 'Update Profile'}
                                </Button>
                            </div>
                        </form>

                        {/* Extended student profile fields */}
                        {((student as any).dateOfBirth || (student as any).sex || (student as any).admissionNumber || (student as any).nationalId || (student as any).nmcIndexNumber || (student as any).sponsorType || (student as any).nextOfKinName) && (
                            <div className="pt-2">
                                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-800 pb-2 mb-4">Student Information</h3>
                                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                                    {[
                                        { label: 'Date of Birth', value: (student as any).dateOfBirth },
                                        { label: 'Sex', value: (student as any).sex },
                                        { label: 'Admission No.', value: (student as any).admissionNumber },
                                        { label: 'National ID', value: (student as any).nationalId },
                                        { label: 'NMC Index No.', value: (student as any).nmcIndexNumber },
                                        { label: 'Sponsor Type', value: (student as any).sponsorType },
                                        { label: 'Next of Kin', value: (student as any).nextOfKinName },
                                        { label: 'Kin Phone', value: (student as any).nextOfKinPhone },
                                        { label: 'Relationship', value: (student as any).nextOfKinRelation },
                                    ].filter(f => f.value).map(f => (
                                        <div key={f.label} className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg border border-slate-100 dark:border-slate-700">
                                            <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wide">{f.label}</p>
                                            <p className="text-sm font-medium text-slate-900 dark:text-white mt-0.5 break-words">{f.value}</p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div className="pt-2">
                            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-800 pb-2 mb-4">Quick Actions</h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <button onClick={navigateToTranscript} className="flex items-center gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-brand-500 hover:bg-brand-50 dark:hover:bg-brand-900/20 transition-all duration-200 group text-left shadow-sm">
                                    <div className="w-12 h-12 rounded-full bg-brand-100 text-brand-600 flex items-center justify-center group-hover:bg-brand-600 group-hover:text-white transition-colors duration-300"><i className="fa-solid fa-file-invoice text-xl"></i></div>
                                    <div className="flex-1"><p className="font-bold text-slate-900 dark:text-white group-hover:text-brand-700 dark:group-hover:text-brand-400">Academic Transcript</p><p className="text-xs text-slate-500">View official records</p></div>
                                    <i className="fa-solid fa-chevron-right ml-auto text-slate-300 group-hover:translate-x-1 transition-transform"></i>
                                </button>
                                <button onClick={() => navigate('/admin/audit')} className="flex items-center gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-all duration-200 group text-left shadow-sm">
                                    <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center group-hover:bg-amber-600 group-hover:text-white transition-colors duration-300"><i className="fa-solid fa-user-shield text-xl"></i></div>
                                    <div className="flex-1"><p className="font-bold text-slate-900 dark:text-white group-hover:text-amber-700 dark:group-hover:text-amber-400">Audit Logs</p><p className="text-xs text-slate-500">View activity history</p></div>
                                    <i className="fa-solid fa-chevron-right ml-auto text-slate-300 group-hover:translate-x-1 transition-transform"></i>
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {activeTab === 'TIMELINE' && (
                    <div className="animate-slide-up">
                        <StudentTimeline student={student} />
                    </div>
                )}

                {activeTab === 'UPLOAD' && (
                    <div className="space-y-6 animate-slide-up">
                        <div className="p-4 bg-blue-50 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-900/30 rounded-xl text-sm text-blue-700 dark:text-blue-300 flex gap-3">
                            <i className="fa-solid fa-circle-info mt-0.5 text-lg"></i>
                            <p>This will immediately add a result record for <strong>{student.name}</strong>. It will be marked as <span className="font-bold uppercase">Submitted</span>.</p>
                        </div>
                        {loadingCourses ? (
                            <div className="flex items-center justify-center gap-3 py-10 text-slate-500">
                                <i className="fa-solid fa-circle-notch fa-spin text-brand-500 text-xl"></i>
                                <span className="text-sm font-medium">Loading registered courses...</span>
                            </div>
                        ) : registeredCourses.length === 0 ? (
                            <EmptyState
                                icon="fa-solid fa-book-open-reader"
                                title="No registered courses found for this student"
                                description="The student has no course registrations for the current semester."
                            />
                        ) : (
                            <form onSubmit={handleUploadResult} className="space-y-5">
                                <div>
                                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Select Course</label>
                                    <select value={uploadCourseId} onChange={(e) => setUploadCourseId(e.target.value)} className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none">
                                        {registeredCourses.map(c => <option key={c.id} value={c.id}>{c.course.code} - {c.course.title}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Score (0-100)</label>
                                    <div className="relative">
                                        <input type="number" min="0" max="100" value={uploadScore} onChange={(e) => setUploadScore(e.target.value)} required className="w-full p-3 pl-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none font-mono font-bold text-lg" />
                                        <span className="absolute right-4 top-3.5 text-slate-400 font-bold">/ 100</span>
                                    </div>
                                </div>
                                <Button type="submit" variant="primary" loading={savingUpload} icon="fa-solid fa-cloud-arrow-up" fullWidth size="lg" className="shadow-lg">
                                    {savingUpload ? 'Saving...' : 'Submit Result'}
                                </Button>
                            </form>
                        )}
                    </div>
                )}
            </div>

            {/* IMAGE ZOOM LIGHTBOX */}
            {isImageZoomed && (
                <div className="fixed inset-0 z-[60] bg-black/90 backdrop-blur-md flex items-center justify-center animate-fade-in cursor-zoom-out p-4" onClick={() => setIsImageZoomed(false)}>
                    <div className="relative w-full max-w-4xl h-full flex flex-col items-center justify-center">
                        <img src={student.avatarUrl || `https://ui-avatars.com/api/?name=${student.name}`} alt={student.name} className="max-h-[85vh] max-w-full rounded-lg shadow-2xl animate-zoom-in object-contain" />
                        <div className="mt-4 text-center">
                            <h2 className="text-white text-2xl font-bold">{student.name}</h2>
                            <p className="text-slate-400 font-mono">{student.studentId}</p>
                        </div>
                        <button onClick={() => setIsImageZoomed(false)} className="absolute top-4 right-4 text-white/50 hover:text-white p-2 rounded-full bg-black/20 hover:bg-white/10 transition-colors">
                            <i className="fa-solid fa-xmark text-3xl"></i>
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default StudentProfile;
