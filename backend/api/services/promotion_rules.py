from __future__ import annotations

from decimal import Decimal
from typing import Any

from api.models.academics import AcademicConfig, AcademicSession, Programme, PromotionRuleConfig
from api.models.students import StudentProfile


RULE_FIELDS = [
    'cgpa_withdrawal',
    'cgpa_repeat',
    'cgpa_promotion',
    'cgpa_graduation',
    'failed_courses_repeat',
    'failed_courses_withdrawal',
    'carry_forward_limit',
    'attendance_days_limit',
]

HARD_DEFAULTS = {
    'cgpa_withdrawal': Decimal('1.0'),
    'cgpa_repeat': Decimal('1.5'),
    'cgpa_promotion': Decimal('1.5'),
    'cgpa_graduation': Decimal('1.5'),
    'failed_courses_repeat': 3,
    'failed_courses_withdrawal': 3,
    'carry_forward_limit': 2,
    'attendance_days_limit': 21,
}


def resolve_programme_for_student(student: StudentProfile | None) -> Programme | None:
    if student is None:
        return None
    raw = (getattr(student, 'program', '') or '').strip()
    if not raw:
        return None
    programme = None
    if raw.isdigit():
        programme = Programme.objects.filter(pk=int(raw)).first()
    if programme is None:
        programme = Programme.objects.filter(legacy_firestore_id=raw).first()
    if programme is None:
        programme = Programme.objects.filter(name__iexact=raw).first()
    return programme


def get_current_academic_session() -> AcademicSession | None:
    config = AcademicConfig.objects.filter(is_open=True).order_by('-academic_year', '-semester').first()
    if config and config.academic_year:
        session = AcademicSession.objects.filter(label=config.academic_year).first()
        if session:
            return session
    return AcademicSession.objects.order_by('-start_year').first()


def _source_payload(source: str, config: PromotionRuleConfig | None, field: str) -> dict[str, Any]:
    payload: dict[str, Any] = {'scope': source}
    if config:
        payload['config_id'] = config.id
        if config.programme_id:
            payload['programme_id'] = config.programme_id
            payload['programme_name'] = config.programme.name
        if config.academic_session_id:
            payload['academic_session_id'] = config.academic_session_id
            payload['academic_session_label'] = config.academic_session.label
    if source == 'PROGRAMME_FIELD':
        payload['field'] = 'Programme.min_cgpa_for_graduation'
    elif source == 'HARD_DEFAULT':
        payload['field'] = field
    return payload


def get_resolved_promotion_rules_with_sources(
    programme: Programme | None,
    session: AcademicSession | None,
) -> dict[str, dict[str, Any]]:
    system = PromotionRuleConfig.objects.filter(scope=PromotionRuleConfig.SCOPE_SYSTEM).first()
    programme_override = None
    session_override = None
    if programme is not None:
        programme_override = PromotionRuleConfig.objects.filter(
            scope=PromotionRuleConfig.SCOPE_PROGRAMME,
            programme=programme,
        ).first()
        if session is not None:
            session_override = PromotionRuleConfig.objects.filter(
                scope=PromotionRuleConfig.SCOPE_SESSION,
                programme=programme,
                academic_session=session,
            ).first()

    values: dict[str, Any] = {}
    sources: dict[str, dict[str, Any]] = {}
    for field in RULE_FIELDS:
        value = None
        source = 'HARD_DEFAULT'
        source_config = None
        for candidate_source, candidate in (
            ('SESSION', session_override),
            ('PROGRAMME', programme_override),
            ('SYSTEM', system),
        ):
            if candidate is None:
                continue
            candidate_value = getattr(candidate, field)
            if candidate_value is not None:
                value = candidate_value
                source = candidate_source
                source_config = candidate
                break

        if field == 'cgpa_graduation' and value is None and programme is not None:
            programme_min = getattr(programme, 'min_cgpa_for_graduation', None)
            if programme_min is not None:
                value = Decimal(str(programme_min))
                source = 'PROGRAMME_FIELD'
                source_config = None

        if value is None:
            value = HARD_DEFAULTS[field]
            source = 'HARD_DEFAULT'
            source_config = None

        values[field] = value
        sources[field] = _source_payload(source, source_config, field)

    return {'values': values, 'sources': sources}


def get_resolved_promotion_rules(
    programme: Programme | None,
    session: AcademicSession | None,
) -> dict[str, Any]:
    return get_resolved_promotion_rules_with_sources(programme, session)['values']
