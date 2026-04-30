/**
 * Admin bulk-mount panel.
 *
 * Two-step workflow mandated by Rule 7 (ProgrammeCourse level data is
 * incomplete → always require an explicit level + preview before write).
 * Renders two cards: bulk-mount-by-programme/level, and clone-regular→resit.
 */

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Card, Select, Badge, EmptyState } from '../ui';
import { getProgrammes, fetchSemesters } from '../../services/api';
import {
    generateTrailRegistrations,
    type TrailGenerationResponse,
} from '../../services/api/automationService';
import {
    cloneSemesterSetup,
    type CloneSemesterResponse,
} from '../../services/api/orchestration';
import {
    usePreviewBulkMount,
    useBulkMountCourses,
    useCloneResitOfferings,
} from '../../hooks/queries/useMounting';
import type {
    MountPreviewResponse,
    MountResult,
} from '../../services/api/orchestration';

const LEVEL_OPTIONS = [
    { value: '100', label: 'Level 100' },
    { value: '200', label: 'Level 200' },
    { value: '300', label: 'Level 300' },
    { value: '400', label: 'Level 400' },
];

export default function BulkMountPanel() {
    const programmesQ = useQuery({
        queryKey: ['programmes'],
        queryFn: () => getProgrammes(),
    });
    const semestersQ = useQuery({
        queryKey: ['semesters', 'all'],
        queryFn: () => fetchSemesters(),
    });

    const regularSemesters = useMemo(
        () => (semestersQ.data ?? []).filter((s) => s.semesterType === 'REGULAR'),
        [semestersQ.data],
    );
    const resitSemesters = useMemo(
        () => (semestersQ.data ?? []).filter((s) => s.semesterType === 'RESIT'),
        [semestersQ.data],
    );

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <BulkMountCard
                programmes={programmesQ.data ?? []}
                semesters={regularSemesters}
            />
            <CloneResitCard
                regularSemesters={regularSemesters}
                resitSemesters={resitSemesters}
            />
            <TrailGenerationCard />
            <CloneSemesterCard semesters={[...regularSemesters, ...resitSemesters]} />
        </div>
    );
}

function BulkMountCard({
    programmes,
    semesters,
}: {
    programmes: Array<{ id: string; name: string }>;
    semesters: Array<{ id: string; label: string }>;
}) {
    const [programmeId, setProgrammeId] = useState('');
    const [semesterId, setSemesterId] = useState('');
    const [level, setLevel] = useState<string>('100');
    const [preview, setPreview] = useState<MountPreviewResponse | null>(null);
    const [commitResult, setCommitResult] = useState<MountResult | null>(null);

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
                onSuccess: (r) => {
                    setCommitResult(r);
                    setPreview(null);
                },
            },
        );
    };

    return (
        <Card className="p-6 space-y-4">
            <div>
                <h3 className="font-bold text-lg">Bulk Mount Courses</h3>
                <p className="text-sm text-slate-500">
                    Mount every course defined in <code>ProgrammeCourse</code> for the chosen
                    programme, semester, and level. Idempotent — existing offerings are skipped.
                </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Select
                    label="Programme"
                    value={programmeId}
                    onChange={(e) => setProgrammeId(e.target.value)}
                    placeholder="Select…"
                    options={programmes.map((p) => ({ value: p.id, label: p.name }))}
                />
                <Select
                    label="Semester"
                    value={semesterId}
                    onChange={(e) => setSemesterId(e.target.value)}
                    placeholder="Select…"
                    options={semesters.map((s) => ({ value: s.id, label: s.label }))}
                />
                <Select
                    label="Level"
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    options={LEVEL_OPTIONS}
                />
            </div>

            <div className="flex gap-2">
                <Button
                    onClick={onPreview}
                    disabled={!canPreview || previewMut.isPending}
                    variant="secondary"
                >
                    {previewMut.isPending ? 'Previewing…' : 'Preview'}
                </Button>
                <Button
                    onClick={onConfirm}
                    disabled={!preview || preview.totalToMount === 0 || mountMut.isPending}
                >
                    {mountMut.isPending ? 'Mounting…' : `Confirm Mount (${preview?.totalToMount ?? 0})`}
                </Button>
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
                            {preview.semesterLabel} — Level {preview.level}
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
                                    <span>{e.courseCode} — {e.courseName}</span>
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

function CloneResitCard({
    regularSemesters,
    resitSemesters,
}: {
    regularSemesters: Array<{ id: string; label: string }>;
    resitSemesters: Array<{ id: string; label: string }>;
}) {
    const [regularId, setRegularId] = useState('');
    const [resitId, setResitId] = useState('');
    const [commitResult, setCommitResult] = useState<MountResult | null>(null);
    const cloneMut = useCloneResitOfferings();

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
                <h3 className="font-bold text-lg">Clone Resit Offerings</h3>
                <p className="text-sm text-slate-500">
                    Copy every regular CourseOffering into the matching resit semester.
                    Re-running is a no-op (Rule 8).
                </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Select
                    label="Regular semester"
                    value={regularId}
                    onChange={(e) => setRegularId(e.target.value)}
                    placeholder="Select…"
                    options={regularSemesters.map((s) => ({ value: s.id, label: s.label }))}
                />
                <Select
                    label="Resit semester"
                    value={resitId}
                    onChange={(e) => setResitId(e.target.value)}
                    placeholder="Select…"
                    options={resitSemesters.map((s) => ({ value: s.id, label: s.label }))}
                />
            </div>

            <Button
                onClick={onConfirm}
                disabled={!regularId || !resitId || cloneMut.isPending}
            >
                {cloneMut.isPending ? 'Cloning…' : 'Clone Offerings'}
            </Button>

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

function CloneSemesterCard({ semesters }: { semesters: Array<{ id: string; label: string }> }) {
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
                <h3 className="font-bold text-lg">Clone Semester Setup</h3>
                <p className="text-sm text-slate-500">
                    Copy course offerings, fee items, and academic config from a previous
                    semester into a new one. Existing rows in the target are never overwritten.
                </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Select
                    label="Source semester"
                    value={sourceId}
                    onChange={(e) => setSourceId(e.target.value)}
                    placeholder="Select…"
                    options={semesters.map((s) => ({ value: s.id, label: s.label }))}
                />
                <Select
                    label="Target semester"
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                    placeholder="Select…"
                    options={semesters.map((s) => ({ value: s.id, label: s.label }))}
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
            </div>
            <div className="flex gap-2">
                <Button variant="secondary" disabled={!canRun || busy} onClick={onPreview}>
                    {busy && !preview ? 'Previewing…' : 'Preview'}
                </Button>
                <Button disabled={!preview || busy} onClick={onConfirm}>
                    {busy && !!preview ? 'Cloning…' : 'Clone'}
                </Button>
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            {preview && (
                <div className="text-xs text-slate-600 dark:text-slate-300 border-t pt-2 space-y-1">
                    <div>Offerings to create: <span className="font-mono">{preview.offerings.toCreate.length}</span> · already present: <span className="font-mono">{preview.offerings.alreadyPresent.length}</span></div>
                    <div>Fee items to create: <span className="font-mono">{preview.fees.toCreate.length}</span> · already present: <span className="font-mono">{preview.fees.alreadyPresent.length}</span></div>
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

function TrailGenerationCard() {
    const [sourceSemId, setSourceSemId] = useState('');
    const [targetSemId, setTargetSemId] = useState('');
    const [venue, setVenue] = useState('TBD');
    const [preview, setPreview] = useState<TrailGenerationResponse | null>(null);
    const [commitResult, setCommitResult] = useState<TrailGenerationResponse | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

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
                <h3 className="font-bold text-lg">Generate Trail Registrations</h3>
                <p className="text-sm text-slate-500">
                    Identifies PUBLISHED failed results (grade E/F) in the source semester and pre-mounts
                    a resit + registers each failing student into the target semester. Idempotent.
                </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="text-xs">
                    <span className="block text-slate-500 mb-1">Source semester_id</span>
                    <input
                        value={sourceSemId}
                        onChange={(e) => setSourceSemId(e.target.value)}
                        placeholder="e.g. 2024_2025_1"
                        className="w-full px-3 py-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
                    />
                </label>
                <label className="text-xs">
                    <span className="block text-slate-500 mb-1">Target semester_id</span>
                    <input
                        value={targetSemId}
                        onChange={(e) => setTargetSemId(e.target.value)}
                        placeholder="e.g. 2024_2025_1_RESIT"
                        className="w-full px-3 py-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
                    />
                </label>
                <label className="text-xs">
                    <span className="block text-slate-500 mb-1">Venue</span>
                    <input
                        value={venue}
                        onChange={(e) => setVenue(e.target.value)}
                        className="w-full px-3 py-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                    />
                </label>
            </div>
            <div className="flex gap-2">
                <Button variant="secondary" disabled={!canRun || busy} onClick={onPreview}>
                    {busy && !preview ? 'Previewing…' : 'Preview'}
                </Button>
                <Button disabled={!preview || preview.registrationsToCreate === 0 || busy} onClick={onConfirm}>
                    {busy && !!preview ? 'Generating…' : `Generate (${preview?.registrationsToCreate ?? 0})`}
                </Button>
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            {preview && (
                <div className="text-xs text-slate-600 dark:text-slate-300 border-t pt-2">
                    Failed results: <span className="font-mono">{preview.failedResultCount}</span> ·
                    Distinct courses: <span className="font-mono">{preview.distinctCourses}</span> ·
                    Mounts to create: <span className="font-mono">{preview.mountsToCreate}</span> ·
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
