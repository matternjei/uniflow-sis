/**
 * Admin batch-promotion panel.
 *
 * Preview → Confirm flow. Backend is idempotent (Rule 8); rerunning against
 * the same academic_session promotes zero students. Sessions are derived from
 * the semester list because AcademicSession is not exposed as a DRF viewset.
 */

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Card, Select, Badge, EmptyState, DataTable } from '../ui';
import { fetchSemesters } from '../../services/api';
import {
    usePreviewPromotion,
    usePromoteStudentsBatch,
} from '../../hooks/queries/usePromotion';
import type {
    PromotionPreviewResponse,
    PromotionResult,
} from '../../services/api/orchestration';

export default function BatchPromotionPanel() {
    const semestersQ = useQuery({
        queryKey: ['semesters', 'all'],
        queryFn: () => fetchSemesters(),
    });

    const sessions = useMemo(() => {
        const seen = new Map<string, string>();
        (semestersQ.data ?? []).forEach((s) => {
            if (!seen.has(s.academicSession)) {
                seen.set(s.academicSession, s.academicSessionLabel);
            }
        });
        return Array.from(seen.entries()).map(([id, label]) => ({ id, label }));
    }, [semestersQ.data]);

    const [sessionId, setSessionId] = useState('');
    const [preview, setPreview] = useState<PromotionPreviewResponse | null>(null);
    const [commitResult, setCommitResult] = useState<PromotionResult | null>(null);

    const previewMut = usePreviewPromotion();
    const promoteMut = usePromoteStudentsBatch();

    const onPreview = () => {
        setCommitResult(null);
        previewMut.mutate(
            { academic_session_id: Number(sessionId) },
            { onSuccess: setPreview },
        );
    };

    const onConfirm = () => {
        if (!preview) return;
        promoteMut.mutate(
            { academic_session_id: Number(sessionId) },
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
                <h3 className="font-bold text-lg">Batch Promote Students</h3>
                <p className="text-sm text-slate-500">
                    End-of-year bulk promotion. Preview lists every student eligible for next
                    year; confirm advances them and writes <code>StudentProgrammeYearHistory</code>.
                </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_auto] gap-3 items-end">
                <Select
                    label="Academic session"
                    value={sessionId}
                    onChange={(e) => setSessionId(e.target.value)}
                    placeholder="Select…"
                    options={sessions.map((s) => ({ value: s.id, label: s.label }))}
                />
                <Button
                    onClick={onPreview}
                    disabled={!sessionId || previewMut.isPending}
                    variant="secondary"
                >
                    {previewMut.isPending ? 'Previewing…' : 'Preview'}
                </Button>
                <Button
                    onClick={onConfirm}
                    disabled={!preview || preview.eligible_count === 0 || promoteMut.isPending}
                >
                    {promoteMut.isPending
                        ? 'Promoting…'
                        : `Confirm Promote (${preview?.eligible_count ?? 0})`}
                </Button>
            </div>

            {(previewMut.error || promoteMut.error) && (
                <p className="text-sm text-red-600">
                    {((previewMut.error ?? promoteMut.error) as Error).message}
                </p>
            )}

            {preview && (
                <div className="border rounded-md p-3 space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="font-semibold">{preview.academic_session}</span>
                        <Badge variant="info">Eligible: {preview.eligible_count}</Badge>
                    </div>
                    {preview.students.length === 0 ? (
                        <EmptyState
                            title="No eligible students"
                            description="Every student in this session is at the final year or already promoted."
                        />
                    ) : (
                        <DataTable
                            data={preview.students}
                            columns={[
                                { key: 'student_id', header: 'Student ID' },
                                { key: 'name', header: 'Name' },
                                {
                                    key: 'current_year',
                                    header: 'Current → New',
                                    render: (row) => `${row.current_year} → ${row.new_year}`,
                                },
                                {
                                    key: 'new_level',
                                    header: 'New level',
                                    render: (row) => (row.new_level ? `Level ${row.new_level}` : '—'),
                                },
                            ]}
                        />
                    )}
                </div>
            )}

            {commitResult && (
                <div className="text-sm text-green-700">
                    Promoted {commitResult.promoted.length} student(s); skipped{' '}
                    {commitResult.skipped.length}.
                </div>
            )}
        </Card>
    );
}
