/**
 * Admin course setup utilities.
 *
 * Exports the bulk mounting card for Mount Courses, local resit setup cards
 * for Resit Workflow, and the clone-semester utility for Admin Tools.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Card, Select, Badge, EmptyState, HelpHint, Modal } from '../ui';
import SemesterSelect from './SemesterSelect';
import { getProgrammes, fetchSemesters } from '../../services/api';
import {
    generateTrailRegistrations,
    type TrailGenerationResponse,
} from '../../services/api/automationService';
import {
    cloneSemesterSetup,
    type CloneSemesterResponse,
    type ResitWorkflowSetupResponse,
} from '../../services/api/orchestration';
import {
    usePreviewBulkMount,
    useBulkMountCourses,
    useCloneResitOfferings,
    useSetupResitWorkflow,
} from '../../hooks/queries/useMounting';
import type {
    MountPreviewResponse,
    MountResult,
} from '../../services/api/orchestration';
import { useActiveSession } from '../../hooks/useActiveSession';
import type { Semester } from '../../types';

const LEVEL_OPTIONS = [
    { value: '100', label: 'Level 100' },
    { value: '200', label: 'Level 200' },
    { value: '300', label: 'Level 300' },
    { value: '400', label: 'Level 400' },
];

interface BulkMountPanelProps {
    includeCloneSemester?: boolean;
    semesters?: Semester[];
    academicSessionId?: string;
    selectedSemesterId?: string;
    onSemesterChange?: (id: string) => void;
    onMountComplete?: () => void | Promise<void>;
}

interface MountByProgrammeLevelCardProps {
    regularSemesters: Semester[];
    selectedSemesterId?: string;
    onSemesterChange?: (id: string) => void;
    onMountComplete?: () => void | Promise<void>;
}

interface ResitWorkflowCardsProps {
    regularSemesters: Semester[];
    resitSemesters: Semester[];
}

export default function BulkMountPanel({
    includeCloneSemester = false,
    semesters: providedSemesters,
    academicSessionId,
    selectedSemesterId,
    onSemesterChange,
    onMountComplete,
}: BulkMountPanelProps) {
    const { activeSession } = useActiveSession();
    const programmesQ = useQuery({
        queryKey: ['programmes'],
        queryFn: () => getProgrammes(),
        placeholderData: keepPreviousData,
    });
    const semestersQ = useQuery({
        queryKey: ['semesters', 'all'],
        queryFn: () => fetchSemesters(),
        enabled: !providedSemesters || providedSemesters.length === 0,
        placeholderData: keepPreviousData,
    });

    const allSemesters = providedSemesters?.length ? providedSemesters : semestersQ.data ?? [];
    const sessionFilterId = academicSessionId || activeSession?.id || '';
    const semesters = useMemo(
        () => sessionFilterId
            ? allSemesters.filter((s) => String(s.academicSession) === String(sessionFilterId))
            : allSemesters,
        [sessionFilterId, allSemesters],
    );
    const regularSemesters = useMemo(
        () => semesters.filter((s) => s.semesterType === 'REGULAR'),
        [semesters],
    );
    const resitSemesters = useMemo(
        () => semesters.filter((s) => s.semesterType === 'RESIT'),
        [semesters],
    );

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <MountByProgrammeLevelForm
                programmes={programmesQ.data ?? []}
                programmesRefreshing={programmesQ.isFetching}
                programmesError={programmesQ.isError}
                onRetryProgrammes={() => programmesQ.refetch()}
                regularSemesters={regularSemesters}
                selectedSemesterId={selectedSemesterId}
                onSemesterChange={onSemesterChange}
                onMountComplete={onMountComplete}
            />
            <ResitSetupCard
                regularSemesters={regularSemesters}
                resitSemesters={resitSemesters}
            />
            {includeCloneSemester && <CloneSemesterCard semesters={semesters} />}
        </div>
    );
}

export function MountByProgrammeLevelCard({
    regularSemesters,
    selectedSemesterId,
    onSemesterChange,
    onMountComplete,
}: MountByProgrammeLevelCardProps) {
    const programmesQ = useQuery({
        queryKey: ['programmes'],
        queryFn: () => getProgrammes(),
        placeholderData: keepPreviousData,
    });

    return (
        <MountByProgrammeLevelForm
            programmes={programmesQ.data ?? []}
            programmesRefreshing={programmesQ.isFetching}
            programmesError={programmesQ.isError}
            onRetryProgrammes={() => programmesQ.refetch()}
            regularSemesters={regularSemesters}
            selectedSemesterId={selectedSemesterId}
            onSemesterChange={onSemesterChange}
            onMountComplete={onMountComplete}
        />
    );
}

export function ResitWorkflowCards({
    regularSemesters,
    resitSemesters,
}: ResitWorkflowCardsProps) {
    return (
        <div className="space-y-6">
            <ResitSetupCard
                regularSemesters={regularSemesters}
                resitSemesters={resitSemesters}
            />
        </div>
    );
}

export function CloneSemesterSetupUtility() {
    const semestersQ = useQuery({
        queryKey: ['semesters', 'all'],
        queryFn: () => fetchSemesters(),
        placeholderData: keepPreviousData,
    });
    return <CloneSemesterCard semesters={semestersQ.data ?? []} />;
}

function MountByProgrammeLevelForm({
    programmes,
    programmesRefreshing = false,
    programmesError = false,
    onRetryProgrammes,
    regularSemesters,
    selectedSemesterId,
    onSemesterChange,
    onMountComplete,
}: {
    programmes: Array<{ id: string; name: string }>;
    programmesRefreshing?: boolean;
    programmesError?: boolean;
    onRetryProgrammes?: () => void;
    regularSemesters: Semester[];
    selectedSemesterId?: string;
    onSemesterChange?: (id: string) => void;
    onMountComplete?: () => void | Promise<void>;
}) {
    const [programmeId, setProgrammeId] = useState('');
    const [localSemesterId, setLocalSemesterId] = useState('');
    const [level, setLevel] = useState<string>('100');
    const [preview, setPreview] = useState<MountPreviewResponse | null>(null);
    const [commitResult, setCommitResult] = useState<MountResult | null>(null);

    const { activeSemester } = useActiveSession();
    const isSemesterControlled = selectedSemesterId !== undefined;
    const semesterId = isSemesterControlled ? (selectedSemesterId ?? '') : localSemesterId;
    const setSemesterId = isSemesterControlled ? onSemesterChange : setLocalSemesterId;

    // Pre-select the active REGULAR semester once on first non-null read so
    // the operator's choice survives any re-fetch (P4 contract).
    useEffect(() => {
        if (isSemesterControlled) return;
        if (localSemesterId && !regularSemesters.some((s) => String(s.id) === String(localSemesterId))) {
            setLocalSemesterId('');
            return;
        }
        if (localSemesterId) return;
        if (
            activeSemester
            && activeSemester.semesterType === 'REGULAR'
            && regularSemesters.some((s) => String(s.id) === String(activeSemester.id))
        ) {
            setLocalSemesterId(String(activeSemester.id));
            return;
        }
        if (regularSemesters[0]) setLocalSemesterId(String(regularSemesters[0].id));
    }, [activeSemester, isSemesterControlled, localSemesterId, regularSemesters]);

    const previewMut = usePreviewBulkMount();
    const mountMut = useBulkMountCourses();
    const canPreview = !!programmeId && !!semesterId;
    const hasProgrammeCourseMappings = preview
        ? preview.toMount.length + preview.alreadyMounted.length > 0
        : false;

    const onPreview = () => {
        setCommitResult(null);
        previewMut.mutate(
            {
                programmeId: Number(programmeId),
                semesterId: Number(semesterId),
                level: Number(level),
            },
            { onSuccess: setPreview },
        );
    };

    const onConfirm = () => {
        if (!preview) return;
        mountMut.mutate(
            {
                programmeId: preview.programmeId,
                semesterId: preview.semesterId,
                level: preview.level,
            },
            {
                onSuccess: async (r) => {
                    setCommitResult(r);
                    setPreview(null);
                    await Promise.resolve(onMountComplete?.());
                },
            },
        );
    };

    return (
        <Card className="p-6 space-y-4">
            <div>
                <h3 className="font-bold text-lg inline-flex items-center gap-2">
                    Mount by Programme & Level
                    {programmesRefreshing && <i className="fa-solid fa-spinner fa-spin text-xs text-brand-600" aria-label="Refreshing programmes" />}
                    <HelpHint content="Mount every course defined in ProgrammeCourse for the chosen programme, semester and level. Idempotent -- existing offerings are skipped." />
                </h3>
                <p className="text-sm text-slate-500">Mount a programme's full course list into one semester slot.</p>
            </div>

            {programmesError && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/20 dark:text-red-300">
                    <span>Could not load programmes.</span>
                    <button type="button" className="font-semibold underline" onClick={onRetryProgrammes}>Retry</button>
                </div>
            )}

            {!semesterId && (
                <EmptyState
                    icon="fa-solid fa-calendar-days"
                    title="Select a semester to begin mounting courses."
                    description="Use the Academic Year and Semester selectors above, then choose a programme and level for bulk mounting."
                />
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Select
                    label="Programme"
                    value={programmeId}
                    onChange={(e) => setProgrammeId(e.target.value)}
                    placeholder="Select..."
                    options={programmes.map((p) => ({ value: p.id, label: p.name }))}
                />
                <SemesterSelect
                    label="Semester"
                    value={semesterId}
                    onChange={setSemesterId ?? (() => undefined)}
                    semesters={regularSemesters}
                    disabled={isSemesterControlled && !onSemesterChange}
                    helpHint="REGULAR semester to mount this programme's courses into. Pre-selected to the currently active REGULAR semester."
                />
                <Select
                    label="Level"
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    options={LEVEL_OPTIONS}
                />
            </div>

            <div className="flex gap-2 items-center">
                <Button
                    onClick={onPreview}
                    disabled={!canPreview || previewMut.isPending}
                    variant="secondary"
                >
                    {previewMut.isPending ? 'Previewing...' : 'Preview'}
                </Button>
                <Button
                    onClick={onConfirm}
                    disabled={!preview || preview.totalToMount === 0 || mountMut.isPending}
                >
                    {mountMut.isPending ? 'Mounting...' : `Confirm Mount (${preview?.totalToMount ?? 0})`}
                </Button>
                <HelpHint content="Preview lists every offering that would be created. Confirm Mount writes them -- already-mounted offerings are skipped." />
            </div>

            {previewMut.error && (
                <p className="text-sm text-red-600">
                    {(previewMut.error as Error).message}
                </p>
            )}

            {preview && (
                <div className="border rounded-md p-3 space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="font-semibold">
                            {preview.semesterLabel} -- Level {preview.level}
                        </span>
                        <div className="flex gap-2">
                            <Badge variant="success">To mount: {preview.toMount.length}</Badge>
                            <Badge variant="neutral">
                                Already mounted: {preview.alreadyMounted.length}
                            </Badge>
                        </div>
                    </div>
                    {preview.toMount.length === 0 ? (
                        <EmptyState
                            title={hasProgrammeCourseMappings ? 'Nothing to mount' : 'No ProgrammeCourse mappings'}
                            description={hasProgrammeCourseMappings
                                ? 'Every ProgrammeCourse at this level is already mounted for the semester.'
                                : 'No ProgrammeCourse records exist for this programme and level. Add mappings before bulk mounting.'}
                        />
                    ) : (
                        <ul className="text-sm divide-y">
                            {preview.toMount.map((e) => (
                                <li key={e.courseCode} className="py-1 flex justify-between">
                                    <span>{e.courseCode} -- {e.courseName}</span>
                                    <span className="text-slate-500">{e.creditHours} cr</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}

            {commitResult && (
                <div className="text-sm text-green-700">
                    Created {commitResult.created.length} offering(s); skipped{' '}
                    {commitResult.skipped.length}.
                </div>
            )}
        </Card>
    );
}

function ResitSetupCard({
    regularSemesters,
    resitSemesters,
}: {
    regularSemesters: Semester[];
    resitSemesters: Semester[];
}) {
    const [regularId, setRegularId] = useState('');
    const [preview, setPreview] = useState<ResitWorkflowSetupResponse | null>(null);
    const [commitResult, setCommitResult] = useState<ResitWorkflowSetupResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    const setupMut = useSetupResitWorkflow();
    const { activeSemester } = useActiveSession();

    useEffect(() => {
        if (regularId && !regularSemesters.some((s) => String(s.id) === String(regularId))) {
            setRegularId('');
            setPreview(null);
            return;
        }
        if (regularId) return;
        if (
            activeSemester
            && activeSemester.semesterType === 'REGULAR'
            && regularSemesters.some((s) => String(s.id) === String(activeSemester.id))
        ) {
            setRegularId(String(activeSemester.id));
            return;
        }
        if (regularSemesters[0]) setRegularId(String(regularSemesters[0].id));
    }, [activeSemester, regularId, regularSemesters]);

    const selectedRegular = regularSemesters.find((s) => String(s.id) === String(regularId));
    const matchingResit = selectedRegular
        ? resitSemesters.find((s) => String(s.parentSemester) === String(selectedRegular.id))
        : undefined;
    const busy = setupMut.isPending;

    const onPreview = async () => {
        if (!regularId) return;
        setError(null);
        setCommitResult(null);
        try {
            const result = await setupMut.mutateAsync({
                regularSemesterId: Number(regularId),
                dryRun: true,
            });
            setPreview(result);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to preview resit setup.');
        }
    };

    const onConfirm = async () => {
        if (!regularId || !preview) return;
        setError(null);
        try {
            const result = await setupMut.mutateAsync({
                regularSemesterId: Number(regularId),
                dryRun: false,
            });
            setCommitResult(result);
            setPreview(null);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to set up resit.');
        }
    };

    return (
        <Card className="p-6 space-y-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div>
                    <h3 className="font-bold text-lg inline-flex items-center gap-2">
                        Set Up Resit
                        <HelpHint content="Preview and run the complete resit setup: clone missing resit offerings and create resit registrations for students with published failed results." />
                    </h3>
                    <p className="text-sm text-slate-500">
                        Select the regular semester, preview the affected students and courses, then confirm once.
                    </p>
                </div>
                <Badge variant={matchingResit ? 'success' : 'warning'}>
                    {matchingResit ? 'RESIT SLOT READY' : 'RESIT SLOT NEEDED'}
                </Badge>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <SemesterSelect
                    label="Regular semester"
                    value={regularId}
                    onChange={(value) => {
                        setRegularId(value);
                        setPreview(null);
                        setCommitResult(null);
                    }}
                    semesters={regularSemesters}
                    helpHint="Source REGULAR semester whose failed published results will be used for resit setup."
                />
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-900/50">
                    <p className="text-xs font-bold uppercase text-slate-500">Matching resit semester</p>
                    <p className="mt-1 text-sm font-semibold text-slate-800 dark:text-slate-100">
                        {matchingResit?.label ?? 'Create the matching resit semester slot first'}
                    </p>
                    {!matchingResit && (
                        <a
                            href="#period"
                            className="mt-2 inline-flex text-xs font-bold text-brand-700 hover:text-brand-900"
                        >
                            Go to semester setup
                        </a>
                    )}
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <Button
                    onClick={onPreview}
                    disabled={!regularId || !matchingResit || busy}
                    loading={busy && !preview}
                    icon="fa-solid fa-magnifying-glass-chart"
                >
                    Preview Resit Setup
                </Button>
                <HelpHint content="Preview is read-only. Confirming writes the cloned offerings, resit mounts, registrations, notifications, and audit log in one backend transaction." />
            </div>

            {error && <p className="text-sm text-red-600">{error}</p>}

            {commitResult && (
                <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
                    Set up complete: cloned {(commitResult.offeringsCloned ?? []).length} offering(s), created{' '}
                    {(commitResult.mountsCreated ?? []).length} resit mount(s), and created{' '}
                    {(commitResult.registrationsCreated ?? []).length} registration(s).
                    {commitResult.unverifiedServiceSources > 0 && (
                        <p className="mt-2">{`${commitResult.unverifiedServiceSources} failed result(s) had no verified service-course source.`}</p>
                    )}
                    <a href="/resit-management" className="ml-2 font-bold underline">Open Resit Management</a>
                </div>
            )}

            <Modal
                isOpen={!!preview}
                onClose={() => setPreview(null)}
                title="Preview Resit Setup"
                size="full"
                footer={(
                    <>
                        <Button variant="outline" onClick={() => setPreview(null)} disabled={busy}>
                            Cancel
                        </Button>
                        <Button
                            onClick={onConfirm}
                            disabled={!preview || busy}
                            loading={busy}
                            icon="fa-solid fa-check"
                        >
                            Confirm Setup
                        </Button>
                    </>
                )}
            >
                {preview && (
                    <div className="space-y-5">
                        <div className="grid gap-3 md:grid-cols-4">
                            <PreviewMetric label="Offerings to clone" value={preview.offeringsToCloneCount} />
                            <PreviewMetric label="Already present" value={preview.offeringsAlreadyExistCount} />
                            <PreviewMetric label="Students affected" value={preview.studentsWithFailures} />
                            <PreviewMetric label="Resit registrations" value={preview.registrationsToCreate} />
                        </div>

                        <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-700">
                            <p className="text-sm font-bold text-slate-900 dark:text-white">
                                {preview.regularSemester.label} → {preview.resitSemester.label}
                            </p>
                            <p className="mt-1 text-xs text-slate-500">
                                {preview.failedCourseCount} failed course(s) found. Existing offerings and registrations are skipped.
                            </p>
                            {preview.unverifiedServiceSources > 0 && (
                                <p className="mt-2 text-sm">{`${preview.unverifiedServiceSources} failed result(s) had no verified service-course source.`}</p>
                            )}
                        </div>

                        {preview.students.length === 0 ? (
                            <EmptyState
                                icon="fa-solid fa-circle-check"
                                title="No failed students found"
                                description="There are no published failed results to convert into resit registrations for this semester."
                            />
                        ) : (
                            <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                                <div className="max-h-[360px] overflow-auto">
                                    <table className="w-full text-left text-sm">
                                        <thead className="sticky top-0 bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                                            <tr>
                                                <th className="px-4 py-3">Student ID</th>
                                                <th className="px-4 py-3">Student Name</th>
                                                <th className="px-4 py-3">Failed Courses</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                                            {preview.students.map((student) => (
                                                <tr key={student.studentPk}>
                                                    <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">{student.studentId}</td>
                                                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{student.studentName}</td>
                                                    <td className="px-4 py-3">
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {student.failedCourses.map((course) => (
                                                                <Badge
                                                                    key={`${student.studentPk}-${course.courseCode}`}
                                                                    variant={course.registrationExisting ? 'neutral' : 'warning'}
                                                                >
                                                                    {course.courseCode}{course.registrationExisting ? ' SKIP' : ''}
                                                                </Badge>
                                                            ))}
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </Modal>
        </Card>
    );
}

function PreviewMetric({ label, value }: { label: string; value: number }) {
    return (
        <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
            <p className="text-xs font-bold uppercase text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-black text-brand-900 dark:text-white">{value}</p>
        </div>
    );
}

function CloneResitCard({
    regularSemesters,
    resitSemesters,
}: {
    regularSemesters: Semester[];
    resitSemesters: Semester[];
}) {
    const [regularId, setRegularId] = useState('');
    const [resitId, setResitId] = useState('');
    const [commitResult, setCommitResult] = useState<MountResult | null>(null);
    const cloneMut = useCloneResitOfferings();

    const { activeSemester } = useActiveSession();

    // Pre-select active REGULAR + its matching RESIT semester.
    useEffect(() => {
        if (regularId && !regularSemesters.some((s) => String(s.id) === String(regularId))) {
            setRegularId('');
            setResitId('');
            return;
        }
        if (regularId) return;
        if (
            activeSemester
            && activeSemester.semesterType === 'REGULAR'
            && regularSemesters.some((s) => String(s.id) === String(activeSemester.id))
        ) {
            setRegularId(String(activeSemester.id));
            return;
        }
        if (regularSemesters[0]) setRegularId(String(regularSemesters[0].id));
    }, [activeSemester, regularId, regularSemesters]);

    useEffect(() => {
        if (!regularId) {
            if (resitId) setResitId('');
            return;
        }
        const match = resitSemesters.find((s) => String(s.parentSemester) === String(regularId));
        if (match && String(match.id) !== resitId) setResitId(String(match.id));
        if (!match && resitId) setResitId('');
    }, [regularId, resitId, resitSemesters]);

    const onConfirm = () => {
        if (!regularId || !resitId) return;
        setCommitResult(null);
        cloneMut.mutate(
            {
                regularSemesterId: Number(regularId),
                resitSemesterId: Number(resitId),
            },
            { onSuccess: setCommitResult },
        );
    };

    return (
        <Card className="p-6 space-y-4">
            <div>
                <h3 className="font-bold text-lg inline-flex items-center gap-2">
                    Clone Resit Offerings
                    <HelpHint content="Copy every Regular CourseOffering into the matching Resit semester. Re-running is a no-op (Rule 8)." />
                </h3>
                <p className="text-sm text-slate-500">Mirror Regular semester offerings into the corresponding Resit slot.</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <SemesterSelect
                    label="Regular semester"
                    value={regularId}
                    onChange={setRegularId}
                    semesters={regularSemesters}
                    helpHint="Source REGULAR semester whose CourseOffering rows will be cloned."
                />
                <SemesterSelect
                    label="Resit semester"
                    value={resitId}
                    onChange={setResitId}
                    semesters={resitSemesters}
                    helpHint="Target RESIT semester that will receive the cloned offerings. Pre-selected to the matching child of the chosen Regular semester."
                />
            </div>

            <div className="flex gap-2 items-center">
                <Button
                    onClick={onConfirm}
                    disabled={!regularId || !resitId || cloneMut.isPending}
                >
                    {cloneMut.isPending ? 'Cloning...' : 'Clone Offerings'}
                </Button>
                <HelpHint content="Copies every regular CourseOffering into the matching resit semester. Re-running is a no-op." />
            </div>

            {cloneMut.error && (
                <p className="text-sm text-red-600">
                    {(cloneMut.error as Error).message}
                </p>
            )}

            {commitResult && (
                <div className="text-sm text-green-700">
                    Cloned {commitResult.created.length} offering(s); skipped{' '}
                    {commitResult.skipped.length}.
                </div>
            )}
        </Card>
    );
}

function CloneSemesterCard({ semesters }: { semesters: Semester[] }) {
    const [sourceId, setSourceId] = useState('');
    const [targetId, setTargetId] = useState('');
    const [includeOfferings, setIncludeOfferings] = useState(true);
    const [includeFees, setIncludeFees] = useState(true);
    const [includeConfig, setIncludeConfig] = useState(true);
    const [preview, setPreview] = useState<CloneSemesterResponse | null>(null);
    const [commitResult, setCommitResult] = useState<CloneSemesterResponse | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const canRun = !!sourceId && !!targetId && sourceId !== targetId;

    const onPreview = async () => {
        setError(null);
        setCommitResult(null);
        setBusy(true);
        try {
            const r = await cloneSemesterSetup({
                sourceSemesterId: Number(sourceId),
                targetSemesterId: Number(targetId),
                includeOfferings, includeFees, includeConfig,
                dryRun: true,
            });
            setPreview(r);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Preview failed.');
        } finally {
            setBusy(false);
        }
    };

    const onConfirm = async () => {
        if (!preview) return;
        setBusy(true);
        try {
            const r = await cloneSemesterSetup({
                sourceSemesterId: Number(sourceId),
                targetSemesterId: Number(targetId),
                includeOfferings, includeFees, includeConfig,
                dryRun: false,
            });
            setCommitResult(r);
            setPreview(null);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Commit failed.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card className="p-6 space-y-4">
            <div>
                <h3 className="font-bold text-lg inline-flex items-center gap-2">
                    Clone Semester Setup
                    <HelpHint content="Copy course offerings, fee items and academic config from a previous semester into a new one. Existing rows in the target are never overwritten." />
                </h3>
                <p className="text-sm text-slate-500">Bring forward a whole semester's setup to bootstrap a new period.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <SemesterSelect
                    label="Source semester"
                    value={sourceId}
                    onChange={setSourceId}
                    semesters={semesters}
                    helpHint="Semester to copy offerings, fee items and config from."
                />
                <SemesterSelect
                    label="Target semester"
                    value={targetId}
                    onChange={setTargetId}
                    semesters={semesters}
                    helpHint="Semester to copy into. Existing rows are never overwritten."
                />
            </div>
            <div className="flex flex-wrap gap-4 text-xs">
                <label className="flex items-center gap-1">
                    <input type="checkbox" checked={includeOfferings} onChange={(e) => setIncludeOfferings(e.target.checked)} className="accent-brand-600" /> Offerings
                </label>
                <label className="flex items-center gap-1">
                    <input type="checkbox" checked={includeFees} onChange={(e) => setIncludeFees(e.target.checked)} className="accent-brand-600" /> Fee items
                </label>
                <label className="flex items-center gap-1">
                    <input type="checkbox" checked={includeConfig} onChange={(e) => setIncludeConfig(e.target.checked)} className="accent-brand-600" /> Academic config
                </label>
                <HelpHint content="Pick which categories of data to copy from source -> target. Defaults to all three." />
            </div>
            <div className="flex gap-2 items-center">
                <Button variant="secondary" disabled={!canRun || busy} onClick={onPreview}>
                    {busy && !preview ? 'Previewing...' : 'Preview'}
                </Button>
                <Button disabled={!preview || busy} onClick={onConfirm}>
                    {busy && !!preview ? 'Cloning...' : 'Clone'}
                </Button>
                <HelpHint content="Preview lists what would be created in the target. Clone executes the copy -- existing rows are never overwritten." />
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            {preview && (
                <div className="text-xs text-slate-600 dark:text-slate-300 border-t pt-2 space-y-1">
                    <div>Offerings to create: <span className="font-mono">{preview.offerings.toCreate.length}</span> - already present: <span className="font-mono">{preview.offerings.alreadyPresent.length}</span></div>
                    <div>Fee items to create: <span className="font-mono">{preview.fees.toCreate.length}</span> - already present: <span className="font-mono">{preview.fees.alreadyPresent.length}</span></div>
                    <div>Config: {preview.config.toCreate ? 'will be cloned' : preview.config.alreadyPresent ? 'already present' : 'no source config'}</div>
                </div>
            )}
            {commitResult && (
                <div className="text-xs text-emerald-700 dark:text-emerald-400 border-t pt-2">
                    Cloned {(commitResult.createdOfferings ?? []).length} offering(s),{' '}
                    {(commitResult.createdFees ?? []).length} fee item(s), config={String(commitResult.createdConfig)}.
                </div>
            )}
        </Card>
    );
}

function TrailGenerationCard({
    regularSemesters,
    resitSemesters,
}: {
    regularSemesters: Semester[];
    resitSemesters: Semester[];
}) {
    const [sourceSemId, setSourceSemId] = useState('');
    const [targetSemId, setTargetSemId] = useState('');
    const [venue, setVenue] = useState('TBD');
    const [preview, setPreview] = useState<TrailGenerationResponse | null>(null);
    const [commitResult, setCommitResult] = useState<TrailGenerationResponse | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const { activeSemester } = useActiveSession();

    // Pre-select active REGULAR as source + matching RESIT as target.
    useEffect(() => {
        if (sourceSemId && !regularSemesters.some((s) => String(s.id) === String(sourceSemId))) {
            setSourceSemId('');
            setTargetSemId('');
            return;
        }
        if (sourceSemId) return;
        if (
            activeSemester
            && activeSemester.semesterType === 'REGULAR'
            && regularSemesters.some((s) => String(s.id) === String(activeSemester.id))
        ) {
            setSourceSemId(String(activeSemester.id));
            return;
        }
        if (regularSemesters[0]) setSourceSemId(String(regularSemesters[0].id));
    }, [activeSemester, regularSemesters, sourceSemId]);

    useEffect(() => {
        if (!sourceSemId) {
            if (targetSemId) setTargetSemId('');
            return;
        }
        const match = resitSemesters.find((s) => String(s.parentSemester) === String(sourceSemId));
        if (match && String(match.id) !== targetSemId) setTargetSemId(String(match.id));
        if (!match && targetSemId) setTargetSemId('');
    }, [sourceSemId, targetSemId, resitSemesters]);

    const canRun = !!sourceSemId.trim() && !!targetSemId.trim();

    const onPreview = async () => {
        setError(null);
        setCommitResult(null);
        setBusy(true);
        try {
            const r = await generateTrailRegistrations({
                sourceSemesterId: sourceSemId.trim(),
                targetSemesterId: targetSemId.trim(),
                targetVenue: venue || 'TBD',
                dryRun: true,
            });
            setPreview(r);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Preview failed.');
        } finally {
            setBusy(false);
        }
    };

    const onConfirm = async () => {
        if (!preview) return;
        setBusy(true);
        try {
            const r = await generateTrailRegistrations({
                sourceSemesterId: sourceSemId.trim(),
                targetSemesterId: targetSemId.trim(),
                targetVenue: venue || 'TBD',
                dryRun: false,
            });
            setCommitResult(r);
            setPreview(null);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Commit failed.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card className="p-6 space-y-4">
            <div>
                <h3 className="font-bold text-lg inline-flex items-center gap-2">
                    Generate Trail Registrations
                    <HelpHint content="Identifies PUBLISHED failed results (grade E/F) in the source REGULAR semester and pre-mounts a resit + registers each failing student into the target RESIT semester. Idempotent." />
                </h3>
                <p className="text-sm text-slate-500">Auto-enrol students with failed grades into their resit semester.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <SemesterSelect
                    label="Source (Regular)"
                    value={sourceSemId}
                    onChange={setSourceSemId}
                    semesters={regularSemesters}
                    helpHint="REGULAR semester whose PUBLISHED failed results will be promoted to trails."
                />
                <SemesterSelect
                    label="Target (Resit)"
                    value={targetSemId}
                    onChange={setTargetSemId}
                    semesters={resitSemesters}
                    helpHint="RESIT semester that will receive the trail registrations + mounts."
                />
                <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                        <span className="inline-flex items-center gap-1.5">
                            Venue
                            <HelpHint content="Free-text venue label stored on each generated trail registration. Defaults to TBD." />
                        </span>
                    </label>
                    <input
                        value={venue}
                        onChange={(e) => setVenue(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                </div>
            </div>
            <div className="flex gap-2 items-center">
                <Button variant="secondary" disabled={!canRun || busy} onClick={onPreview}>
                    {busy && !preview ? 'Previewing...' : 'Preview'}
                </Button>
                <Button disabled={!preview || preview.registrationsToCreate === 0 || busy} onClick={onConfirm}>
                    {busy && !!preview ? 'Generating...' : `Generate (${preview?.registrationsToCreate ?? 0})`}
                </Button>
                <HelpHint content="Preview lists every failed result + the registrations that would be created. Generate writes them -- idempotent on re-run." />
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            {preview && (
                <div className="text-xs text-slate-600 dark:text-slate-300 border-t pt-2">
                    Failed results: <span className="font-mono">{preview.failedResultCount}</span> -
                    Distinct courses: <span className="font-mono">{preview.distinctCourses}</span> -
                    Mounts to create: <span className="font-mono">{preview.mountsToCreate}</span> -
                    Registrations to create: <span className="font-mono">{preview.registrationsToCreate}</span>
                </div>
            )}
            {commitResult && (
                <div className="text-xs text-emerald-700 dark:text-emerald-400 border-t pt-2">
                    Created {(commitResult.createdMounts ?? []).length} mount(s) and{' '}
                    {(commitResult.createdRegistrations ?? []).length} registration(s). Audit log entry written.
                </div>
            )}
        </Card>
    );
}
