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

    const onPreview = () => {
        setCommitResult(null);
        previewMut.mutate(
            {
                programme_id: Number(programmeId),
                semester_id: Number(semesterId),
                level: Number(level),
            },
            { onSuccess: setPreview },
        );
    };

    const onConfirm = () => {
        if (!preview) return;
        mountMut.mutate(
            {
                programme_id: preview.programme_id,
                semester_id: preview.semester_id,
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
                    disabled={!preview || preview.total_to_mount === 0 || mountMut.isPending}
                >
                    {mountMut.isPending ? 'Mounting…' : `Confirm Mount (${preview?.total_to_mount ?? 0})`}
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
                            {preview.semester_label} — Level {preview.level}
                        </span>
                        <div className="flex gap-2">
                            <Badge variant="success">To mount: {preview.to_mount.length}</Badge>
                            <Badge variant="neutral">
                                Already mounted: {preview.already_mounted.length}
                            </Badge>
                        </div>
                    </div>
                    {preview.to_mount.length === 0 ? (
                        <EmptyState
                            title="Nothing to mount"
                            description="Every ProgrammeCourse at this level is already mounted for the semester."
                        />
                    ) : (
                        <ul className="text-sm divide-y">
                            {preview.to_mount.map((e) => (
                                <li key={e.course_code} className="py-1 flex justify-between">
                                    <span>{e.course_code} — {e.course_name}</span>
                                    <span className="text-slate-500">{e.credit_hours} cr</span>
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
                regular_semester_id: Number(regularId),
                resit_semester_id: Number(resitId),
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
