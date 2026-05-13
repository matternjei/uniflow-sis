
import React, { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { UserRole, Student, GraduationRecord, NmcRecord, AcademicResult, ServiceRequest, RequestType, RequestStatus } from '../types';
import {
    getGraduationRecord,
    getNmcRecord,
    fetchStudentResults,
    createRequest,
} from '../services/dataService';
import { useToast } from '../components/Toast';
import { Badge, Button, PageLoader, Card, StatusPipeline } from '../components/ui';

const AWARD_STYLES: Record<string, string> = {
    Distinction: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
    Merit:       'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
    Credit:      'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400',
    Pass:        'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
};

const NMC_STATUS_STYLES: Record<string, string> = {
    NOT_REGISTERED: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
    REGISTERED:     'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
    PASSED:         'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
    REFERRED:       'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
    FAILED:         'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
};

const GRADE_COLORS: Record<string, string> = {
    A: 'text-emerald-600', B: 'text-blue-600', C: 'text-amber-600',
    D: 'text-orange-600', F: 'text-red-600',
};

const AlumniPortal: React.FC = () => {
    const { user } = useAuth();
    const { showToast } = useToast();

    const student = user as Student | null;

    // Guard: only alumni students
    if (!student || student.role !== UserRole.STUDENT || student.status !== 'Alumni') {
        return <Navigate to="/" replace />;
    }

    const [graduationRecord, setGraduationRecord] = useState<GraduationRecord | null>(null);
    const [nmcRecord, setNmcRecord] = useState<NmcRecord | null>(null);
    const [results, setResults] = useState<AcademicResult[]>([]);
    const [loading, setLoading] = useState(true);
    const [requestLoading, setRequestLoading] = useState(false);
    const [requestSuccess, setRequestSuccess] = useState<string | null>(null);

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            try {
                const [grad, nmc, res] = await Promise.all([
                    getGraduationRecord(student.id),
                    getNmcRecord(student.id),
                    fetchStudentResults(student.id),
                ]);
                setGraduationRecord(grad);
                setNmcRecord(nmc);
                // Only show published results
                setResults(res.filter(r => r.status === 'PUBLISHED').sort((a, b) => (a.courseCode || '').localeCompare(b.courseCode || '')));
            } catch (e) {
                console.error('AlumniPortal load error:', e);
            } finally {
                setLoading(false);
            }
        };
        load();
    }, [student.id]);

    const handleRequest = async (type: RequestType, notes?: string) => {
        setRequestLoading(true);
        setRequestSuccess(null);
        try {
            const req: ServiceRequest = {
                id: `req_${Date.now()}_${student.id}`,
                studentId: student.id,
                type,
                status: RequestStatus.PENDING,
                dateRequested: new Date().toISOString(),
                notes: notes || `Alumni request — ${student.name}`,
                isAlumniRequest: true,
            };
            await createRequest(req);
            setRequestSuccess(`${type.replace(/_/g, ' ')} request submitted successfully.`);
            setTimeout(() => setRequestSuccess(null), 5000);
        } catch (e) {
            showToast('Failed to submit request: ' + (e as Error).message, 'error');
        } finally {
            setRequestLoading(false);
        }
    };

    const handleTranscriptDownload = (url: string) => {
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    if (loading) return <PageLoader />;

    // GPA grouping summary
    const courseCount = results.length;
    const avgScore = courseCount > 0
        ? (results.reduce((acc, r) => acc + (r.score || 0), 0) / courseCount).toFixed(1)
        : '—';

    return (
        <div className="space-y-5 max-w-5xl">
            {/* Welcome banner */}
            <div className="rounded-[24px] border border-[#bec9c5]/70 bg-white/95 p-6 shadow-soft dark:border-slate-700 dark:bg-slate-800">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <p className="text-brand-700 dark:text-brand-300 text-sm font-medium uppercase tracking-wider mb-1">Alumni Portal</p>
                        <h1 className="text-3xl font-black text-slate-900 dark:text-white">{student.name}</h1>
                        <p className="text-slate-500 dark:text-slate-400 mt-1">{student.program || 'Graduate'} · Class of {graduationRecord?.graduationYear || '—'}</p>
                    </div>
                    <div className="text-right">
                        <p className="text-slate-500 dark:text-slate-400 text-sm">CGPA</p>
                        <p className="text-4xl font-black text-brand-700 dark:text-brand-300">{(student.cgpa ?? 0).toFixed(2)}</p>
                        {graduationRecord && (
                            <Badge size="sm" className={`mt-1 ${AWARD_STYLES[graduationRecord.award] || ''}`}>
                                {graduationRecord.award}
                            </Badge>
                        )}
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Left column */}
                <div className="lg:col-span-2 space-y-6">
                    {/* Graduation Info */}
                    {graduationRecord ? (
                        <Card padding="lg">
                            <h2 className="text-base font-semibold text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                                <i className="fa-solid fa-graduation-cap text-brand-600"></i>
                                Graduation Details
                            </h2>
                            <div className="grid grid-cols-2 gap-4 text-sm">
                                <div>
                                    <p className="text-slate-500 text-xs uppercase tracking-wider mb-0.5">Programme</p>
                                    <p className="font-medium text-slate-900 dark:text-white">{graduationRecord.programName || '—'}</p>
                                </div>
                                <div>
                                    <p className="text-slate-500 text-xs uppercase tracking-wider mb-0.5">Graduation Year</p>
                                    <p className="font-medium text-slate-900 dark:text-white">{graduationRecord.graduationYear}</p>
                                </div>
                                <div>
                                    <p className="text-slate-500 text-xs uppercase tracking-wider mb-0.5">Final CGPA</p>
                                    <p className="font-bold text-brand-600 text-lg">{graduationRecord.cgpa.toFixed(2)}</p>
                                </div>
                                <div>
                                    <p className="text-slate-500 text-xs uppercase tracking-wider mb-0.5">Award Classification</p>
                                    <Badge size="sm" className={AWARD_STYLES[graduationRecord.award] || ''}>
                                        {graduationRecord.award}
                                    </Badge>
                                </div>
                                <div>
                                    <p className="text-slate-500 text-xs uppercase tracking-wider mb-0.5">Credits Earned</p>
                                    <p className="font-medium text-slate-900 dark:text-white">{graduationRecord.creditsEarned ?? '—'}</p>
                                </div>
                                <div>
                                    <p className="text-slate-500 text-xs uppercase tracking-wider mb-0.5">Student ID</p>
                                    <p className="font-mono text-slate-700 dark:text-slate-300">{student.studentId || student.id}</p>
                                </div>
                            </div>
                    </Card>
                    ) : (
                        <div className="bg-amber-50 dark:bg-amber-900/20 rounded-xl p-6 border border-amber-200 dark:border-amber-800">
                            <p className="text-amber-700 dark:text-amber-400 text-sm">
                                <i className="fa-solid fa-triangle-exclamation mr-2"></i>
                                Graduation record not found. Please contact the Registrar's office.
                            </p>
                        </div>
                    )}

                    {/* Academic Record */}
                    <Card padding="lg">
                        <div className="flex items-center justify-between mb-4">
                            <h2 className="text-base font-semibold text-slate-800 dark:text-white flex items-center gap-2">
                                <i className="fa-solid fa-file-invoice text-brand-600"></i>
                                Academic Record
                            </h2>
                            <div className="flex items-center gap-4 text-xs text-slate-500">
                                <span>{courseCount} courses</span>
                                <span>Avg: {avgScore}%</span>
                                <Button variant="ghost" size="sm" icon="fa-solid fa-print" onClick={() => window.print()} className="print:hidden">
                                    Print
                                </Button>
                            </div>
                        </div>

                        {results.length === 0 ? (
                            <p className="text-slate-500 text-sm text-center py-8">No published results found.</p>
                        ) : (
                            <div className="overflow-x-auto -mx-6">
                                <table className="w-full text-sm text-left">
                                    <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 text-xs uppercase tracking-wider">
                                        <tr>
                                            <th className="px-6 py-3">Course</th>
                                            <th className="px-6 py-3 text-center">Score</th>
                                            <th className="px-6 py-3 text-center">Grade</th>
                                            <th className="px-6 py-3">Semester</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                        {results.map(r => (
                                            <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                                <td className="px-6 py-3">
                                                    <p className="font-mono text-xs text-slate-500">{r.courseCode}</p>
                                                </td>
                                                <td className="px-6 py-3 text-center font-medium text-slate-700 dark:text-slate-300">
                                                    {r.score?.toFixed(1) ?? '—'}%
                                                </td>
                                                <td className="px-6 py-3 text-center">
                                                    <span className={`font-bold ${GRADE_COLORS[r.grade?.[0] || ''] || 'text-slate-600'}`}>
                                                        {r.grade || '—'}
                                                    </span>
                                                </td>
                                                <td className="px-6 py-3 text-xs text-slate-500">
                                                    {r.semesterId || '—'}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>

                {/* Right column */}
                <div className="space-y-6">
                    {/* NMC Status */}
                    <Card padding="lg">
                        <h2 className="text-base font-semibold text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                            <i className="fa-solid fa-id-badge text-brand-600"></i>
                            NMC Status
                        </h2>
                        {nmcRecord ? (
                            <div className="space-y-4 text-sm">
                                <StatusPipeline
                                    steps={[
                                        { key: 'REGISTERED', label: 'Registered', icon: 'fa-solid fa-clipboard-list' },
                                        { key: 'PASSED', label: 'Passed', icon: 'fa-solid fa-check' },
                                        { key: 'LICENSED', label: 'Licensed', icon: 'fa-solid fa-id-badge' },
                                    ]}
                                    currentStep={nmcRecord.licenseNumber ? 'LICENSED' : nmcRecord.examStatus === 'PASSED' ? 'PASSED' : 'REGISTERED'}
                                    size="sm"
                                />
                                <div className="flex items-center justify-between">
                                    <span className="text-slate-500">Exam Status</span>
                                    <Badge size="sm" variant={
                                        nmcRecord.examStatus === 'PASSED' ? 'success'
                                        : nmcRecord.examStatus === 'REFERRED' ? 'warning'
                                        : nmcRecord.examStatus === 'FAILED' ? 'danger'
                                        : nmcRecord.examStatus === 'REGISTERED' ? 'info'
                                        : 'neutral'
                                    }>
                                        {nmcRecord.examStatus.replace(/_/g, ' ')}
                                    </Badge>
                                </div>
                                {nmcRecord.nmcIndexNumber && (
                                    <div className="flex items-center justify-between">
                                        <span className="text-slate-500">Index No.</span>
                                        <span className="font-mono text-xs text-slate-700 dark:text-slate-300">{nmcRecord.nmcIndexNumber}</span>
                                    </div>
                                )}
                                {nmcRecord.licenseNumber && (
                                    <div className="flex items-center justify-between">
                                        <span className="text-slate-500">License No.</span>
                                        <span className="font-mono text-xs text-slate-700 dark:text-slate-300">{nmcRecord.licenseNumber}</span>
                                    </div>
                                )}
                                {nmcRecord.licenseDate && (
                                    <div className="flex items-center justify-between">
                                        <span className="text-slate-500">License Date</span>
                                        <span className="text-xs text-slate-700 dark:text-slate-300">{nmcRecord.licenseDate}</span>
                                    </div>
                                )}
                                {nmcRecord.examYear && (
                                    <div className="flex items-center justify-between">
                                        <span className="text-slate-500">Exam Year</span>
                                        <span className="text-xs text-slate-700 dark:text-slate-300">{nmcRecord.examYear}</span>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="text-center py-4 text-slate-500">
                                <i className="fa-regular fa-circle-question text-2xl mb-2"></i>
                                <p className="text-xs">No NMC record on file. Contact the Registrar.</p>
                            </div>
                        )}
                    </Card>

                    {/* Services */}
                    <Card padding="lg">
                        <h2 className="text-base font-semibold text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                            <i className="fa-solid fa-briefcase text-brand-600"></i>
                            Alumni Services
                        </h2>

                        {requestSuccess && (
                            <div className="mb-3 p-3 bg-emerald-50 dark:bg-emerald-900/20 rounded-lg text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2">
                                <i className="fa-solid fa-check"></i>
                                {requestSuccess}
                            </div>
                        )}

                        <div className="space-y-3">
                            <button
                                onClick={() => handleRequest(RequestType.TRANSCRIPT, 'Official transcript request from alumni portal')}
                                disabled={requestLoading}
                                className="w-full flex items-center justify-between px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition text-left disabled:opacity-50"
                            >
                                <div className="flex items-center gap-3">
                                    <i className="fa-solid fa-file-lines text-brand-600 w-5 text-center"></i>
                                    <div>
                                        <p className="text-sm font-medium text-slate-900 dark:text-white">Official Transcript</p>
                                        <p className="text-xs text-slate-500">Request certified academic transcript</p>
                                    </div>
                                </div>
                                <i className="fa-solid fa-chevron-right text-slate-400 text-xs"></i>
                            </button>

                            <button
                                onClick={() => handleRequest(RequestType.RECOMMENDATION, 'Verification letter request from alumni portal')}
                                disabled={requestLoading}
                                className="w-full flex items-center justify-between px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition text-left disabled:opacity-50"
                            >
                                <div className="flex items-center gap-3">
                                    <i className="fa-solid fa-stamp text-brand-600 w-5 text-center"></i>
                                    <div>
                                        <p className="text-sm font-medium text-slate-900 dark:text-white">Verification Letter</p>
                                        <p className="text-xs text-slate-500">Certificate of completion / verification</p>
                                    </div>
                                </div>
                                <i className="fa-solid fa-chevron-right text-slate-400 text-xs"></i>
                            </button>

                            <button
                                onClick={() => handleRequest(RequestType.ENGLISH_PROFICIENCY, 'English proficiency certificate request from alumni portal')}
                                disabled={requestLoading}
                                className="w-full flex items-center justify-between px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition text-left disabled:opacity-50"
                            >
                                <div className="flex items-center gap-3">
                                    <i className="fa-solid fa-language text-brand-600 w-5 text-center"></i>
                                    <div>
                                        <p className="text-sm font-medium text-slate-900 dark:text-white">English Proficiency</p>
                                        <p className="text-xs text-slate-500">English proficiency certificate</p>
                                    </div>
                                </div>
                                <i className="fa-solid fa-chevron-right text-slate-400 text-xs"></i>
                            </button>
                        </div>
                    </Card>

                    {/* Contact card */}
                    <div className="bg-brand-50 dark:bg-brand-900/20 rounded-xl border border-brand-100 dark:border-brand-800 p-5">
                        <p className="text-brand-700 dark:text-brand-400 text-sm font-medium mb-1">
                            <i className="fa-solid fa-circle-info mr-2"></i>
                            Need Help?
                        </p>
                        <p className="text-brand-600 dark:text-brand-500 text-xs">
                            Contact the Registrar's office for document collection, corrections, or expedited requests.
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default AlumniPortal;
