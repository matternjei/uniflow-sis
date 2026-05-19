import type { PromotionRuleConfig, PromotionRuleScope, ResolvedPromotionRules } from '../../types';
import { apiFetch, fetchList, qs } from './_shared';

export type PromotionRulePayload = Partial<Omit<PromotionRuleConfig, 'createdAt' | 'updatedAt' | 'updatedBy' | 'updatedByName'>>;

export async function getPromotionRules(): Promise<PromotionRuleConfig[]> {
    return fetchList<PromotionRuleConfig>('/promotion-rules/');
}

export async function getResolvedPromotionRules(params: {
    programmeId: string | number;
    sessionId: string | number;
}): Promise<ResolvedPromotionRules> {
    const data = await apiFetch<ResolvedPromotionRules>(`/promotion-rules/resolved/${qs({
        programme_id: params.programmeId,
        session_id: params.sessionId,
    })}`);
    return {
        ...data,
        rules: (data.rules ?? []).map((rule) => ({
            ...rule,
            key: String(rule.key).replace(/_([a-z])/g, (_, c) => c.toUpperCase()) as any,
        })),
    };
}

export async function savePromotionRuleConfig(payload: PromotionRulePayload): Promise<PromotionRuleConfig> {
    if (payload.id) {
        return apiFetch<PromotionRuleConfig>(`/promotion-rules/${payload.id}/`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
        });
    }
    return apiFetch<PromotionRuleConfig>('/promotion-rules/', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export async function deletePromotionRuleConfig(id: string | number): Promise<void> {
    await apiFetch(`/promotion-rules/${id}/`, { method: 'DELETE' });
}

export function findPromotionRuleConfig(
    rules: PromotionRuleConfig[],
    scope: PromotionRuleScope,
    programmeId?: string | number,
    sessionId?: string | number,
): PromotionRuleConfig | undefined {
    return rules.find((rule) => {
        if (rule.scope !== scope) return false;
        if (scope === 'SYSTEM') return true;
        if (String(rule.programme ?? '') !== String(programmeId ?? '')) return false;
        if (scope === 'PROGRAMME') return !rule.academicSession;
        return String(rule.academicSession ?? '') === String(sessionId ?? '');
    });
}
