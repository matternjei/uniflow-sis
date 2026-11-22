
import React, { useState, useEffect, useRef } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { UserRole, Student, GraduationRecord, NmcRecord, AcademicResult, ServiceRequest, RequestType, RequestStatus } from '../types';
import {
    getGraduationRecord,
    getNmcRecord,
    fetchStudentResults,
    createRequest,
    uploadServiceRequestDocument,
} from '../services/dataService';
import { useToast } from '../components/Toast';
import { Badge, Button, PageLoader, Card, StatusPipeline, Modal } from '../components/ui';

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

type AlumniServiceOption = {
    type: RequestType;
    title: string;
    description: string;
    icon: string;
    defaultNotes: string;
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
    const [selectedService, setSelectedService] = useState<AlumniServiceOption | null>(null);
    const [requestNotes, setRequestNotes] = useState('');
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [uploadError, setUploadError] = useState('');
    const fileInputRef = useRef<HTMLInputElement>(null);

    const alumniServices: AlumniServiceOption[] = [
        {
            type: RequestType.INTERNATIONAL_TRANSCRIPT,
            title: 'International Transcript',
            description: 'Transcript for international use',
            icon: 'fa-solid fa-file-lines',
            defaultNotes: 'International transcript request from alumni portal',
        },
        {
            type: RequestType.LOCAL_TRANSCRIPT,
            title: 'Local Transcript',
            description: 'Transcript for local use',
            icon: 'fa-solid fa-file-invoice',
            defaultNotes: 'Local transcript request from alumni portal',
        },
        {
            type: RequestType.RECOMMENDATION,
            title: 'Verification Letter',
            description: 'Certificate of completion / verification',
            icon: 'fa-solid fa-stamp',
            defaultNotes: 'Verification letter request from alumni portal',
        },
        {
            type: RequestType.ENGLISH_PROFICIENCY,
            title: 'English Proficiency',
            description: 'English proficiency certificate',
            icon: 'fa-solid fa-language',
            defaultNotes: 'English proficiency certificate request from alumni portal',
        },
    ];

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

    const resetRequestModal = () => {
        setSelectedService(null);
        setRequestNotes('');
        setSelectedFile(null);
        setUploadProgress(0);
        setUploadError('');
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const openRequestModal = (service: AlumniServiceOption) => {
        setRequestSuccess(null);
        setSelectedService(service);
        setRequestNotes('');
        setSelectedFile(null);
        setUploadProgress(0);
        setUploadError('');
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const handleRequestSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedService || requestLoading) return;

        setRequestLoading(true);
        setRequestSuccess(null);
        setUploadError('');
        const requestId = `req_${Date.now()}_${student.id}`;
        let documentUrl: string | undefined;

        try {
            if (selectedFile) {
                setUploadProgress(10);
                documentUrl = await uploadServiceRequestDocument(requestId, selectedFile);
                setUploadProgress(100);
            }

            const req: ServiceRequest = {
                id: requestId,
                studentId: student.id,
                studentName: student.name,
                department: student.department || 'General',
                studentStatus: student.status,
                type: selectedService.type,
                status: RequestStatus.PENDING,
                dateRequested: new Date().toISOString(),
                notes: requestNotes.trim() || selectedService.defaultNotes || `Alumni request - ${student.name}`,
                ...(documentUrl ? { documentUrl, uploadedAt: new Date().toISOString() } : {}),
                isAlumniRequest: true,
            };
            await createRequest(req);
            setRequestSuccess(`${selectedService.title} request submitted successfully.`);
            resetRequestModal();
            setTimeout(() => setRequestSuccess(null), 5000);
        } catch (e) {
            if (selectedFile && !documentUrl) {
                setUploadError((e as Error).message || 'File upload failed.');
            } else {
                showToast('Failed to submit request: ' + (e as Error).message, 'error');
            }
        } finally {
            setRequestLoading(false);
            setUploadProgress(0);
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
                            {alumniServices.map(service => (
                                <button
                                    key={service.type}
                                    onClick={() => openRequestModal(service)}
                                    disabled={requestLoading}
                                    className="w-full flex items-center justify-between px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition text-left disabled:opacity-50"
                                >
                                    <div className="flex items-center gap-3">
                                        <i className={`${service.icon} text-brand-600 w-5 text-center`}></i>
                                        <div>
                                            <p className="text-sm font-medium text-slate-900 dark:text-white">{service.title}</p>
                                            <p className="text-xs text-slate-500">{service.description}</p>
                                        </div>
                                    </div>
                                    <i className="fa-solid fa-chevron-right text-slate-400 text-xs"></i>
                                </button>
                            ))}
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

            <Modal
                isOpen={!!selectedService}
                onClose={requestLoading ? () => undefined : resetRequestModal}
                title="New Alumni Request"
                size="md"
            >
                {selectedService && (
                    <form onSubmit={handleRequestSubmit} className="space-y-4">
                        <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                                Document Type
                            </label>
                            <div className="flex items-center gap-3 rounded-lg border border-brand-500 bg-brand-50 dark:bg-brand-900/20 px-4 py-3">
                                <i className={`${selectedService.icon} text-brand-600 w-5 text-center`}></i>
                                <div>
                                    <p className="font-medium text-slate-900 dark:text-white">{selectedService.title}</p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">{selectedService.description}</p>
                                </div>
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                                Notes / Purpose
                            </label>
                            <textarea
                                value={requestNotes}
                                onChange={(e) => setRequestNotes(e.target.value)}
                                className="w-full px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:text-white"
                                rows={3}
                                placeholder="E.g. For job application, licensing, visa, or further studies..."
                                disabled={requestLoading}
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                                Supporting Document <span className="text-slate-400 font-normal">(optional - PDF or image, max 10 MB)</span>
                            </label>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="application/pdf,image/*"
                                disabled={requestLoading}
                                onChange={(e) => {
                                    setSelectedFile(e.target.files?.[0] ?? null);
                                    setUploadError('');
                                    setUploadProgress(0);
                                }}
                                className="w-full text-sm text-slate-500 dark:text-slate-400 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-brand-50 file:text-brand-700 hover:file:bg-brand-100 dark:file:bg-slate-700 dark:file:text-slate-300"
                            />
                            {selectedFile && (
                                <p className="mt-1 text-xs text-slate-500">
                                    Selected: {selectedFile.name} ({(selectedFile.size / 1024).toFixed(0)} KB)
                                </p>
                            )}
                            {uploadProgress > 0 && uploadProgress < 100 && (
                                <div className="mt-2 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                    <div
                                        className="h-full bg-brand-600 transition-all"
                                        style={{ width: `${uploadProgress}%` }}
                                    />
                                </div>
                            )}
                            {uploadError && (
                                <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{uploadError}</p>
                            )}
                        </div>

                        <div className="pt-4 flex gap-3">
                            <Button
                                type="button"
                                variant="secondary"
                                onClick={resetRequestModal}
                                disabled={requestLoading}
                                className="flex-1"
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                variant="primary"
                                disabled={requestLoading}
                                loading={requestLoading}
                                className="flex-1"
                            >
                                {requestLoading && selectedFile ? 'Uploading...' : 'Submit Request'}
                            </Button>
                        </div>
                    </form>
                )}
            </Modal>
        </div>
    );
};

export default AlumniPortal;
