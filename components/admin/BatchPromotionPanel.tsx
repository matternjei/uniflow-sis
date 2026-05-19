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
import {
    fetchAcademicSessions,
    getProgrammes,
    getResolvedPromotionRules,
    setAcademicSessionAttendanceBypass,
    setAcademicSessionResitWindow,
} from '../../services/api';
import {
    usePreviewPromotion,
    useBulkPromoteAllEligible,
} from '../../hooks/queries/usePromotion';
import type {
    PromotionPreviewResponse,
    BulkPromoteResponse,
} from '../../services/api/orchestration';
import { useAuth } from '../../context/AuthContext';
import { UserRole } from '../../types';

const RULE_LABELS: Record<string, string> = {
    cgpaWithdrawal: 'CGPA Withdrawal',
    cgpaRepeat: 'CGPA Repeat',
    cgpaPromotion: 'CGPA Promotion',
    cgpaGraduation: 'CGPA Graduation',
    failedCoursesRepeat: 'Failed Courses Repeat',
    failedCoursesWithdrawal: 'Failed Courses Withdrawal',
    carryForwardLimit: 'Carry-Forward Limit',
    attendanceDaysLimit: 'Attendance Days Limit',
};

const sourceLabel = (scope: string) => {
    if (scope === 'SYSTEM') return 'System Default';
    if (scope === 'PROGRAMME') return 'Programme Override';
    if (scope === 'SESSION') return 'Session Override';
    if (scope === 'PROGRAMME_FIELD') return 'Programme Graduation Minimum';
    return 'Built-in Default';
};

interface BatchPromotionPanelProps {
    sessionId?: string;
    onSessionChange?: (sessionId: string) => void;
}

export default function BatchPromotionPanel({ sessionId: controlledSessionId, onSessionChange }: BatchPromotionPanelProps = {}) {
    const { user } = useAuth();
    const isAdmin = user?.role === UserRole.ADMIN;
    const sessionsQ = useQuery({
        queryKey: ['academic-sessions', 'all'],
        queryFn: () => fetchAcademicSessions(),
    });
    const programmesQ = useQuery({
        queryKey: ['programmes'],
        queryFn: () => getProgrammes(),
        enabled: isAdmin,
    });

    const sessions = useMemo(() => {
        return (sessionsQ.data ?? []).map((session) => ({
            id: session.id,
            label: session.label,
            resitWindowClosed: !!session.resitWindowClosed,
            bypassAttendanceCheck: !!session.bypassAttendanceCheck,
        }));
    }, [sessionsQ.data]);

    const [localSessionId, setLocalSessionId] = useState('');
    const sessionId = controlledSessionId ?? localSessionId;
    const setSessionId = (value: string) => {
        if (onSessionChange) {
            onSessionChange(value);
        } else {
            setLocalSessionId(value);
        }
    };
    const [preview, setPreview] = useState<PromotionPreviewResponse | null>(null);
    const [commitResult, setCommitResult] = useState<BulkPromoteResponse | null>(null);
    const [rulesProgrammeId, setRulesProgrammeId] = useState('');
    const [windowBusy, setWindowBusy] = useState(false);
    const [attendanceBusy, setAttendanceBusy] = useState(false);

    const previewMut = usePreviewPromotion();
    const promoteMut = useBulkPromoteAllEligible();
    const selectedSession = sessions.find((s) => String(s.id) === String(sessionId));
    const resolvedRulesQ = useQuery({
        queryKey: ['promotion-rules', 'resolved', rulesProgrammeId, sessionId],
        queryFn: () => getResolvedPromotionRules({ programmeId: rulesProgrammeId, sessionId }),
        enabled: isAdmin && !!rulesProgrammeId && !!sessionId,
    });

    const onPreview = () => {
        setCommitResult(null);
        previewMut.mutate(
            { academicSessionId: Number(sessionId) },
            { onSuccess: setPreview },
        );
    };

    const onConfirm = () => {
        if (!preview) return;
        promoteMut.mutate(
            { academicSessionId: Number(sessionId), dryRun: false },
            {
                onSuccess: (r) => {
                    setCommitResult(r);
                    setPreview(null);
                },
            },
        );
    };

    const onToggleResitWindow = async () => {
        if (!selectedSession) return;
        setWindowBusy(true);
        try {
            await setAcademicSessionResitWindow(sessionId, !selectedSession.resitWindowClosed);
            await sessionsQ.refetch();
            setPreview(null);
            setCommitResult(null);
        } finally {
            setWindowBusy(false);
        }
    };

    const onToggleAttendanceBypass = async () => {
        if (!selectedSession) return;
        setAttendanceBusy(true);
        try {
            await setAcademicSessionAttendanceBypass(
                sessionId,
                !selectedSession.bypassAttendanceCheck,
            );
            await sessionsQ.refetch();
            setPreview(null);
            setCommitResult(null);
        } finally {
            setAttendanceBusy(false);
        }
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
                    disabled={!preview || preview.eligibleCount === 0 || promoteMut.isPending}
                >
                    {promoteMut.isPending
                        ? 'Promoting…'
                        : `Confirm Promote (${preview?.eligibleCount ?? 0})`}
                </Button>
            </div>

            {selectedSession && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-md border border-slate-200 dark:border-slate-700 p-3 text-sm">
                        <div>
                            <div className="font-semibold">Resit window</div>
                            <div className="text-slate-500">
                                {selectedSession.resitWindowClosed
                                    ? 'Closed. Failed main-result students can now be evaluated.'
                                    : 'Open. Failed main-result students wait until resits are finalized.'}
                            </div>
                        </div>
                        <Button
                            variant={selectedSession.resitWindowClosed ? 'secondary' : 'primary'}
                            onClick={onToggleResitWindow}
                            disabled={windowBusy}
                        >
                            {windowBusy
                                ? 'Updating...'
                                : selectedSession.resitWindowClosed
                                    ? 'Reopen Resit Window'
                                    : 'Close Resit Window'}
                        </Button>
                    </div>
                    {isAdmin && (
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50/60 dark:border-amber-900/60 dark:bg-amber-950/20 p-3 text-sm">
                            <div>
                                <div className="font-semibold text-amber-900 dark:text-amber-200">Attendance gate</div>
                                <div className="text-amber-700 dark:text-amber-300">
                                    {selectedSession.bypassAttendanceCheck
                                        ? 'Bypassed. Students without attendance can still be evaluated.'
                                        : 'Required. Tutors must record attendance before promotion evaluation.'}
                                </div>
                            </div>
                            <Button
                                variant={selectedSession.bypassAttendanceCheck ? 'secondary' : 'primary'}
                                onClick={onToggleAttendanceBypass}
                                disabled={attendanceBusy}
                            >
                                {attendanceBusy
                                    ? 'Updating...'
                                    : selectedSession.bypassAttendanceCheck
                                        ? 'Require Attendance'
                                        : 'Bypass Attendance'}
                            </Button>
                        </div>
                    )}
                </div>
            )}

            {isAdmin && sessionId && (
                <div className="rounded-md border border-slate-200 dark:border-slate-700 p-3 space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
                        <Select
                            label="Rules preview programme"
                            value={rulesProgrammeId}
                            onChange={(event) => setRulesProgrammeId(event.target.value)}
                            placeholder="Select programme"
                            options={(programmesQ.data ?? []).map((programme) => ({
                                value: String(programme.id),
                                label: programme.name,
                            }))}
                        />
                        <Button
                            variant="secondary"
                            disabled
                            icon="fa-solid fa-sliders"
                            className="pointer-events-none"
                        >
                            Resolved Rules
                        </Button>
                    </div>
                    {resolvedRulesQ.data && (
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2 text-xs">
                            {resolvedRulesQ.data.rules.map((rule) => (
                                <div key={rule.key} className="rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 p-2">
                                    <div className="font-semibold text-slate-700 dark:text-slate-200">
                                        {RULE_LABELS[rule.key] ?? rule.key}
                                    </div>
                                    <div className="font-mono text-slate-900 dark:text-white">{String(rule.value)}</div>
                                    <div className="text-slate-500">{sourceLabel(rule.source.scope)}</div>
                                </div>
                            ))}
                        </div>
                    )}
                    {resolvedRulesQ.error && (
                        <p className="text-sm text-red-600">{(resolvedRulesQ.error as Error).message}</p>
                    )}
                </div>
            )}

            {(previewMut.error || promoteMut.error) && (
                <p className="text-sm text-red-600">
                    {((previewMut.error ?? promoteMut.error) as Error).message}
                </p>
            )}

            {preview && (
                <div className="border rounded-md p-3 space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="font-semibold">{preview.academicSession}</span>
                        <Badge variant="info">Eligible: {preview.eligibleCount}</Badge>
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
                                { key: 'studentId', header: 'Student ID' },
                                { key: 'name', header: 'Name' },
                                {
                                    key: 'currentYear',
                                    header: 'Current → New',
                                    render: (row) => `${row.currentYear} → ${row.newYear}`,
                                },
                                {
                                    key: 'newLevel',
                                    header: 'New level',
                                    render: (row) => (row.newLevel ? `Level ${row.newLevel}` : '—'),
                                },
                                {
                                    key: 'outcome',
                                    header: 'Outcome',
                                    render: (row) => row.outcome === 'PROMOTE_WITH_CARRY_FORWARD'
                                        ? `Carry forward ${(row.carryForwardCourseCodes ?? []).join(', ')}`
                                        : 'Promote',
                                },
                            ]}
                        />
                    )}
                </div>
            )}

            {commitResult && (() => {
                const skipReasons = commitResult.plan
                    .filter((row) => row.action !== 'promote')
                    .reduce<Record<string, string[]>>((acc, row) => {
                        const key = row.reason ?? 'unknown';
                        (acc[key] ??= []).push(row.studentId);
                        return acc;
                    }, {});
                const skipReasonLabels: Record<string, string> = {
                    already_promoted: 'Already promoted this session',
                    level_cap: 'At programme level cap',
                    resit_window_open: 'Waiting for resit window to close',
                    repeat_rule: 'Repeat',
                    withdrawal_rule: 'Withdrawn',
                    second_repeat_withdrawal: 'Withdrawn after repeat',
                    attendance_not_recorded: 'Attendance not recorded',
                    attendance_barred: 'Barred by attendance',
                    blocked_standing: 'Blocked standing',
                    incomplete_results: 'Incomplete results',
                    unknown: 'Other',
                };
                const skipReasonMessages: Record<string, string> = {
                    attendance_not_recorded: 'Attendance not yet recorded for this student. A tutor must submit attendance before promotion can be evaluated.',
                };
                const skipReasonClass = (reason: string) => {
                    if (reason === 'attendance_not_recorded') {
                        return 'text-amber-700 dark:text-amber-300';
                    }
                    if (reason === 'attendance_barred') {
                        return 'text-red-700 dark:text-red-300';
                    }
                    return 'text-slate-500';
                };
                return (
                    <div className="text-sm space-y-1 border-t pt-3">
                        <div className="text-green-700">
                            Promoted {(commitResult.promoted ?? []).length} student(s); skipped{' '}
                            {(commitResult.skipped ?? []).length}. Audit log entry written.
                        </div>
                        {Object.entries(skipReasons).map(([reason, ids]) => (
                            <div key={reason} className={`text-xs ${skipReasonClass(reason)}`}>
                                <span className="font-semibold">
                                    {skipReasonLabels[reason] ?? reason}:
                                </span>{' '}
                                {skipReasonMessages[reason] ? `${skipReasonMessages[reason]} ` : ''}
                                {ids.length} student(s) ({ids.slice(0, 6).join(', ')}
                                {ids.length > 6 ? '…' : ''})
                            </div>
                        ))}
                    </div>
                );
            })()}
        </Card>
    );
}
