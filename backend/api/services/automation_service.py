"""
AutomationService — central home for ADMIN/HOD automation orchestration.

Each method here either wraps an existing service (PromotionService,
MountingService, GPAService, etc.) with bulk/scheduled semantics, or coordinates
work across services. Periodic Celery tasks live alongside their service
methods so the schedule and the implementation evolve together.

Every automated mutation must record an AuditLog entry through ``audit_system``
so admins can trace what the system did and when. The convention is:

    audit_system('AUTOMATION_FOO', entity_name='holds', entity_id=str(pk),
                 details='...', new_value={...})

Per the plan (PR 0 — Foundation), this module starts as a skeleton. Subsequent
PRs (A1–C3) add concrete methods and `@shared_task` periodic tasks.
"""
from __future__ import annotations

from typing import Any, Optional

from django.db import transaction
from django.db.models import Count, Q

from datetime import date as _date

from celery import shared_task
from django.utils import timezone

from api.models.academics import AcademicConfig, Programme, Semester
from api.models.clinical import ClinicalAttendance
from api.models.finance import StudentBill
from api.models.governance import ClearanceItem, ClearanceRecord, Hold
from api.models.notifications import AppNotification
from api.models.results import AcademicResult, ResitMount, ResitRegistration
from api.models.students import StudentProfile
from api.models.system import AuditLog

from .base import BaseService
from .registration_completeness_service import RegistrationCompletenessService

SYSTEM_ACTOR_PREFIX = 'system'


def system_actor(task_name: str) -> str:
    """Stable user_id string for AuditLog entries written by automated tasks.

    Example: ``system_actor('apply_debarment')`` -> ``'system:apply_debarment'``.
    """
    return f'{SYSTEM_ACTOR_PREFIX}:{task_name}'


def audit_system(
    action: str,
    *,
    task_name: str,
    entity_name: str = '',
    entity_id: str = '',
    details: str = '',
    old_value: Optional[dict[str, Any]] = None,
    new_value: Optional[dict[str, Any]] = None,
) -> AuditLog:
    """Write an AuditLog row attributed to the automation runtime.

    Thin wrapper so every automation logs the same way and shows up under a
    predictable user_id (``system:<task_name>``) in the admin audit trail.
    """
    return AuditLog.objects.create(
        user_id=system_actor(task_name),
        action=action,
        entity_name=entity_name,
        entity_id=entity_id,
        old_value=old_value,
        new_value=new_value,
        details=details,
    )


DEBARMENT_TASK_NAME = 'apply_debarment'
DEBARMENT_BLOCKED_ACTIONS = ['EXAM_ENTRY']


def _semester_result_token(identifier: str, *, resit: bool = False) -> str:
    value = str(identifier or '').strip()
    if not value:
        return value
    try:
        semester = Semester.objects.select_related('academic_session').get(pk=int(value))
    except (TypeError, ValueError, Semester.DoesNotExist):
        return value

    year = semester.academic_session.label.replace('/', '_')
    token = f'{year}_{semester.semester_number}'
    if resit or semester.semester_type == 'RESIT':
        return f'{token}_RESIT'
    return token


class AutomationService(BaseService):
    """Concrete automations are added by PRs A1 through C3."""

    service_name = 'AutomationService'

    def apply_debarment_holds(self, *, dry_run: bool = False) -> dict:
        """Auto-place ACADEMIC holds on students past the absence threshold.

        Threshold comes from the active ``AcademicConfig.absence_debarment_threshold``
        (defaults to 21). Students who already have an active ACADEMIC hold are
        skipped — the action is idempotent so the daily Celery task can re-run
        safely. ``dry_run=True`` returns the plan without writing.
        """
        threshold = self._current_debarment_threshold()
        absence_counts = (
            ClinicalAttendance.objects
            .filter(status='ABSENT')
            .values('student_id', 'student__student_id')
            .annotate(absences=Count('id'))
            .filter(absences__gte=threshold)
        )

        already_held_ids = set(
            Hold.objects.filter(type='ACADEMIC', is_active=True)
            .values_list('student_id', flat=True)
        )

        to_place: list[dict] = []
        skipped: list[dict] = []
        for row in absence_counts:
            entry = {
                'student_pk': row['student_id'],
                'student_id': row['student__student_id'],
                'absences': row['absences'],
            }
            if row['student_id'] in already_held_ids:
                skipped.append({**entry, 'reason': 'already_held'})
            else:
                to_place.append(entry)

        summary: dict = {
            'threshold': threshold,
            'eligible_count': len(to_place) + len(skipped),
            'place_count': len(to_place),
            'skip_count': len(skipped),
            'to_place': to_place,
            'skipped': skipped,
            'dry_run': dry_run,
        }

        if dry_run:
            return summary

        student_pks = [e['student_pk'] for e in to_place]
        students_by_pk = {
            s.pk: s for s in StudentProfile.objects.filter(pk__in=student_pks)
        }

        created_ids: list[str] = []
        with transaction.atomic():
            for entry in to_place:
                student = students_by_pk.get(entry['student_pk'])
                if student is None:
                    continue
                Hold.objects.create(
                    student=student,
                    student_name=getattr(student.user, 'get_full_name', lambda: '')() or student.student_id,
                    type='ACADEMIC',
                    reason=(
                        f'Auto-placed: {entry["absences"]} absences '
                        f'meets/exceeds debarment threshold of {threshold}.'
                    ),
                    blocked_actions=list(DEBARMENT_BLOCKED_ACTIONS),
                    placed_by_name=system_actor(DEBARMENT_TASK_NAME),
                )
                created_ids.append(entry['student_id'])

        summary['placed'] = created_ids
        audit_system(
            action='AUTO_DEBARMENT',
            task_name=DEBARMENT_TASK_NAME,
            entity_name='holds',
            entity_id='',
            details=(
                f'Placed {len(created_ids)} ACADEMIC hold(s); '
                f'skipped {len(skipped)} already-held student(s); '
                f'threshold={threshold}.'
            ),
            new_value={'placed': created_ids, 'threshold': threshold},
        )
        return summary

    def generate_trail_registrations(
        self,
        *,
        source_semester_id: str,
        target_semester_id: str,
        target_semester_date: Optional[_date] = None,
        target_venue: str = 'TBD',
        dry_run: bool = False,
    ) -> dict:
        """Auto-create ResitMounts + ResitRegistrations for failed students.

        For every PUBLISHED ``AcademicResult`` in ``source_semester_id`` with a
        failing grade letter (``E``/``F``), ensure a ``ResitMount`` exists in
        ``target_semester_id`` for that course and create a ``ResitRegistration``
        for the student. Idempotent — existing mounts/registrations are reused.
        """
        if not source_semester_id or not target_semester_id:
            raise ValueError('source_semester_id and target_semester_id are required.')

        source_semester = self._resolve_semester_object(source_semester_id)
        target_semester = self._resolve_semester_object(target_semester_id)
        if source_semester is not None and target_semester is not None:
            if target_semester.semester_type != 'RESIT':
                raise ValueError('Target semester must be a RESIT semester.')
            if target_semester.parent_semester_id != source_semester.id:
                raise ValueError(
                    'Target resit semester does not belong to the selected source semester.'
                )

        source_result_semester_id = _semester_result_token(source_semester_id)
        target_resit_semester_id = _semester_result_token(
            target_semester_id, resit=True
        )

        failed = (
            AcademicResult.objects
            .filter(
                semester_id=source_result_semester_id,
                status='PUBLISHED',
            )
            .filter(Q(score__lt=50) | Q(grade__in=['E', 'F']) | Q(grade_letter__in=['E', 'F']))
            .select_related('student__user')
        )

        # Cache existing target-semester mounts by course_code (active only).
        existing_mounts = {
            m.course_code: m
            for m in ResitMount.objects.filter(
                semester_id=target_resit_semester_id, is_active=True,
            )
        }
        existing_regs: set[tuple[int, int]] = set(
            ResitRegistration.objects.filter(
                resit_mount__semester_id=target_resit_semester_id,
            ).values_list('student_id', 'resit_mount_id')
        )

        plan_mounts: dict[str, dict] = {}
        plan_registrations: list[dict] = []
        for result in failed:
            mount_existing = result.course_code in existing_mounts
            plan_mounts.setdefault(
                result.course_code,
                {
                    'course_code': result.course_code,
                    'course_title': '',  # Pulled from Course catalog at commit time.
                    'mount_existing': mount_existing,
                },
            )
            plan_registrations.append({
                'student_id': result.student.student_id,
                'student_pk': result.student_id,
                'notification_user_id': (
                    result.student.user.username
                    if result.student.user_id and result.student.user
                    else result.student.student_id
                ),
                'course_code': result.course_code,
                'original_result_id': result.id,
                'registration_existing': (
                    mount_existing
                    and (
                        result.student_id,
                        existing_mounts[result.course_code].id,
                    ) in existing_regs
                ),
            })

        summary: dict = {
            'source_semester_id': source_result_semester_id,
            'target_semester_id': target_resit_semester_id,
            'failed_result_count': len(plan_registrations),
            'distinct_courses': len(plan_mounts),
            'mounts_to_create': sum(
                1 for m in plan_mounts.values() if not m['mount_existing']
            ),
            'registrations_to_create': sum(
                1 for r in plan_registrations if not r['registration_existing']
            ),
            'dry_run': dry_run,
        }

        if dry_run:
            return summary

        from api.models.academics import Course
        course_titles = {
            c.code: c.title for c in Course.objects.filter(
                code__in=list(plan_mounts.keys())
            )
        }
        mount_date = target_semester_date or _date.today()
        created_mounts: list[str] = []
        created_registrations: list[str] = []
        skipped_registrations: list[str] = []
        new_courses_by_student: dict[str, set[str]] = {}

        with transaction.atomic():
            for course_code, info in plan_mounts.items():
                if info['mount_existing']:
                    continue
                mount = ResitMount.objects.create(
                    course_code=course_code,
                    course_title=course_titles.get(course_code, course_code),
                    semester_id=target_resit_semester_id,
                    date=mount_date,
                    venue=target_venue,
                    is_active=True,
                )
                existing_mounts[course_code] = mount
                created_mounts.append(course_code)

            for entry in plan_registrations:
                mount = existing_mounts.get(entry['course_code'])
                if mount is None:
                    continue
                key = (entry['student_pk'], mount.id)
                if key in existing_regs:
                    skipped_registrations.append(entry['student_id'])
                    continue
                ResitRegistration.objects.create(
                    student_id=entry['student_pk'],
                    resit_mount=mount,
                    original_result_id=entry['original_result_id'],
                )
                existing_regs.add(key)
                created_registrations.append(entry['student_id'])
                user_id = entry['notification_user_id'] or entry['student_id']
                new_courses_by_student.setdefault(user_id, set()).add(entry['course_code'])

            if new_courses_by_student:
                AppNotification.objects.bulk_create([
                    AppNotification(
                        user_id=user_id,
                        title='Resit registration available',
                        message=(
                            'Your resit registration is available for '
                            f'{", ".join(sorted(course_codes))}.'
                        ),
                        type='SYSTEM',
                        link_to='/courses',
                    )
                    for user_id, course_codes in new_courses_by_student.items()
                ])

        summary['created_mounts'] = created_mounts
        summary['created_registrations'] = created_registrations
        summary['skipped_registrations'] = skipped_registrations
        summary['notifications_created'] = len(new_courses_by_student)
        audit_system(
            action='AUTO_TRAIL_GENERATION',
            task_name='generate_trail_registrations',
            entity_name='resit_registrations',
            entity_id=target_resit_semester_id,
            details=(
                f'Created {len(created_mounts)} resit mount(s) and '
                f'{len(created_registrations)} registration(s); '
                f'skipped {len(skipped_registrations)} duplicate(s) for '
                f'{target_resit_semester_id}.'
            ),
            new_value={
                'source_semester_id': source_result_semester_id,
                'target_semester_id': target_resit_semester_id,
                'created_mounts': created_mounts,
                'created_registrations': created_registrations,
            },
        )
        return summary

    # ── helpers ─────────────────────────────────────────────────────────────

    def _resolve_semester_object(self, identifier: str) -> Semester | None:
        try:
            return Semester.objects.select_related('parent_semester').get(pk=int(identifier))
        except (TypeError, ValueError, Semester.DoesNotExist):
            return None

    def _current_debarment_threshold(self) -> int:
        cfg = AcademicConfig.objects.order_by('-updated_at').first()
        if cfg is None:
            return 21
        return int(cfg.absence_debarment_threshold or 21)

    def enforce_scheduled_gates(self, *, now: Optional[Any] = None) -> dict:
        """Flip is_open / fee_gate_open on AcademicConfigs whose schedule fired.

        For every config with ``auto_gate_enabled=True``:
          * if ``registration_open_at`` <= now and gates are closed → open them,
          * if ``registration_close_at`` <= now → close them,
          * close wins over open (a config with both passed should be closed).
        Idempotent — only writes when state actually changes.
        """
        moment = now or timezone.now()
        configs = AcademicConfig.objects.filter(auto_gate_enabled=True)
        opened: list[int] = []
        closed: list[int] = []
        blocked_closures: list[dict] = []

        with transaction.atomic():
            for cfg in configs:
                target_open = cfg.is_open
                target_fee = cfg.fee_gate_open
                if cfg.registration_open_at and cfg.registration_open_at <= moment:
                    target_open = True
                    target_fee = True
                if cfg.registration_close_at and cfg.registration_close_at <= moment:
                    audit = RegistrationCompletenessService().cohort_audit(
                        academic_year=cfg.academic_year,
                        semester=cfg.semester,
                    )
                    if audit['incomplete']:
                        blocked_closures.append({
                            'id': cfg.id,
                            'academic_year': cfg.academic_year,
                            'semester': cfg.semester,
                            'incomplete': len(audit['incomplete']),
                        })
                        audit_system(
                            action='AUTO_GATE_CLOSE_BLOCKED',
                            task_name='enforce_scheduled_gates',
                            entity_name='academic_config',
                            entity_id=str(cfg.id),
                            details=(
                                f'{cfg.academic_year} S{cfg.semester} close blocked: '
                                f'{len(audit["incomplete"])} student(s) have incomplete required registration.'
                            ),
                            old_value={'is_open': cfg.is_open, 'fee_gate_open': cfg.fee_gate_open},
                            new_value={'blocked': True},
                        )
                        continue
                    target_open = False
                    target_fee = False

                changed = (
                    target_open != cfg.is_open or target_fee != cfg.fee_gate_open
                )
                if not changed:
                    continue
                old = {
                    'is_open': cfg.is_open,
                    'fee_gate_open': cfg.fee_gate_open,
                }
                cfg.is_open = target_open
                cfg.fee_gate_open = target_fee
                cfg.save(update_fields=['is_open', 'fee_gate_open', 'updated_at'])
                (opened if target_open else closed).append(cfg.id)
                audit_system(
                    action='AUTO_GATE_TRANSITION',
                    task_name='enforce_scheduled_gates',
                    entity_name='academic_config',
                    entity_id=str(cfg.id),
                    details=(
                        f'{cfg.academic_year} S{cfg.semester} → '
                        f'is_open={target_open}, fee_gate_open={target_fee} '
                        f'(triggered at {moment.isoformat()})'
                    ),
                    old_value=old,
                    new_value={
                        'is_open': target_open,
                        'fee_gate_open': target_fee,
                    },
                )

        return {
            'evaluated_at': moment.isoformat(),
            'opened': opened,
            'closed': closed,
            'blocked_closures': blocked_closures,
            'change_count': len(opened) + len(closed),
        }


CLEARANCE_OFFICES = ['FINANCE', 'LIBRARY', 'REGISTRAR', 'HOD', 'HOSTEL']
CLEARANCE_BLOCKED_STANDINGS = {
    'WITHDRAWN', 'SUSPENDED', 'BARRED_EXAM', 'DEFERRED',
}


@shared_task(name='api.automation.enforce_scheduled_gates')
def enforce_scheduled_gates_task() -> dict:
    """Periodic Celery task — wired via django-celery-beat (see AdminSettings).

    Default cadence is unset; the admin enables and schedules it from the
    Periodic Tasks page in Django admin. Recommended cadence: every 5 minutes.
    """
    return AutomationService().enforce_scheduled_gates()


@shared_task(name='api.automation.send_fee_reminders')
def send_fee_reminders_task(min_amount: float = 100.0, dry_run: bool = False) -> dict:
    """Periodic wrapper around the fee_reminders management command.

    Default cadence is unset; admin schedules via django-celery-beat. The
    underlying command remains callable manually (`python manage.py fee_reminders`).
    """
    from django.core.management import call_command
    args = []
    if dry_run:
        args.append('--dry-run')
    call_command('fee_reminders', *args, min_amount=min_amount)
    audit_system(
        action='AUTO_FEE_REMINDERS',
        task_name='send_fee_reminders',
        details=f'Ran fee_reminders (min_amount={min_amount}, dry_run={dry_run}).',
    )
    return {'ran': True, 'dry_run': dry_run}


@shared_task(name='api.automation.expire_holds')
def expire_holds_task(dry_run: bool = False) -> dict:
    """Daily wrapper around the expire_holds management command."""
    from django.core.management import call_command
    args = ['--dry-run'] if dry_run else []
    call_command('expire_holds', *args)
    audit_system(
        action='AUTO_EXPIRE_HOLDS',
        task_name='expire_holds',
        details=f'Ran expire_holds (dry_run={dry_run}).',
    )
    return {'ran': True, 'dry_run': dry_run}


def _bulk_clearance_eligible() -> list[StudentProfile]:
    """Final-year, active, not in a blocked academic standing."""
    candidates = (
        StudentProfile.objects
        .filter(status='Active')
        .exclude(academic_standing__in=CLEARANCE_BLOCKED_STANDINGS)
        .select_related('user')
    )
    duration_cache = _programme_duration_cache()
    return [
        student
        for student in candidates
        if student.current_programme_year >= _programme_duration_for(student, duration_cache)
    ]


def _programme_duration_cache() -> dict[str, int]:
    cache: dict[str, int] = {}
    for programme in Programme.objects.only(
        'id', 'name', 'legacy_firestore_id', 'duration_years'
    ):
        for key in (
            str(programme.id),
            (programme.legacy_firestore_id or '').strip(),
            (programme.name or '').strip().casefold(),
        ):
            if key:
                cache[key] = programme.duration_years
    return cache


def _programme_duration_for(
    student: StudentProfile, duration_cache: dict[str, int] | None = None
) -> int:
    cache = duration_cache if duration_cache is not None else _programme_duration_cache()
    programme = (getattr(student, 'program', '') or '').strip()
    for key in (programme, programme.casefold()):
        if key in cache:
            return cache[key]
    return 3


def _student_has_active_hold(student: StudentProfile, office: str) -> bool:
    """Does this student have an active Hold blocking the given office?"""
    type_map = {
        'FINANCE': 'FINANCE',
        'LIBRARY': 'LIBRARY',
    }
    target_type = type_map.get(office)
    if target_type is None:
        return False
    return Hold.objects.filter(
        student=student, type=target_type, is_active=True,
    ).exists()


def _student_has_unpaid_bill(student: StudentProfile) -> bool:
    return StudentBill.objects.filter(
        student=student, status__in=['UNPAID', 'PARTIAL']
    ).exists()


def _bulk_clearance_method(self, *, dry_run: bool = False) -> dict:
    """Initiate ClearanceRecord (and items) for graduation-eligible students.

    Pre-clears each office where the student has no blocking signal:
      * FINANCE — no FINANCE hold and no UNPAID/PARTIAL bill,
      * LIBRARY — no LIBRARY hold,
      * REGISTRAR/HOD/HOSTEL — left PENDING (require human checkoff).
    Idempotent — students with an existing ClearanceRecord are skipped.
    """
    eligible = _bulk_clearance_eligible()
    existing_ids = set(
        ClearanceRecord.objects.values_list('student_id', flat=True)
    )

    plan: list[dict] = []
    for s in eligible:
        if s.id in existing_ids:
            plan.append({
                'student_id': s.student_id,
                'student_pk': s.id,
                'action': 'skip',
                'reason': 'already_initiated',
            })
            continue
        pre_cleared: list[str] = []
        for office in CLEARANCE_OFFICES:
            if office == 'FINANCE':
                if (
                    not _student_has_active_hold(s, 'FINANCE')
                    and not _student_has_unpaid_bill(s)
                ):
                    pre_cleared.append(office)
            elif office == 'LIBRARY':
                if not _student_has_active_hold(s, 'LIBRARY'):
                    pre_cleared.append(office)
        plan.append({
            'student_id': s.student_id,
            'student_pk': s.id,
            'action': 'initiate',
            'pre_cleared': pre_cleared,
        })

    summary: dict = {
        'eligible_count': len(eligible),
        'initiate_count': sum(1 for p in plan if p['action'] == 'initiate'),
        'skip_count': sum(1 for p in plan if p['action'] == 'skip'),
        'plan': plan,
        'dry_run': dry_run,
    }

    if dry_run:
        return summary

    initiated: list[str] = []
    cleared_per_student: dict[str, list[str]] = {}
    students_by_pk = {s.id: s for s in eligible}
    actor = system_actor('bulk_initiate_clearance')

    with transaction.atomic():
        for entry in plan:
            if entry['action'] != 'initiate':
                continue
            s = students_by_pk[entry['student_pk']]
            record = ClearanceRecord.objects.create(
                student=s,
                student_name=getattr(s.user, 'get_full_name', lambda: '')() or s.student_id,
                initiated_by=actor,
            )
            for office in CLEARANCE_OFFICES:
                cleared = office in entry['pre_cleared']
                ClearanceItem.objects.create(
                    clearance=record, office=office,
                    status='CLEARED' if cleared else 'PENDING',
                    cleared_by=actor if cleared else '',
                    cleared_by_name=actor if cleared else '',
                    cleared_at=timezone.now() if cleared else None,
                )
            initiated.append(s.student_id)
            cleared_per_student[s.student_id] = entry['pre_cleared']

    summary['initiated'] = initiated
    summary['pre_cleared_per_student'] = cleared_per_student
    audit_system(
        action='AUTO_BULK_CLEARANCE',
        task_name='bulk_initiate_clearance',
        entity_name='clearance_records',
        entity_id='',
        details=(
            f'Initiated clearance for {len(initiated)} student(s); '
            f'{summary["skip_count"]} already initiated.'
        ),
        new_value={'initiated': initiated},
    )
    return summary


# Attach the helper as a method on AutomationService.
AutomationService.bulk_initiate_clearance = _bulk_clearance_method  # type: ignore[attr-defined]
