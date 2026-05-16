import React, { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { AcademicResult, Department, Programme, UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { getAllResults, getDepartments, getProgrammes, getPublishedResultSummary, PublishedResultCourseSummary } from '../services/dataService';
import { useActiveSession } from '../hooks/useActiveSession';
import SessionSelect from '../components/admin/SessionSelect';
import SemesterSelect from '../components/admin/SemesterSelect';
import { Badge, Button, Card, EmptyState, Input, PageHeader } from '../components/ui';

const PAGE_SIZES = [25, 50, 100];

const semesterResultId = (sessionLabel?: string, semesterNumber?: number, semesterType?: string) => {
    if (!sessionLabel || !semesterNumber) return '';
    const base = `${sessionLabel.replace('/', '_')}_${semesterNumber}`;
    return semesterType === 'RESIT' ? `${base}_RESIT` : base;
};

const csvValue = (value: unknown) => {
    const text = value == null ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const downloadCSV = (rows: unknown[][], filename: string) => {
    const blob = new Blob([rows.map(row => row.map(csvValue).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
};

const formatNumber = (value: number | undefined | null) => Number(value ?? 0).toLocaleString();

const formatScore = (value: number | undefined | null) => {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n.toFixed(1) : '0.0';
};

const formatDate = (value?: string | null) => {
    if (!value) return 'Not recorded';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Not recorded';
    return new Intl.DateTimeFormat(undefined, {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
    }).format(date);
};

const programmeDepartmentValue = (programme: Programme) =>
    String((programme as Programme & { department?: string | number; departmentId?: string | number }).department
        ?? programme.departmentId
        ?? '');

const PublishedResults: React.FC = () => {
    const { user } = useAuth();
    const {
        activeSession,
        activeSemester,
        sessions,
        semesters,
        loading: sessionLoading,
    } = useActiveSession();
    const [selectedSessionId, setSelectedSessionId] = useState('');
    const [selectedSemesterId, setSelectedSemesterId] = useState('');
    const [selectedDepartment, setSelectedDepartment] = useState('');
    const [selectedProgrammeId, setSelectedProgrammeId] = useState('');
    const [departments, setDepartments] = useState<Department[]>([]);
    const [programmes, setProgrammes] = useState<Programme[]>([]);
    const [summaries, setSummaries] = useState<PublishedResultCourseSummary[]>([]);
    const [results, setResults] = useState<AcademicResult[]>([]);
    const [selectedCourseCode, setSelectedCourseCode] = useState('');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(25);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const allowed = [UserRole.ADMIN, UserRole.HOD, UserRole.PRINCIPAL];
    const canSelectDepartment = user?.role === UserRole.ADMIN || user?.role === UserRole.PRINCIPAL;
    const selectedSession = useMemo(
        () => sessions.find(s => String(s.id) === String(selectedSessionId)) ?? null,
        [sessions, selectedSessionId],
    );
    const selectedSemester = useMemo(
        () => semesters.find(s => String(s.id) === String(selectedSemesterId)) ?? null,
        [semesters, selectedSemesterId],
    );
    const selectedSemesterLabel = selectedSemester
        ? `${selectedSemester.label} ${selectedSession?.label ?? selectedSemester.academicSessionLabel}`
        : 'selected semester';
    const selectedResultSemesterId = semesterResultId(
        selectedSession?.label ?? selectedSemester?.academicSessionLabel,
        selectedSemester?.semesterNumber,
        selectedSemester?.semesterType,
    );
    const selectedDepartmentRow = useMemo(
        () => departments.find(department => department.name === selectedDepartment) ?? null,
        [departments, selectedDepartment],
    );
    const filteredProgrammes = useMemo(() => {
        if (!selectedDepartmentRow) return programmes;
        const departmentId = String(selectedDepartmentRow.id);
        return programmes.filter(programme => {
            const value = programmeDepartmentValue(programme);
            return value === departmentId || value === selectedDepartmentRow.name;
        });
    }, [programmes, selectedDepartmentRow]);
    const selectedProgramme = useMemo(
        () => programmes.find(programme => String(programme.id) === String(selectedProgrammeId)) ?? null,
        [programmes, selectedProgrammeId],
    );

    useEffect(() => {
        if (!selectedSessionId && activeSession?.id) setSelectedSessionId(activeSession.id);
    }, [activeSession, selectedSessionId]);

    useEffect(() => {
        if (!selectedSemesterId && activeSemester?.id) setSelectedSemesterId(activeSemester.id);
    }, [activeSemester, selectedSemesterId]);

    useEffect(() => {
        let cancelled = false;
        const loadFilters = async () => {
            try {
                const [departmentRows, programmeRows] = await Promise.all([
                    getDepartments(),
                    getProgrammes(),
                ]);
                if (cancelled) return;
                setDepartments(departmentRows);
                setProgrammes(programmeRows);
            } catch (e) {
                console.error('Failed to load published-result filters:', e);
                if (!cancelled) {
                    setDepartments([]);
                    setProgrammes([]);
                }
            }
        };
        loadFilters();
        return () => { cancelled = true; };
    }, []);

    useEffect(() => {
        if (!selectedProgrammeId) return;
        if (!filteredProgrammes.some(programme => String(programme.id) === String(selectedProgrammeId))) {
            setSelectedProgrammeId('');
        }
    }, [filteredProgrammes, selectedProgrammeId]);

    useEffect(() => {
        if (!selectedSessionId || sessionLoading) return;
        const semesterBelongsToSession = semesters.some(
            semester => String(semester.id) === String(selectedSemesterId)
                && String(semester.academicSession) === String(selectedSessionId),
        );
        if (selectedSemesterId && semesterBelongsToSession) return;
        const preferred = String(activeSemester?.academicSession ?? '') === String(selectedSessionId)
            ? activeSemester
            : semesters.find(semester => String(semester.academicSession) === String(selectedSessionId));
        setSelectedSemesterId(preferred?.id ?? '');
    }, [activeSemester, selectedSemesterId, selectedSessionId, semesters, sessionLoading]);

    useEffect(() => {
        setSelectedCourseCode('');
        setPage(1);
    }, [selectedSessionId, selectedSemesterId, selectedDepartment, selectedProgrammeId]);

    useEffect(() => {
        if (!selectedResultSemesterId) {
            setLoading(false);
            setSummaries([]);
            setResults([]);
            setSelectedCourseCode('');
            return;
        }
        let cancelled = false;
        const load = async () => {
            setLoading(true);
            setError(null);
            try {
                const [summaryRows, resultRows] = await Promise.all([
                    getPublishedResultSummary(selectedResultSemesterId, {
                        department: canSelectDepartment ? selectedDepartment : undefined,
                        programmeId: selectedProgrammeId || undefined,
                        programme: selectedProgramme?.name,
                    }),
                    getAllResults({
                        status: 'PUBLISHED',
                        semester_id: selectedResultSemesterId,
                        department: canSelectDepartment ? selectedDepartment : undefined,
                        programme_id: selectedProgrammeId || undefined,
                        programme: selectedProgramme?.name,
                    }),
                ]);
                if (cancelled) return;
                const publishedOnly = summaryRows
                    .filter(row => row.published > 0)
                    .sort((a, b) => a.courseCode.localeCompare(b.courseCode));
                setSummaries(publishedOnly);
                setResults(resultRows);
                setSelectedCourseCode(current =>
                    current && publishedOnly.some(row => row.courseCode === current)
                        ? current
                        : publishedOnly[0]?.courseCode ?? '',
                );
                setPage(1);
            } catch (e: unknown) {
                if (!cancelled) {
                    setError(e instanceof Error ? e.message : 'Failed to load published results.');
                    setSummaries([]);
                    setResults([]);
                    setSelectedCourseCode('');
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        };
        load();
        return () => { cancelled = true; };
    }, [selectedResultSemesterId, canSelectDepartment, selectedDepartment, selectedProgrammeId, selectedProgramme?.name]);

    const filteredSummaries = useMemo(() => {
        const term = search.trim().toLowerCase();
        if (!term) return summaries;
        return summaries.filter(row =>
            row.courseCode.toLowerCase().includes(term)
            || row.courseTitle.toLowerCase().includes(term)
            || row.department.toLowerCase().includes(term)
        );
    }, [search, summaries]);

    const selectedCourse = summaries.find(row => row.courseCode === selectedCourseCode) ?? null;
    const drillRows = useMemo(
        () => results
            .filter(row => row.courseCode === selectedCourseCode)
            .sort((a, b) => a.studentName.localeCompare(b.studentName)),
        [results, selectedCourseCode],
    );
    const totalPages = Math.max(1, Math.ceil(drillRows.length / pageSize));
    const currentPage = Math.min(page, totalPages);
    const pagedRows = drillRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

    useEffect(() => {
        setPage(1);
    }, [selectedCourseCode, pageSize]);

    if (!user || !allowed.includes(user.role)) return <Navigate to="/" replace />;

    const exportSummary = () => {
        downloadCSV([
            ['Course Code', 'Course Title', 'Total Students', 'Published', 'Pending', 'Average Score', 'Published At'],
            ...filteredSummaries.map(row => [
                row.courseCode,
                row.courseTitle,
                row.totalStudents,
                row.published,
                row.pending,
                formatScore(row.averageScore),
                formatDate(row.publishedAt),
            ]),
        ], `published_results_summary_${selectedResultSemesterId || 'semester'}.csv`);
    };

    const exportDrillDown = () => {
        if (!selectedCourse) return;
        downloadCSV([
            ['Student', 'Index Number', 'Score', 'Grade', 'Registration Type', 'Published At'],
            ...drillRows.map(row => [
                row.studentName,
                row.studentId,
                formatScore(row.score),
                row.grade,
                row.registrationType ?? 'REGULAR',
                formatDate(row.publishedAt),
            ]),
        ], `published_results_${selectedCourse.courseCode}_${selectedResultSemesterId || 'semester'}.csv`);
    };

    return (
        <div className="space-y-6 pb-20">
            <style>{`
                @media print {
                    body { background: #fff !important; }
                    .no-print { display: none !important; }
                    .published-print { box-shadow: none !important; border: 1px solid #d5dedb !important; break-inside: avoid; }
                    .published-print table { width: 100% !important; border-collapse: collapse !important; font-size: 11px !important; }
                    .published-print th, .published-print td { border-bottom: 1px solid #d5dedb !important; padding: 6px !important; color: #111827 !important; }
                    .published-print tr { break-inside: avoid; page-break-inside: avoid; }
                }
            `}</style>
            <PageHeader
                title="Published Results"
                subtitle="Course-level register of results released to students, with student drill-down for the selected course."
                actions={
                    <div className="no-print flex flex-wrap gap-2">
                        <Button variant="secondary" icon={<i className="fa-solid fa-file-csv"></i>} onClick={exportSummary} disabled={!filteredSummaries.length}>
                            Export Summary
                        </Button>
                        <Button variant="secondary" icon={<i className="fa-solid fa-print"></i>} onClick={() => window.print()} disabled={!filteredSummaries.length}>
                            Print
                        </Button>
                    </div>
                }
            />

            <Card padding="md" className="published-print">
                <div className="no-print grid grid-cols-1 gap-4 lg:grid-cols-5">
                    <SessionSelect
                        value={selectedSessionId}
                        onChange={setSelectedSessionId}
                        sessions={sessions}
                        loading={sessionLoading}
                    />
                    <SemesterSelect
                        value={selectedSemesterId}
                        onChange={setSelectedSemesterId}
                        semesters={semesters}
                        filter={{ academicSession: selectedSessionId || undefined }}
                        loading={sessionLoading}
                    />
                    {canSelectDepartment && (
                        <label className="block text-xs font-bold uppercase text-slate-500">
                            Department
                            <select
                                value={selectedDepartment}
                                onChange={e => {
                                    setSelectedDepartment(e.target.value);
                                    setSelectedProgrammeId('');
                                }}
                                className="mt-1 w-full rounded-lg border border-[#bec9c5] bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
                            >
                                <option value="">All departments</option>
                                {departments.map(department => (
                                    <option key={department.id} value={department.name}>
                                        {department.name}
                                    </option>
                                ))}
                            </select>
                        </label>
                    )}
                    <label className="block text-xs font-bold uppercase text-slate-500">
                        Programme
                        <select
                            value={selectedProgrammeId}
                            onChange={e => setSelectedProgrammeId(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-[#bec9c5] bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
                        >
                            <option value="">All programmes</option>
                            {filteredProgrammes.map(programme => (
                                <option key={programme.id} value={programme.id}>
                                    {programme.name}
                                </option>
                            ))}
                        </select>
                    </label>
                    <Input
                        label="Search"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder="Course code, title, or department"
                        icon="fa-solid fa-magnifying-glass"
                    />
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-slate-900 dark:text-white">{selectedSemesterLabel}</span>
                    <Badge variant="info">{formatNumber(results.length)} published rows</Badge>
                    <Badge variant="neutral">{formatNumber(filteredSummaries.length)} courses</Badge>
                </div>
            </Card>

            {error && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                    {error}
                </div>
            )}

            {!loading && !error && filteredSummaries.length === 0 && (
                <EmptyState
                    icon="fa-solid fa-file-circle-check"
                    title={`No published results for ${selectedSemesterLabel}.`}
                    description="Results appear here after approval and publication."
                />
            )}

            {(loading || filteredSummaries.length > 0) && (
                <Card padding="none" className="published-print overflow-hidden">
                    <div className="border-b border-[#d5dedb] p-4 dark:border-slate-700">
                        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Course Summary</h2>
                    </div>
                    {loading ? (
                        <div className="p-8 text-center text-sm text-slate-500">Loading published results...</div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-[#d5dedb] text-sm dark:divide-slate-700">
                                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-900/70 dark:text-slate-400">
                                    <tr>
                                        <th className="px-4 py-3">Course Code</th>
                                        <th className="px-4 py-3">Course Title</th>
                                        <th className="px-4 py-3 text-right">Total Students</th>
                                        <th className="px-4 py-3 text-right">Published</th>
                                        <th className="px-4 py-3 text-right">Pending</th>
                                        <th className="px-4 py-3 text-right">Average Score</th>
                                        <th className="px-4 py-3">Published At</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[#e3e9e6] dark:divide-slate-800">
                                    {filteredSummaries.map(row => (
                                        <tr
                                            key={row.courseCode}
                                            className={`cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-800/70 ${selectedCourseCode === row.courseCode ? 'bg-brand-50/70 dark:bg-brand-900/20' : ''}`}
                                            onClick={() => setSelectedCourseCode(row.courseCode)}
                                        >
                                            <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{row.courseCode}</td>
                                            <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{row.courseTitle || 'Untitled course'}</td>
                                            <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-200">{formatNumber(row.totalStudents)}</td>
                                            <td className="px-4 py-3 text-right font-semibold text-emerald-700 dark:text-emerald-300">{formatNumber(row.published)}</td>
                                            <td className="px-4 py-3 text-right text-amber-700 dark:text-amber-300">{formatNumber(row.pending)}</td>
                                            <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-200">{formatScore(row.averageScore)}</td>
                                            <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{formatDate(row.publishedAt)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>
            )}

            {selectedCourse && (
                <Card padding="none" className="published-print overflow-hidden">
                    <div className="flex flex-col gap-3 border-b border-[#d5dedb] p-4 dark:border-slate-700 lg:flex-row lg:items-center lg:justify-between">
                        <div>
                            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                                {selectedCourse.courseCode} Student Drill-Down
                            </h2>
                            <p className="text-sm text-slate-500 dark:text-slate-400">{selectedCourse.courseTitle}</p>
                        </div>
                        <div className="no-print flex flex-wrap items-center gap-2">
                            <Button variant="secondary" icon={<i className="fa-solid fa-file-csv"></i>} onClick={exportDrillDown} disabled={!drillRows.length}>
                                Export Course
                            </Button>
                            <label className="text-xs font-semibold uppercase tracking-wide text-slate-500" htmlFor="published-page-size">
                                Rows
                            </label>
                            <select
                                id="published-page-size"
                                value={pageSize}
                                onChange={e => setPageSize(Number(e.target.value))}
                                className="rounded-lg border border-[#bec9c5] bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800 dark:text-white"
                            >
                                {PAGE_SIZES.map(size => <option key={size} value={size}>{size}</option>)}
                            </select>
                        </div>
                    </div>
                    <div className="max-h-[620px] overflow-auto">
                        <table className="min-w-full divide-y divide-[#d5dedb] text-sm dark:divide-slate-700">
                            <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                                <tr>
                                    <th className="px-4 py-3">Student</th>
                                    <th className="px-4 py-3">Index Number</th>
                                    <th className="px-4 py-3 text-right">Score</th>
                                    <th className="px-4 py-3">Grade</th>
                                    <th className="px-4 py-3">Registration Type</th>
                                    <th className="px-4 py-3">Published At</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#e3e9e6] dark:divide-slate-800">
                                {pagedRows.map(row => (
                                    <tr key={row.id}>
                                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{row.studentName}</td>
                                        <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{row.studentId}</td>
                                        <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-200">{formatScore(row.score)}</td>
                                        <td className="px-4 py-3">
                                            <Badge variant={Number(row.score) >= 50 ? 'success' : 'danger'}>{row.grade || '-'}</Badge>
                                        </td>
                                        <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{row.registrationType ?? 'REGULAR'}</td>
                                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{formatDate(row.publishedAt)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="no-print flex flex-col gap-3 border-t border-[#d5dedb] p-4 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300 sm:flex-row sm:items-center sm:justify-between">
                        <span>
                            Showing {drillRows.length ? ((currentPage - 1) * pageSize) + 1 : 0}-{Math.min(currentPage * pageSize, drillRows.length)} of {formatNumber(drillRows.length)} students
                        </span>
                        <div className="flex gap-2">
                            <Button variant="secondary" size="sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={currentPage <= 1}>
                                Previous
                            </Button>
                            <Badge variant="neutral">Page {currentPage} of {totalPages}</Badge>
                            <Button variant="secondary" size="sm" onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={currentPage >= totalPages}>
                                Next
                            </Button>
                        </div>
                    </div>
                </Card>
            )}
        </div>
    );
};

export default PublishedResults;
