import React, { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { Badge, Button, Card, Input, PageHeader, Select } from '../components/ui';
import {
    deletePromotionRuleConfig,
    fetchAcademicSessions,
    findPromotionRuleConfig,
    getProgrammes,
    getPromotionRules,
    getResolvedPromotionRules,
    savePromotionRuleConfig,
} from '../services/api';
import { PromotionRuleConfig, PromotionRuleKey, UserRole } from '../types';

const RULE_FIELDS: Array<{ key: PromotionRuleKey; label: string; type: 'decimal' | 'integer' }> = [
    { key: 'cgpaWithdrawal', label: 'CGPA Withdrawal', type: 'decimal' },
    { key: 'cgpaRepeat', label: 'CGPA Repeat', type: 'decimal' },
    { key: 'cgpaPromotion', label: 'CGPA Promotion', type: 'decimal' },
    { key: 'cgpaGraduation', label: 'CGPA Graduation', type: 'decimal' },
    { key: 'failedCoursesRepeat', label: 'Failed Courses Repeat', type: 'integer' },
    { key: 'failedCoursesWithdrawal', label: 'Failed Courses Withdrawal', type: 'integer' },
    { key: 'carryForwardLimit', label: 'Carry-Forward Limit', type: 'integer' },
    { key: 'attendanceDaysLimit', label: 'Attendance Days Limit', type: 'integer' },
];

type RuleForm = Record<PromotionRuleKey, string>;

const emptyForm = (): RuleForm => RULE_FIELDS.reduce((acc, field) => {
    acc[field.key] = '';
    return acc;
}, {} as RuleForm);

const formFromRule = (rule?: PromotionRuleConfig): RuleForm => {
    const form = emptyForm();
    if (!rule) return form;
    RULE_FIELDS.forEach(({ key }) => {
        const value = rule[key];
        form[key] = value === null || value === undefined ? '' : String(value);
    });
    return form;
};

const payloadFromForm = (form: RuleForm) => RULE_FIELDS.reduce<Record<string, string | number | null>>((acc, field) => {
    const raw = form[field.key].trim();
    acc[field.key] = raw === '' ? null : field.type === 'integer' ? Number(raw) : raw;
    return acc;
}, {});

const sourceLabel = (source?: { scope: string; programmeName?: string; academicSessionLabel?: string; field?: string }) => {
    if (!source) return 'Inherited';
    if (source.scope === 'SESSION') return `Session Override${source.academicSessionLabel ? ` (${source.academicSessionLabel})` : ''}`;
    if (source.scope === 'PROGRAMME') return `Programme Override${source.programmeName ? ` (${source.programmeName})` : ''}`;
    if (source.scope === 'SYSTEM') return 'System Default';
    if (source.scope === 'PROGRAMME_FIELD') return 'Programme Graduation Minimum';
    return 'Built-in Default';
};

const RuleFields = ({
    form,
    onChange,
    placeholders,
}: {
    form: RuleForm;
    onChange: (key: PromotionRuleKey, value: string) => void;
    placeholders?: Partial<Record<PromotionRuleKey, string>>;
}) => (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {RULE_FIELDS.map((field) => (
            <Input
                key={field.key}
                label={field.label}
                type="number"
                min="0"
                step={field.type === 'integer' ? '1' : '0.01'}
                value={form[field.key]}
                placeholder={placeholders?.[field.key]}
                onChange={(event) => onChange(field.key, event.target.value)}
            />
        ))}
    </div>
);

const ResolvedRulesPanel = ({ programmeId, sessionId }: { programmeId: string; sessionId: string }) => {
    const resolvedQ = useQuery({
        queryKey: ['promotion-rules', 'resolved', programmeId, sessionId],
        queryFn: () => getResolvedPromotionRules({ programmeId, sessionId }),
        enabled: !!programmeId && !!sessionId,
    });

    if (!programmeId || !sessionId) return null;
    if (resolvedQ.isLoading) {
        return <div className="text-sm text-slate-500">Loading resolved rules...</div>;
    }
    if (resolvedQ.error) {
        return <div className="text-sm text-red-600">{(resolvedQ.error as Error).message}</div>;
    }
    const resolved = resolvedQ.data;
    if (!resolved) return null;

    return (
        <div className="rounded-xl border border-[#bec9c5]/70 dark:border-slate-700 overflow-hidden">
            <div className="px-4 py-3 border-b border-[#bec9c5]/70 dark:border-slate-700 flex items-center justify-between gap-3">
                <div className="font-semibold text-slate-900 dark:text-white">Resolved Rules</div>
                <Badge variant="info">{resolved.programmeName} / {resolved.academicSessionLabel}</Badge>
            </div>
            <div className="divide-y divide-[#bec9c5]/60 dark:divide-slate-700">
                {RULE_FIELDS.map((field) => (
                    <div key={field.key} className="grid grid-cols-[1fr_auto] md:grid-cols-[1fr_120px_220px] gap-3 px-4 py-2.5 text-sm">
                        <span className="font-medium text-slate-700 dark:text-slate-200">{field.label}</span>
                        <span className="font-mono text-slate-900 dark:text-white">{String(resolved.values[field.key])}</span>
                        <span className="text-slate-500 dark:text-slate-400 col-span-2 md:col-span-1">{sourceLabel(resolved.sources[field.key])}</span>
                    </div>
                ))}
            </div>
        </div>
    );
};

const PromotionRulesSettings: React.FC = () => {
    const { user } = useAuth();
    const { showToast } = useToast();
    const qc = useQueryClient();
    const [programmeId, setProgrammeId] = useState('');
    const [sessionProgrammeId, setSessionProgrammeId] = useState('');
    const [sessionId, setSessionId] = useState('');
    const [systemForm, setSystemForm] = useState<RuleForm>(emptyForm);
    const [programmeForm, setProgrammeForm] = useState<RuleForm>(emptyForm);
    const [sessionForm, setSessionForm] = useState<RuleForm>(emptyForm);

    const rulesQ = useQuery({ queryKey: ['promotion-rules'], queryFn: getPromotionRules });
    const programmesQ = useQuery({ queryKey: ['programmes'], queryFn: getProgrammes });
    const sessionsQ = useQuery({ queryKey: ['academic-sessions', 'all'], queryFn: fetchAcademicSessions });

    const rules = rulesQ.data ?? [];
    const systemRule = useMemo(() => findPromotionRuleConfig(rules, 'SYSTEM'), [rules]);
    const programmeRule = useMemo(() => findPromotionRuleConfig(rules, 'PROGRAMME', programmeId), [rules, programmeId]);
    const sessionRule = useMemo(() => findPromotionRuleConfig(rules, 'SESSION', sessionProgrammeId, sessionId), [rules, sessionProgrammeId, sessionId]);

    const systemPlaceholders = useMemo(() => {
        const form = formFromRule(systemRule);
        return RULE_FIELDS.reduce<Partial<Record<PromotionRuleKey, string>>>((acc, field) => {
            acc[field.key] = form[field.key] || 'System default';
            return acc;
        }, {});
    }, [systemRule]);

    const saveMut = useMutation({
        mutationFn: savePromotionRuleConfig,
        onSuccess: async () => {
            await qc.invalidateQueries({ queryKey: ['promotion-rules'] });
            showToast('Promotion rules saved.', 'success');
        },
        onError: (error) => showToast((error as Error).message, 'error'),
    });
    const deleteMut = useMutation({
        mutationFn: deletePromotionRuleConfig,
        onSuccess: async () => {
            await qc.invalidateQueries({ queryKey: ['promotion-rules'] });
            showToast('Promotion rule override reset.', 'success');
        },
        onError: (error) => showToast((error as Error).message, 'error'),
    });

    useEffect(() => setSystemForm(formFromRule(systemRule)), [systemRule]);
    useEffect(() => setProgrammeForm(formFromRule(programmeRule)), [programmeRule]);
    useEffect(() => setSessionForm(formFromRule(sessionRule)), [sessionRule]);

    if (user?.role !== UserRole.ADMIN) return <Navigate to="/" replace />;

    const saveSystem = () => saveMut.mutate({
        id: systemRule?.id,
        scope: 'SYSTEM',
        programme: null,
        academicSession: null,
        ...payloadFromForm(systemForm),
    });
    const saveProgramme = () => saveMut.mutate({
        id: programmeRule?.id,
        scope: 'PROGRAMME',
        programme: programmeId,
        academicSession: null,
        ...payloadFromForm(programmeForm),
    });
    const saveSession = () => saveMut.mutate({
        id: sessionRule?.id,
        scope: 'SESSION',
        programme: sessionProgrammeId,
        academicSession: sessionId,
        ...payloadFromForm(sessionForm),
    });

    return (
        <div className="space-y-5 pb-20">
            <PageHeader
                title="Promotion Rules"
                subtitle="Configure promotion, carry-forward, attendance, and graduation thresholds."
            />

            <Card padding="lg" variant="panel" className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white">System Defaults</h3>
                        <p className="text-sm text-slate-500">Base thresholds used unless a programme or session override exists.</p>
                    </div>
                    {systemRule?.updatedAt && (
                        <div className="text-xs text-slate-500 text-right">
                            Updated {new Date(systemRule.updatedAt).toLocaleString()}<br />
                            {systemRule.updatedByName || ''}
                        </div>
                    )}
                </div>
                <RuleFields form={systemForm} onChange={(key, value) => setSystemForm((prev) => ({ ...prev, [key]: value }))} />
                <Button onClick={saveSystem} disabled={saveMut.isPending} loading={saveMut.isPending} icon="fa-solid fa-floppy-disk">
                    Save System Defaults
                </Button>
            </Card>

            <Card padding="lg" variant="panel" className="space-y-4">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Programme Overrides</h3>
                <Select
                    label="Programme"
                    value={programmeId}
                    onChange={(event) => setProgrammeId(event.target.value)}
                    placeholder="Select programme"
                    options={(programmesQ.data ?? []).map((programme) => ({ value: String(programme.id), label: programme.name }))}
                />
                {programmeId && (
                    <>
                        <RuleFields
                            form={programmeForm}
                            placeholders={systemPlaceholders}
                            onChange={(key, value) => setProgrammeForm((prev) => ({ ...prev, [key]: value }))}
                        />
                        <div className="flex flex-wrap gap-3">
                            <Button onClick={saveProgramme} disabled={saveMut.isPending} loading={saveMut.isPending} icon="fa-solid fa-floppy-disk">
                                Save Programme Override
                            </Button>
                            <Button variant="secondary" onClick={() => programmeRule && deleteMut.mutate(programmeRule.id)} disabled={!programmeRule || deleteMut.isPending}>
                                Reset to Defaults
                            </Button>
                        </div>
                        <ResolvedRulesPanel programmeId={programmeId} sessionId={sessionsQ.data?.[0]?.id ? String(sessionsQ.data[0].id) : ''} />
                    </>
                )}
            </Card>

            <Card padding="lg" variant="panel" className="space-y-4">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Session Overrides</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <Select
                        label="Programme"
                        value={sessionProgrammeId}
                        onChange={(event) => setSessionProgrammeId(event.target.value)}
                        placeholder="Select programme"
                        options={(programmesQ.data ?? []).map((programme) => ({ value: String(programme.id), label: programme.name }))}
                    />
                    <Select
                        label="Academic session"
                        value={sessionId}
                        onChange={(event) => setSessionId(event.target.value)}
                        placeholder="Select session"
                        options={(sessionsQ.data ?? []).map((session) => ({ value: String(session.id), label: session.label }))}
                    />
                </div>
                {sessionProgrammeId && sessionId && (
                    <>
                        <RuleFields
                            form={sessionForm}
                            onChange={(key, value) => setSessionForm((prev) => ({ ...prev, [key]: value }))}
                        />
                        <div className="flex flex-wrap gap-3">
                            <Button onClick={saveSession} disabled={saveMut.isPending} loading={saveMut.isPending} icon="fa-solid fa-floppy-disk">
                                Save Session Override
                            </Button>
                            <Button variant="secondary" onClick={() => sessionRule && deleteMut.mutate(sessionRule.id)} disabled={!sessionRule || deleteMut.isPending}>
                                Reset to Defaults
                            </Button>
                        </div>
                        <ResolvedRulesPanel programmeId={sessionProgrammeId} sessionId={sessionId} />
                    </>
                )}
            </Card>
        </div>
    );
};

export default PromotionRulesSettings;
