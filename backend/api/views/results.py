"""
UniFlow SIS — Results domain views.
"""

import csv
import io
import math
import re
import hashlib
import hmac
from django.conf import settings
from collections import defaultdict

from rest_framework import viewsets, status, filters
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError, NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView
from django.db.models import Q
from django.db import IntegrityError, transaction
from django.contrib.auth.models import User, Group, Permission
from django.contrib.contenttypes.models import ContentType
from django.utils import timezone
from decimal import Decimal

from api.models import *  # noqa: F403
from api.serializers import *  # noqa: F403
from api.serializers.transcript import TranscriptResponseSerializer
from api.serializers.historical_import import HistoricalImportRequestSerializer, HistoricalImportResponseSerializer
from api.serializers.results import AnonymousTutorAssessmentSerializer, IdentifiedTutorAssessmentPageSerializer
from drf_spectacular.utils import extend_schema, PolymorphicProxySerializer
from api.grade_service import compute_grade
from api.services.promotion_rules import resolve_programme_for_student
from api.services.promotion_service import PromotionService
from .permissions import HasUniFlowPermission, IsAdminGroup, IsStaffRole, IsAdminOrHOD, IsAdminOrPrincipal, IsAdminOrHODOrRegistrar, IsOwnerOrStaff, require_uniflow_permission, user_has_uniflow_permission, _in_group, _student_profile_for_user


# ── Nursing-standard assessment weights ──────────────────────────────────────
WEIGHT_QUIZ   = 15
WEIGHT_MIDSEM = 25
WEIGHT_EXAM   = 60

MAX_HISTORICAL_CSV_SIZE_BYTES = 10 * 1024 * 1024
HISTORICAL_IMPORT_MODES = {'CURRENT_STUDENT', 'ALUMNI_WITH_SCORES', 'ALUMNI_SERVICE_ONLY'}
HISTORICAL_REGISTRATION_TYPES = {'REGULAR', 'RESIT', 'TRAIL'}
HISTORICAL_ATTEMPT_TYPE_ORDER = {'REGULAR': 0, 'TRAIL': 1, 'RESIT': 2}

HISTORICAL_HEADER_ALIASES = {
    'studentid': 'student_id',
    'student_no': 'student_id',
    'student_number': 'student_id',
    'index_number': 'student_id',
    'registration_number': 'student_id',
    'student_name': 'student_name',
    'name': 'student_name',
    'programme': 'programme_code',
    'program': 'programme_code',
    'programme_id': 'programme_code',
    'program_id': 'programme_code',
    'programme_code': 'programme_code',
    'program_code': 'programme_code',
    'level': 'level',
    'current_level': 'level',
    'course_level': 'course_level',
    'course_lvl': 'course_level',
    'current_programme_year': 'current_programme_year',
    'current_program_year': 'current_programme_year',
    'academic_year': 'academic_year',
    'year': 'academic_year',
    'semester': 'semester',
    'course_code': 'course_code',
    'coursecode': 'course_code',
    'course_title': 'course_title',
    'course_name': 'course_title',
    'credit_hours': 'credit_hours',
    'credit_units': 'credit_hours',
    'credits': 'credit_hours',
    'ca_score': 'ca_score',
    'ca': 'ca_score',
    'continuous_assessment': 'ca_score',
    'quiz_score': 'quiz_score',
    'midsem_score': 'midsem_score',
    'exam_score': 'exam_score',
    'final_exam_score': 'exam_score',
    'total_score': 'total_score',
    'score': 'total_score',
    'grade': 'grade',
    'email': 'email',
    'registration_type': 'registration_type',
    'registration_type_regular_resit': 'registration_type',
    'registration_type_regular_resit_trail': 'registration_type',
    'registrationtyperegularresit': 'registration_type',
    'registrationtyperegularresittrail': 'registration_type',
    'attempt_number': 'attempt_number',
    'attempt': 'attempt_number',
}


def _canonical_historical_header(value):
    normalized = re.sub(r'[^a-z0-9]+', '_', str(value or '').strip().lower()).strip('_')
    compact = normalized.replace('_', '')
    return HISTORICAL_HEADER_ALIASES.get(normalized) or HISTORICAL_HEADER_ALIASES.get(compact) or normalized


def _parse_historical_csv_upload(file_obj, mode):
    try:
        text = file_obj.read().decode('utf-8-sig')
    except UnicodeDecodeError:
        return [], ['File is not valid UTF-8 text. Save your Excel file as "CSV UTF-8" format.']

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        return [], ['CSV file is empty or has no header row.']

    canonical_headers = {_canonical_historical_header(field) for field in reader.fieldnames if field}
    read_columns = {'student_id', 'student_name', 'programme_code', 'email'}
    if mode != 'ALUMNI_SERVICE_ONLY':
        read_columns |= {
            'level', 'current_programme_year', 'academic_year', 'semester', 'course_code',
            'course_title', 'credit_hours', 'total_score', 'registration_type', 'attempt_number',
        }
    if mode == 'CURRENT_STUDENT':
        read_columns.add('course_level')
    first_headers = {}
    parse_errors = []
    for field in reader.fieldnames:
        canonical = _canonical_historical_header(field)
        if canonical not in read_columns:
            continue
        if canonical in first_headers:
            parse_errors.append(f'Columns "{first_headers[canonical]}" and "{field}" both mean {canonical}; keep one.')
        else:
            first_headers[canonical] = field
    required = {'student_id', 'student_name', 'programme_code'}
    if mode != 'ALUMNI_SERVICE_ONLY':
        required |= {
            'academic_year',
            'semester',
            'course_code',
            'course_title',
            'credit_hours',
            'total_score',
        }
    missing = required - canonical_headers
    if missing:
        parse_errors.append(f'Missing required columns: {", ".join(sorted(missing))}')
    if parse_errors:
        return [], parse_errors

    rows = []
    for row_number, raw_row in enumerate(reader, start=2):
        row = {'_row_number': row_number}
        if any(str(value or '').strip() for value in raw_row.get(None, [])):
            row['_row_errors'] = ['Row has more values than columns.']
        for raw_key, value in raw_row.items():
            if raw_key is None:
                continue
            row[_canonical_historical_header(raw_key)] = str(value or '').strip()

        if not row.get('ca_score'):
            quiz_raw = row.get('quiz_score', '')
            midsem_raw = row.get('midsem_score', '')
            try:
                if quiz_raw or midsem_raw:
                    row['ca_score'] = str(float(quiz_raw or 0) + float(midsem_raw or 0))
            except ValueError:
                row['ca_score'] = quiz_raw or midsem_raw
        rows.append(row)

    return rows, []


def _historical_parse_detail(errors):
    def excerpt(match):
        value = match.group(1)
        return '"' + (value[:40] + '…' if len(value) > 40 else value) + '"'

    reasons = [re.sub(r'"([^\"]*)"', excerpt, str(reason)) for reason in errors[:3]]
    suffix = f'; and {len(errors) - 3} more' if len(errors) > 3 else ''
    prefix = 'CSV parsing failed: '
    body = '; '.join(reasons)
    available = 300 - len(prefix) - len(suffix)
    if len(body) > available:
        body = body[:available - 1] + '…'
    return prefix + body + suffix


def _historical_float(row, field, errors, *, min_val=0, max_val=100):
    raw = str(row.get(field, '')).strip()
    row_number = row.get('_row_number')
    if not raw:
        errors.append({'row': row_number, 'message': f'{field} is empty'})
        return None
    try:
        value = float(raw)
    except ValueError:
        errors.append({'row': row_number, 'message': f'{field} value "{raw}" is not a valid number'})
        return None
    if not math.isfinite(value):
        errors.append({'row': row_number, 'message': f'{field} value "{raw}" is not a valid number'})
        return None
    if value < min_val or value > max_val:
        errors.append({'row': row_number, 'message': f'{field} value {value} is outside range {min_val}-{max_val}'})
        return None
    return value


def _historical_int(row, field, errors, *, min_val=1, max_val=None, default=None):
    raw = str(row.get(field, '')).strip()
    if not raw:
        return default
    row_number = row.get('_row_number')
    try:
        value = int(raw)
    except ValueError:
        errors.append({'row': row_number, 'message': f'{field} value "{raw}" is not a valid integer'})
        return None
    if value < min_val:
        errors.append({'row': row_number, 'message': f'{field} value {value} is below {min_val}'})
        return None
    if max_val is not None and value > max_val:
        errors.append({'row': row_number, 'message': f'{field} value {value} is above {max_val}'})
        return None
    return value


def _historical_academic_year(raw, row_number, errors):
    value = str(raw or '').strip().replace('-', '/')
    parts = [part.strip() for part in value.split('/')]
    if len(parts) != 2 or any(re.fullmatch(r'[0-9]{4}', part) is None for part in parts):
        errors.append({'row': row_number, 'message': f'academic_year value "{raw}" must use YYYY/YYYY format'})
        return ''
    try:
        start = int(parts[0])
        end = int(parts[1])
    except ValueError:
        errors.append({'row': row_number, 'message': f'academic_year value "{raw}" must use numeric years'})
        return ''
    if not (1900 <= start <= 2100 and 1900 <= end <= 2100):
        errors.append({'row': row_number, 'message': f'academic_year value "{raw}" must use years between 1900 and 2100'})
        return ''
    if end != start + 1:
        errors.append({'row': row_number, 'message': f'academic_year value "{raw}" must cover one academic year'})
        return ''
    return f'{start}/{end}'


def _historical_semester(raw, row_number, errors):
    value = str(raw or '').strip()
    if value.lower().startswith('semester '):
        value = value.split()[-1]
    if value not in {'1', '2'}:
        errors.append({'row': row_number, 'message': f'semester value "{raw}" must be 1 or 2'})
        return ''
    return value


def _historical_registration_type(raw):
    value = str(raw or '').strip().upper() or 'REGULAR'
    return value if value in HISTORICAL_REGISTRATION_TYPES else ''


# ── bulk_upload status allow-list ────────────────────────────────────────────
# Terminal statuses (PUBLISHED, BOARD_APPROVED, ARCHIVED) must only be reached
# through their dedicated endpoints, which trigger GPA recompute and student
# notifications. The grading-sheet upload must never write them directly.
BULK_UPLOAD_STATUS_ALLOWLIST = {
    'Tutor':     {'DRAFT', 'SUBMITTED'},
    'HOD':       {'DRAFT', 'SUBMITTED', 'DEPT_APPROVED', 'DEPT_RETURNED'},
    'Admin':     {'DRAFT', 'SUBMITTED', 'DEPT_APPROVED', 'DEPT_RETURNED', 'PRINCIPAL_APPROVED'},
    'Registrar': {'DRAFT', 'SUBMITTED', 'DEPT_APPROVED', 'DEPT_RETURNED', 'PRINCIPAL_APPROVED'},
}


def _audit_id_list(ids):
    values = [str(value) for value in ids]
    joined = ','.join(values)
    limit = AuditLog._meta.get_field('entity_id').max_length
    return (joined, None) if len(joined) <= limit else ('batch', {'ids': values})


def _bulk_upload_required_permissions(records):
    required = set()
    for rec in records:
        if any(field in rec for field in ('quiz_score', 'midsem_score', 'quiz_max', 'midsem_max')):
            required.add('results.enter_ca')
        if not rec.get('mount_id') and 'exam_score' in rec:
            required.add('results.enter_exam')
        if str(rec.get('status') or '').strip().upper() == 'SUBMITTED':
            required.add('results.submit')
    return required


def _reject_cross_department(user, result_ids, action_name):
    """Return a 403 ``Response`` when an HOD targets results outside their
    department, else ``None``.

    Fails CLOSED when the HOD has no StaffProfile department set — returns
    403 instructing the HOD to contact an administrator.  Also rejects when
    targeted course codes fall outside the HOD's department.
    """
    if not _in_group(user, 'HOD'):
        return None
    if _in_group(user, 'Admin'):
        return None
    staff = StaffProfile.objects.filter(user=user).first()
    hod_dept = (staff.department if staff else '').strip()
    if not hod_dept:
        return Response(
            {'detail': 'Your staff profile has no department set. '
                       'Contact an administrator to configure your department before approving results.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    target_codes = set(
        AcademicResult.objects.filter(id__in=result_ids).values_list('course_code', flat=True)
    )
    if not target_codes:
        return None
    known_codes = set(
        Course.objects.filter(code__in=target_codes).values_list('code', flat=True)
    )
    unknown_codes = target_codes - known_codes
    if unknown_codes:
        return Response(
            {'detail': f'Cannot {action_name}: course codes {sorted(unknown_codes)} '
                       f'have no catalog entry. Contact an administrator.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    target_known = target_codes & known_codes
    if not target_known:
        return None
    in_dept_codes = set(
        Course.objects.filter(code__in=target_known, department=hod_dept)
        .values_list('code', flat=True)
    )
    foreign_codes = target_known - in_dept_codes
    if not foreign_codes:
        return None
    return Response(
        {
            'detail': (
                f'Cross-department {action_name} blocked. '
                f'Courses outside your department ({hod_dept}): '
                f'{sorted(foreign_codes)}'
            ),
        },
        status=status.HTTP_403_FORBIDDEN,
    )


def _notify_dept_return(returned_result_ids, reason, actor):
    """Post an AppNotification to each tutor whose results were bounced.

    Tutor identity is resolved from AcademicResult.submitted_by (preferred,
    since that is the person who last touched the row) with a fallback to
    CourseOffering.tutor when submitted_by is blank. Swallows errors — the
    status flip has already happened and a notification failure must not
    roll it back.
    """
    if not returned_result_ids:
        return
    try:
        with transaction.atomic():
            rows = list(
                AcademicResult.objects.filter(id__in=returned_result_ids)
                .values('id', 'course_code', 'semester_id', 'submitted_by', 'student__student_id')
            )
            tutor_rows = {}
            for row in rows:
                tutor = (row.get('submitted_by') or '').strip()
                if not tutor:
                    offering = (
                        CourseOffering.objects
                        .filter(course__code=row['course_code'], semester=row['semester_id'])
                        .select_related('tutor')
                        .first()
                    )
                    if offering and offering.tutor:
                        tutor = offering.tutor.username
                if not tutor:
                    continue
                tutor_rows.setdefault(tutor, []).append(row)
            for tutor_id, grouped in tutor_rows.items():
                courses = sorted({r['course_code'] for r in grouped})
                AppNotification.objects.create(
                    user_id=tutor_id,
                    title='Results returned for correction',
                    message=(
                        f'{actor.username if actor else "HOD"} returned {len(grouped)} result(s) '
                        f'in {", ".join(courses)}. '
                        + (f'Reason: {reason}' if reason else 'No reason provided.')
                        + ' Edit and resubmit.'
                    ),
                    type='RESULT',
                    link_to='/results-entry',
                )
    except Exception:
        # Best-effort — do not break the approval transaction.
        pass


def _active_academic_config_for_assessment(cfg):
    active = (
        AcademicConfig.objects
        .filter(is_open=True)
        .order_by('-academic_year', '-semester')
        .first()
    )
    if active:
        return active
    return (
        AcademicConfig.objects
        .filter(semester=cfg.semester)
        .order_by('-academic_year')
        .first()
    )


def _assessment_gate_context(student_profile):
    """
    Returns a dict describing pending tutor evaluations for the active
    assessment window, or None when no gate should apply.

    Shape when gate active:
        {
            'pending_course_ids': set[str],   # offering PKs as strings
            'pending_count': int,
            'active_semester_id': str,        # AcademicResult.semester_id form
            'active_semester_code': str,      # '1' | '2' (AssessmentConfig.semester)
        }

    Gate is inactive when:
      - SystemFeatureFlag('student_lecturer_assessment') is OFF (admin kill switch)
      - no AssessmentConfig row is_active=True
      - no AcademicConfig aligns with the active semester code
      - the student has zero registered offerings in that semester
      - every registered offering already has a submitted TutorAssessment
    """
    if student_profile is None:
        return None
    # Admin-level kill switch — must match frontend's feature flag check so
    # toggling 'Lecturer Assessment' off in AdminFeatureControl fully disables
    # the gate on both client and server, regardless of the HOD's per-semester
    # AssessmentConfig row.
    flag = SystemFeatureFlag.objects.filter(key='student_lecturer_assessment').first()
    if flag and not flag.enabled:
        return None
    cfg = AssessmentConfig.objects.filter(is_active=True).order_by('-updated_at').first()
    if not cfg:
        return None
    ac = _active_academic_config_for_assessment(cfg)
    if not ac:
        return None
    try:
        start_year = int(str(ac.academic_year).split('/')[0])
    except (ValueError, AttributeError):
        return None
    active_semester_code = str(ac.semester)
    active_semester_id = f'{start_year}_{start_year + 1}_{active_semester_code}'
    registered_ids = set(
        str(i) for i in CourseRegistration.objects.filter(
            student=student_profile,
            offering__semester=active_semester_code,
            offering__year=start_year,
        ).values_list('offering_id', flat=True)
    )
    if not registered_ids:
        return None
    submitted = set(
        TutorAssessment.objects.filter(
            student=student_profile, semester=active_semester_code
        ).values_list('course_id', flat=True)
    )
    pending = registered_ids - submitted
    if not pending:
        return None
    return {
        'pending_course_ids': pending,
        'pending_count': len(pending),
        'active_semester_id': active_semester_id,
        'active_semester_code': active_semester_code,
    }


def _calc_grade(score: float) -> str:
    """Convert a 0-100 weighted total to a letter grade (Nursing standard)."""
    if score >= 80: return 'A'
    if score >= 75: return 'B+'
    if score >= 70: return 'B'
    if score >= 65: return 'C+'
    if score >= 60: return 'C'
    if score >= 55: return 'D+'
    if score >= 50: return 'D'
    return 'E'


def _calc_weighted_score(
    quiz: float, midsem: float, exam: float,
    quiz_max: float = 100, midsem_max: float = 100, exam_max: float = 100,
) -> float:
    """Return a 0-100 weighted total using the Nursing standard weights."""
    qmax = quiz_max or 100
    mmax = midsem_max or 100
    emax = exam_max or 100
    return round(
        (quiz / qmax) * WEIGHT_QUIZ +
        (midsem / mmax) * WEIGHT_MIDSEM +
        (exam / emax) * WEIGHT_EXAM,
        2,
    )


def _is_resit_attempt(registration_type: str | None) -> bool:
    return registration_type in ('TRAIL', 'RESIT')


def _calc_resit_score(raw_score: float) -> float:
    return min(min(raw_score, 100.0), 50.0)


def _score_context(row_number: int, profile=None, course_code: str = '') -> str:
    student_bits = []
    if profile is not None:
        if getattr(profile, 'student_id', None):
            student_bits.append(profile.student_id)
        name = f'{getattr(profile.user, "first_name", "")} {getattr(profile.user, "last_name", "")}'.strip() if getattr(profile, 'user', None) else ''
        if name:
            student_bits.append(name)
    student_label = ' / '.join(student_bits) if student_bits else 'unknown student'
    course_label = course_code or 'unknown course'
    return f'Row {row_number}: {student_label} / {course_label}'


def _programme_result_filter(programme_id='', programme_name=''):
    programme_id = str(programme_id or '').strip()
    programme_name = str(programme_name or '').strip()
    names = set()
    programme_ids = set()

    if programme_id:
        programme_ids.add(programme_id)
        programme = Programme.objects.filter(pk=programme_id).first() if programme_id.isdigit() else None
        if programme:
            names.add(programme.name)
        legacy_programme = Programme.objects.filter(legacy_firestore_id=programme_id).first()
        if legacy_programme:
            names.add(legacy_programme.name)
            programme_ids.add(str(legacy_programme.pk))

    if programme_name:
        names.add(programme_name)
        for programme in Programme.objects.filter(name__iexact=programme_name):
            programme_ids.add(str(programme.pk))

    query = Q()
    for name in names:
        query |= Q(student__program__iexact=name)
    if programme_ids:
        mount_ids = [
            str(pk) for pk in CourseOffering.objects.filter(programme_id__in=programme_ids)
            .values_list('pk', flat=True)
        ]
        if mount_ids:
            query |= Q(mount_id__in=mount_ids)
    return query


def _department_result_filter(department=''):
    department = str(department or '').strip()
    if not department:
        return Q()
    dept_codes = set(Course.objects.filter(department=department).values_list('code', flat=True))
    query = Q(student__department__iexact=department)
    if dept_codes:
        query |= Q(course_code__in=dept_codes)
    return query


def _to_optional_float(value):
    if value in (None, ''):
        return None
    return float(value)


def _is_single_score_offering(offering, registration_type: str | None = None, course_code: str = '') -> bool:
    if _is_resit_attempt(registration_type):
        return True
    if offering is None:
        return str(course_code or '').upper().startswith('VP ')
    return (
        offering.semester_type == 'RESIT'
        or offering.grading_type in {'VACATION_PRACTICAL', 'PATIENT_FAMILY_CARE'}
        or str(getattr(offering.course, 'code', course_code) or course_code).upper().startswith('VP ')
    )


def _ca_denominator_locked(result: AcademicResult | None) -> bool:
    if result is None:
        return False
    return (
        result.status != 'DRAFT'
        or bool(result.is_ca_published)
        or bool(result.return_reason)
        or result.submitted_at is not None
    )


def _changed_number(new_value, old_value) -> bool:
    if new_value in (None, ''):
        return False
    if old_value in (None, ''):
        return True
    return float(new_value) != float(old_value)


_EXAM_UNCHANGED = object()


def _requested_exam_state(rec, existing, is_single_score):
    """Return (requested exam or sentinel, effective change) before row validation.

    Invalid numbers remain the responsibility of the existing numeric error path.
    Unlike _changed_number, an explicit null is a request to clear the exam.
    """
    requested = _EXAM_UNCHANGED
    if 'exam_score' in rec:
        requested = rec['exam_score']
    if is_single_score and requested in (None, '', _EXAM_UNCHANGED) and 'score' in rec:
        requested = rec['score']
    if requested is _EXAM_UNCHANGED:
        return requested, False
    try:
        requested = _to_optional_float(requested)
    except (TypeError, ValueError):
        return _EXAM_UNCHANGED, False
    old_exam = existing.exam_score if existing else None
    return requested, requested != old_exam


class _ResultCreateConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = 'This result was changed by someone else while saving. Reload and try again.'


class AcademicResultViewSet(viewsets.ModelViewSet):
    """
    /api/results/
    Academic results with status and semester filtering.
    Query params (staff only): ?status=SUBMITTED&semester_id=2024_2025_1
    """

    serializer_class = AcademicResultSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['course_code', 'student__student_id', 'status']
    ordering_fields = ['semester_id', 'course_code', 'score', 'status']

    def get_queryset(self):
        user = self.request.user
        qs = AcademicResult.objects.select_related('student')

        if not _in_group(user, 'Admin', 'HOD', 'Principal', 'Registrar', 'Tutor'):
            # Students see only their own results in specific visible statuses
            profile = _student_profile_for_user(user)
            if not profile:
                return AcademicResult.objects.none()
            
            qs = qs.filter(student=profile)
            
            # Respect explicit status filter if provided (must be in allowed list)
            allowed_statuses = ['SUBMITTED', 'DEPT_APPROVED', 'PRINCIPAL_APPROVED', 'PUBLISHED', 'BOARD_APPROVED']
            status_filter = self.request.query_params.get('status')
            
            if status_filter:
                if status_filter in allowed_statuses:
                    qs = qs.filter(status=status_filter)
                else:
                    # Requesting a hidden status (like DRAFT) returns nothing for students
                    return AcademicResult.objects.none()
            else:
                qs = qs.filter(status__in=allowed_statuses)

            # Tutor-evaluation gate: hide PUBLISHED rows for the active
            # assessment semester until the student has evaluated every
            # registered course for that semester. In-flight statuses
            # (SUBMITTED / DEPT_APPROVED / PRINCIPAL_APPROVED) remain visible
            # so the pre-publish CA UX is unaffected.
            gate = _assessment_gate_context(profile)
            if gate:
                qs = qs.exclude(status='PUBLISHED', semester_id=gate['active_semester_id'])

            return qs

        # Optional staff filters
        status_filter = self.request.query_params.get('status')
        if status_filter:
            qs = qs.filter(status=status_filter)

        semester_filter = self.request.query_params.get('semester_id')
        if semester_filter:
            qs = qs.filter(semester_id=semester_filter)

        course_code_filter = self.request.query_params.get('course_code')
        if course_code_filter:
            qs = qs.filter(course_code=course_code_filter)

        mount_id_filter = (
            self.request.query_params.get('mount_id')
            or self.request.query_params.get('mountId')
            or self.request.query_params.get('mount')
        )
        if mount_id_filter:
            qs = qs.filter(mount_id=str(mount_id_filter))

        student_filter = self.request.query_params.get('student')
        if student_filter:
            qs = qs.filter(student__student_id=student_filter)

        department_filter = self.request.query_params.get('department')
        if department_filter:
            qs = qs.filter(_department_result_filter(department_filter))

        programme_filter = _programme_result_filter(
            self.request.query_params.get('programme_id'),
            self.request.query_params.get('programme') or self.request.query_params.get('program'),
        )
        if programme_filter:
            qs = qs.filter(programme_filter)

        if _in_group(user, 'HOD') and not _in_group(user, 'Admin', 'Principal', 'Registrar'):
            staff = StaffProfile.objects.filter(user=user).first()
            hod_dept = (staff.department if staff else '').strip()
            if hod_dept:
                dept_codes = set(
                    Course.objects.filter(department=hod_dept)
                    .values_list('code', flat=True)
                )
                qs = qs.filter(course_code__in=dept_codes)
            else:
                return AcademicResult.objects.none()

        if _in_group(user, 'Tutor') and not _in_group(user, 'Admin', 'HOD', 'Principal', 'Registrar'):
            tutor_mount_ids = [
                str(pk) for pk in CourseOffering.objects.filter(tutor=user)
                .values_list('pk', flat=True)
            ]
            tutor_codes = list(
                CourseOffering.objects.filter(tutor=user)
                .values_list('course__code', flat=True)
            )
            qs = qs.filter(
                Q(mount_id__in=tutor_mount_ids) |
                Q(mount_id='', course_code__in=tutor_codes)
            )

        return qs

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        if self.action in ('mark_viewed',):
            return [IsAuthenticated()]
        if self.action in ('bulk_upload',):
            return [IsStaffRole()]
        if self.action in ('dept_approve',):
            return [HasUniFlowPermission('results.approve_dept'), IsAdminOrHOD()]
        if self.action in ('dept_return',):
            return [HasUniFlowPermission('results.return'), IsAdminOrHOD()]
        if self.action in ('principal_approve',):
            return [HasUniFlowPermission('results.approve_principal'), IsAdminOrPrincipal()]
        if self.action in ('publish',):
            return [HasUniFlowPermission('results.publish'), IsAdminGroup()]
        if self.action in ('correct',):
            return [HasUniFlowPermission('results.correct'), IsAdminOrHOD()]
        if self.action in ('historical_import', 'historical_import_validate'):
            return [HasUniFlowPermission('results.historical_import'), IsAdminGroup()]
        if self.action in ('board_report',):
            return [HasUniFlowPermission('reports.view_analytics'), IsStaffRole()]
        return [IsAdminOrHOD()]  # destroy, create, update, partial_update

    def create(self, request, *args, **kwargs):
        return Response(
            {'detail': 'Direct create is disabled. Use bulk-upload.'},
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )

    def update(self, request, *args, **kwargs):
        return Response(
            {'detail': 'Direct update is disabled. Use bulk-upload.'},
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )

    def partial_update(self, request, *args, **kwargs):
        return Response(
            {'detail': 'Direct update is disabled. Use bulk-upload.'},
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )

    # ── Custom business-logic actions ────────────────────────────────────────

    @action(detail=False, methods=['post'], url_path='correct', permission_classes=[require_uniflow_permission('results.correct'), IsAdminOrHOD])
    @transaction.atomic
    def correct(self, request):
        """Admin/HOD student-directory correction flow.

        Corrections always land back in SUBMITTED so normal department,
        principal, and publish approvals must happen again.
        """
        student_id = str(request.data.get('student_id') or request.data.get('studentId') or '').strip()
        offering_id = request.data.get('offering_id') or request.data.get('offeringId')
        semester_id = str(request.data.get('semester_id') or request.data.get('semesterId') or '').strip()
        if not student_id or not offering_id:
            return Response(
                {'detail': 'student_id and offering_id are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        student = StudentProfile.objects.filter(student_id=student_id).select_related('user').first()
        if student is None:
            return Response({'detail': 'Student not found.'}, status=status.HTTP_404_NOT_FOUND)

        if _in_group(request.user, 'HOD') and not _in_group(request.user, 'Admin'):
            staff = StaffProfile.objects.filter(user=request.user).first()
            hod_dept = (staff.department if staff else '').strip()
            if not hod_dept or (student.department or '').strip().lower() != hod_dept.lower():
                return Response(
                    {'detail': 'HODs may correct only students in their department.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        registration = (
            CourseRegistration.objects
            .select_related('offering__course', 'student')
            .filter(student=student, offering_id=offering_id)
            .first()
        )
        if registration is None:
            return Response(
                {'detail': 'Student is not registered for this course offering.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        offering = registration.offering
        derived_semester_id = offering.standard_semester_id
        if semester_id and semester_id != derived_semester_id:
            return Response(
                {'detail': 'Selected course is not registered in the requested semester.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        semester_id = derived_semester_id
        registration_type = 'RESIT' if offering.semester_type == 'RESIT' else registration.registration_type

        # Match publication and GPA refresh: lock the student before result or snapshot writes.
        student = StudentProfile.objects.select_for_update().get(pk=student.pk)
        existing_results = (
            AcademicResult.objects.select_for_update()
            .filter(student=student, course_code=offering.course.code, semester_id=semester_id)
            .order_by('-updated_at', '-id')
        )
        result = existing_results.filter(mount_id=str(offering.id)).first()
        if result is None:
            if _is_resit_attempt(registration_type):
                result = existing_results.filter(registration_type__in=('TRAIL', 'RESIT')).first()
            else:
                result = existing_results.exclude(registration_type__in=('TRAIL', 'RESIT')).first()
        created = result is None
        if result is None:
            result = AcademicResult(
                student=student,
                course_code=offering.course.code,
                semester_id=semester_id,
                mount_id=str(offering.id),
            )

        def numeric(name, default=None):
            raw = request.data.get(name)
            if raw is None and '_' in name:
                head, tail = name.split('_', 1)
                raw = request.data.get(f'{head}{tail.title().replace("_", "")}')
            if raw in (None, ''):
                return default
            try:
                return float(raw)
            except (TypeError, ValueError):
                raise ValidationError({name: 'Must be a number.'})

        old_status = result.status
        is_resit = _is_resit_attempt(registration_type)
        if is_resit:
            exam_score = numeric('exam_score')
            if exam_score is None:
                return Response({'detail': 'Resit/trail score is required.'}, status=status.HTTP_400_BAD_REQUEST)
            if exam_score < 0 or exam_score > 100:
                return Response({'detail': 'Resit/trail score must be between 0 and 100.'}, status=status.HTTP_400_BAD_REQUEST)
            result.quiz_score = None
            result.midsem_score = None
            result.quiz_max = 100.0
            result.midsem_max = 100.0
            result.exam_max = 100.0
            result.exam_score = exam_score
            result.score = _calc_resit_score(exam_score)
        else:
            quiz_score = numeric('quiz_score')
            midsem_score = numeric('midsem_score')
            exam_score = numeric('exam_score')
            quiz_max = numeric('quiz_max', result.quiz_max or 100.0)
            midsem_max = numeric('midsem_max', result.midsem_max or 100.0)
            incoming_exam_max = numeric('exam_max', result.exam_max or 100.0)
            exam_max = 100.0
            if _ca_denominator_locked(result) and (
                _changed_number(quiz_max, result.quiz_max)
                or _changed_number(midsem_max, result.midsem_max)
                or _changed_number(incoming_exam_max, result.exam_max or 100.0)
            ):
                return Response(
                    {'detail': 'Quiz, Mid-Semester, and Exam max scores are locked after result release. Correct student scores without changing assessment max scores.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            required = {
                'quiz_score': quiz_score,
                'midsem_score': midsem_score,
                'exam_score': exam_score,
            }
            missing = [key for key, value in required.items() if value is None]
            if missing:
                return Response(
                    {'detail': f'Missing required scores: {", ".join(missing)}.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            for label, value, max_value in (
                ('quiz_score', quiz_score, quiz_max),
                ('midsem_score', midsem_score, midsem_max),
                ('exam_score', exam_score, exam_max),
            ):
                if max_value is None or max_value <= 0 or max_value > 100:
                    return Response({'detail': f'{label.replace("_score", "_max")} must be between 1 and 100.'}, status=status.HTTP_400_BAD_REQUEST)
                if value < 0 or value > max_value:
                    return Response({'detail': f'{label} must be between 0 and {max_value:g}.'}, status=status.HTTP_400_BAD_REQUEST)
            result.quiz_score = quiz_score
            result.midsem_score = midsem_score
            result.exam_score = exam_score
            result.quiz_max = quiz_max
            result.midsem_max = midsem_max
            result.exam_max = 100.0
            result.score = min(_calc_weighted_score(quiz_score, midsem_score, exam_score, quiz_max, midsem_max, exam_max), 100.0)

        result.registration_type = registration_type
        result.grade = _calc_grade(result.score)
        try:
            grade_letter, grade_point = compute_grade(Decimal(str(result.score)), offering.grading_type)
            result.grade_letter = grade_letter
            result.grade_point = grade_point
        except Exception:
            result.grade_letter = result.grade
            result.grade_point = Decimal('0.00')
        result.status = 'SUBMITTED'
        result.is_ca_published = False
        result.is_viewed = False
        result.is_active_for_gpa = False
        result.exam_entered = True
        result.return_reason = ''
        result.returned_at = None
        result.returned_by = ''
        result.returned_by_tier = ''
        result.submitted_at = timezone.now()
        result.submitted_by = request.user.username
        result.mount_id = str(offering.id)
        result.save()

        if old_status == 'PUBLISHED':
            GpaSnapshot.objects.filter(student=student, semester_id=semester_id).delete()
            from api.services import GPAService
            GPAService().update_student_gpa(student, semester_id)
            if not GpaSnapshot.objects.filter(student=student).exists():
                StudentProfile.objects.filter(pk=student.pk).update(
                    gpa=0.0,
                    cgpa=0.0,
                    credits_earned=0,
                )

        AuditLog.objects.create(
            user_id=request.user.username,
            action='RESULT_CORRECTED',
            entity_name='academic_results',
            entity_id=str(result.id),
            old_value={'status': old_status},
            new_value={'status': result.status, 'score': result.score, 'grade': result.grade},
            details=f'Corrected {student.student_id} {result.course_code}; reset to SUBMITTED',
        )
        return Response({
            'created': created,
            'result': AcademicResultSerializer(result, context={'request': request}).data,
        })

    @action(detail=False, methods=['post'], url_path='dept-approve', permission_classes=[require_uniflow_permission('results.approve_dept'), IsAdminOrHOD])
    @transaction.atomic
    def dept_approve(self, request):
        """HOD approves results at department level.

        Optional body field ``edits`` allows score corrections to be persisted
        in the same transaction as the status flip — preventing the
        save-then-approve split on the frontend from leaving orphaned edits if
        the second call never fires.

        Body:
            {
              "ids": [17, 18, 19],
              "edits": [  # optional
                {"id": 17, "quiz_score": 12, "midsem_score": 18, "exam_score": 48},
                ...
              ]
            }
        """
        ids = request.data.get('ids', [])
        edits = request.data.get('edits', []) or []
        if not ids:
            return Response({'detail': 'No result IDs provided.'}, status=status.HTTP_400_BAD_REQUEST)

        # Department scoping: HODs may only approve results for courses inside
        # their own department. Admins bypass (they sit above departments).
        # Check fails closed ONLY when both the HOD's department AND matching
        # Course rows are configured — this lets legacy/test fixtures without
        # full StaffProfile + Course data proceed, while enforcing the scope
        # in any production-shaped environment.
        cross_dept = _reject_cross_department(request.user, ids, 'approval')
        if cross_dept is not None:
            return cross_dept

        from api.services.result_service import ResultService
        ResultService.lock_students_for_results(ids)

        # Apply inline score edits first, scoped to rows still in SUBMITTED and
        # present in ``ids``. Score/grade recomputation mirrors bulk_upload.
        id_strings = {str(i) for i in ids}
        allowed_score_fields = {
            'quiz_score', 'midsem_score', 'exam_score',
            'quiz_max', 'midsem_max', 'exam_max',
        }
        edited = 0
        for edit in edits:
            rid = edit.get('id')
            if rid is None or str(rid) not in id_strings:
                continue
            try:
                rid_int = int(rid)
            except (TypeError, ValueError):
                continue
            patch = {k: v for k, v in edit.items() if k in allowed_score_fields}
            if not patch:
                continue
            row = (
                AcademicResult.objects.select_for_update()
                .filter(id=rid_int, status='SUBMITTED')
                .first()
            )
            if not row:
                continue
            if _ca_denominator_locked(row) and (
                _changed_number(patch.get('quiz_max'), row.quiz_max)
                or _changed_number(patch.get('midsem_max'), row.midsem_max)
            ):
                raise ValidationError(
                    'Quiz and Mid-Semester max scores are locked after CA release. '
                    'Correct student CA scores without changing tutor-set max scores.'
                )
            for field, value in patch.items():
                setattr(row, field, value)
            if row.exam_score is not None:
                if _is_resit_attempt(row.registration_type):
                    row.quiz_score = None
                    row.midsem_score = None
                    row.exam_max = 100.0
                    row.score = _calc_resit_score(float(row.exam_score))
                else:
                    q = float(row.quiz_score or 0.0)
                    m = float(row.midsem_score or 0.0)
                    e = float(row.exam_score)
                    qmax = float(row.quiz_max or 100.0)
                    mmax = float(row.midsem_max or 100.0)
                    emax = float(row.exam_max or 100.0)
                    row.score = min(_calc_weighted_score(q, m, e, qmax, mmax, emax), 100.0)
                row.grade = _calc_grade(row.score)
            row.save()
            edited += 1

        count = AcademicResult.objects.filter(
            id__in=ids, status='SUBMITTED'
        ).update(status='DEPT_APPROVED')
        audit_entity, audit_extra = _audit_id_list(ids)
        AuditLog.objects.create(
            user_id=request.user.username, action='RESULT_DEPT_APPROVED',
            entity_name='academic_results', entity_id=audit_entity, new_value=audit_extra,
            details=(
                f'Dept approved {count} results'
                + (f'; edited {edited} scores' if edited else '')
            ),
        )
        return Response({'approved': count, 'edited': edited})

    @action(detail=False, methods=['post'], url_path='dept-return', permission_classes=[require_uniflow_permission('results.return'), IsAdminOrHOD])
    @transaction.atomic
    def dept_return(self, request):
        """HOD returns results to tutor for correction."""
        ids = request.data.get('ids', [])
        reason = request.data.get('reason', '')
        from django.utils import timezone

        # Department scoping — mirror dept_approve (same fail-open semantics).
        cross_dept = _reject_cross_department(request.user, ids, 'return')
        if cross_dept is not None:
            return cross_dept

        from api.services.result_service import ResultService
        ResultService.lock_students_for_results(ids)

        returned_qs = AcademicResult.objects.filter(
            id__in=ids, status__in=['SUBMITTED', 'DEPT_APPROVED']
        )
        returned_result_ids = list(returned_qs.values_list('id', flat=True))
        count = returned_qs.update(
            status='DEPT_RETURNED', return_reason=reason,
            returned_at=timezone.now(), returned_by=request.user.username,
            returned_by_tier='DEPT',
            is_ca_published=False,
        )
        _notify_dept_return(returned_result_ids, reason, request.user)
        return Response({'returned': count})

    @action(detail=False, methods=['post'], url_path='principal-approve', permission_classes=[require_uniflow_permission('results.approve_principal'), IsAdminOrPrincipal])
    @transaction.atomic
    def principal_approve(self, request):
        """Principal/Admin final approval.

        Response exposes ``approved_ids`` and ``skipped_ids`` so the client can
        reconcile partial successes — otherwise a silent mismatch (row in the
        wrong status, deleted between batch build and submit) leaves the UI
        out of sync with the database.
        """
        ids = [int(i) for i in request.data.get('ids', []) if str(i).isdigit()]
        if not ids:
            return Response({'detail': 'No result IDs provided.'}, status=status.HTTP_400_BAD_REQUEST)
        cfg = AcademicConfig.objects.order_by('-updated_at').first()
        auto_publish = bool(cfg and cfg.auto_publish_on_final_approval)
        from api.services import ResultService
        ResultService.lock_students_for_results(ids)
        eligible_qs = AcademicResult.objects.filter(id__in=ids, status='DEPT_APPROVED')
        approved_ids = list(eligible_qs.values_list('id', flat=True))
        count = eligible_qs.update(status='PRINCIPAL_APPROVED')
        skipped_ids = [i for i in ids if i not in set(approved_ids)]
        audit_entity, audit_extra = _audit_id_list(approved_ids)
        AuditLog.objects.create(
            user_id=request.user.username, action='RESULT_PRINCIPAL_APPROVED',
            entity_name='academic_results',
            entity_id=audit_entity, new_value=audit_extra,
            details=f'Principal approved {count} results; skipped {len(skipped_ids)}',
        )

        # PR 7 / B4 — opt-in auto-publish hook. Default flag is False, so
        # the existing two-step approve→publish workflow is unchanged unless
        # an admin explicitly enabled it via the AutomationSettings toggle.
        auto_published_ids: list[int] = []
        if approved_ids and auto_publish:
            from api.services.automation_service import audit_system

            outcome = ResultService().bulk_publish_results(approved_ids)
            auto_published_ids = outcome.get('published', [])
            if auto_published_ids:
                audit_system(
                    action='AUTO_PUBLISH_ON_FINAL_APPROVAL',
                    task_name='auto_publish_on_final_approval',
                    entity_name='academic_results',
                    entity_id=_audit_id_list(auto_published_ids)[0],
                    details=(
                        f'Auto-published {len(auto_published_ids)} result(s) '
                        f'immediately after principal approval.'
                    ),
                    new_value={'published': auto_published_ids},
                )

        return Response({
            'approved': count,
            'approved_ids': approved_ids,
            'skipped_ids': skipped_ids,
            'auto_published_ids': auto_published_ids,
        })

    @action(detail=False, methods=['post'], url_path='publish', permission_classes=[require_uniflow_permission('results.publish'), IsAdminGroup])
    @transaction.atomic
    def publish(self, request):
        """Publish approved results — makes them visible to students.

        Delegates status flip, GPA/CGPA recompute, and email notification to
        ResultService (Phase 2). Only results already in PRINCIPAL_APPROVED or
        legacy APPROVED may advance to PUBLISHED — the guard lives here rather
        than in the service so the service stays reusable for back-office fixes.
        """
        from api.services import ResultService

        ids = request.data.get('ids', []) or []
        candidate_ids = list(
            AcademicResult.objects.filter(
                id__in=ids, status__in=['PRINCIPAL_APPROVED', 'APPROVED']
            ).values_list('id', flat=True)
        )

        outcome = ResultService().bulk_publish_results(candidate_ids)
        published_ids = outcome['published']
        count = len(published_ids)

        audit_entity, audit_extra = _audit_id_list(published_ids)
        AuditLog.objects.create(
            user_id=request.user.username, action='RESULT_PUBLISHED',
            entity_name='academic_results',
            entity_id=audit_entity, new_value=audit_extra,
            details=f'Published {count} results',
        )
        return Response({'published': count, 'failed': outcome['failed']})

    @action(detail=False, methods=['post'], url_path='bulk-upload')
    @transaction.atomic
    def bulk_upload(self, request):
        """Bulk upload / upsert results from the frontend grading sheet."""
        records = request.data.get('records', [])
        if not records:
            return Response({'detail': 'No records provided.'}, status=status.HTTP_400_BAD_REQUEST)

        if len(records) > 500:
            return Response({'detail': 'Maximum 500 records allowed per upload batch to prevent resource exhaustion.'}, status=status.HTTP_400_BAD_REQUEST)

        can_enter_exam = user_has_uniflow_permission(request.user, 'results.enter_exam')
        for codename in sorted(_bulk_upload_required_permissions(records)):
            if not user_has_uniflow_permission(request.user, codename):
                return Response(
                    {'detail': f'Missing required permission: {codename}'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        entry_context = str(request.data.get('entry_context') or '').strip().upper()
        assigned_tutor_context = False
        if entry_context == 'ASSIGNED_TUTOR':
            if _in_group(request.user, 'Admin'):
                return Response(
                    {'detail': 'Admins do not use assigned-tutor result entry context.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            if _in_group(request.user, 'HOD'):
                assigned_tutor_context = True
            elif not _in_group(request.user, 'Tutor'):
                return Response(
                    {'detail': 'Assigned-tutor result entry context is available only to HOD users.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
        elif entry_context:
            return Response(
                {'detail': f'Invalid entry_context: {entry_context}.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Department scoping for HODs on bulk_upload. Fail-closed when the
        # HOD has no StaffProfile.department. Admin bypasses.
        hod_dept = None
        if _in_group(request.user, 'HOD') and not _in_group(request.user, 'Admin'):
            staff = StaffProfile.objects.filter(user=request.user).first()
            hod_dept = (staff.department if staff else '').strip() or None
            if not hod_dept:
                return Response(
                    {'detail': 'Your staff profile has no department set. '
                               'Contact an administrator to configure your department.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        created = 0
        updated = 0
        errors = []

        from api.services.result_service import ResultService
        pk_field = StudentProfile._meta.pk
        id_field = StudentProfile._meta.get_field('student_id')
        owned_courses = None
        if not _in_group(request.user, 'Admin', 'HOD', 'Registrar'):
            requested_codes = {str(rec.get('course_code') or '') for rec in records}
            owned_courses = set(CourseOffering.objects.filter(
                course__code__in=requested_codes, tutor=request.user,
            ).values_list('course__code', flat=True))
        candidate_pks, candidate_ids = set(), set()
        for rec in records:
            if owned_courses is not None and str(rec.get('course_code') or '') not in owned_courses:
                continue
            if rec.get('student'):
                try:
                    candidate_pks.add(pk_field.get_prep_value(rec['student']))
                except (ValueError, TypeError, OverflowError):
                    # Per-record conversion below retains the existing error.
                    pass
            student_id_number = rec.get('student_id') or rec.get('student_id_number')
            if student_id_number:
                candidate_ids.add(id_field.get_prep_value(student_id_number))
        locked_students = ResultService.lock_students(pks=candidate_pks, student_ids=candidate_ids)
        students_by_pk = {student.pk: student for student in locked_students}
        students_by_id = {student.student_id: student for student in locked_students}

        for i, rec in enumerate(records):
            # Resolve student: accept either PK (integer) or student_id (index string)
            student_pk = rec.get('student')
            student_id_number = rec.get('student_id') or rec.get('student_id_number')

            profile = None
            if student_pk:
                profile = students_by_pk.get(pk_field.get_prep_value(student_pk))

            if not profile and student_id_number:
                profile = students_by_id.get(id_field.get_prep_value(student_id_number))

            # Foreign-course rows retain student resolution/error ordering, but
            # can never reach a write through this unlocked lookup.
            if not profile and owned_courses is not None and str(rec.get('course_code') or '') not in owned_courses:
                if student_pk:
                    profile = StudentProfile.objects.filter(pk=pk_field.get_prep_value(student_pk)).first()
                if profile is None and student_id_number:
                    profile = StudentProfile.objects.filter(student_id=id_field.get_prep_value(student_id_number)).first()

            if not profile:
                errors.append(f'Row {i+1}: Student not found (pk={student_pk}, id={student_id_number})')
                continue

            course_code = rec.get('course_code', '')
            semester_id = rec.get('semester_id', '')

            if not course_code:
                errors.append(f'Row {i+1}: Missing course_code')
                continue

            # HOD cross-department reject (fail-open when Course row is missing).
            if hod_dept:
                course_row = Course.objects.filter(code=course_code).first()
                if course_row is not None and (course_row.department or '').strip() != hod_dept:
                    errors.append(
                        f'Row {i+1}: {profile.student_id} / {course_code} is outside your '
                        f'department ({hod_dept}). HODs may only upload for their own dept.'
                    )
                    continue

            # Tutor ownership: verify caller teaches this course offering.
            if owned_courses is not None:
                if str(course_code) not in owned_courses:
                    errors.append(
                        f'Row {i+1}: {course_code} — you are not the assigned tutor '
                        f'for this course offering. Only the assigned tutor may upload results.'
                    )
                    continue

            # Build updateable fields from the record.
            # NOTE: `is_ca_published` is deliberately NOT in field_map — it is
            # a server-derived side-effect of the status transition (see below)
            # so a tutor cannot release CA without flipping status to SUBMITTED,
            # and DEPT_RETURNED cannot leave stale CA visibility on the row.
            update_fields = {}
            field_map = {
                'quiz_score': 'quiz_score', 'midsem_score': 'midsem_score',
                'exam_score': 'exam_score', 'score': 'score', 'grade': 'grade',
                'status': 'status', 'registration_type': 'registration_type',
                'quiz_max': 'quiz_max', 'midsem_max': 'midsem_max',
                'exam_max': 'exam_max',
                'mount_id': 'mount_id',
                'submitted_at': 'submitted_at', 'submitted_by': 'submitted_by',
            }
            for api_field, model_field in field_map.items():
                if api_field in rec:
                    update_fields[model_field] = rec[api_field]

            # Resolve course/mount context before validation.
            mount_id = update_fields.get('mount_id')
            offering = None
            if mount_id and str(mount_id).isascii() and str(mount_id).isdigit():
                try:
                    offering = CourseOffering.objects.filter(id=mount_id).select_related('course').first()
                except (ValueError, OverflowError):
                    offering = None
            if offering is None:
                offering = (
                    CourseOffering.objects
                    .filter(course__code=course_code)
                    .select_related('course')
                    .order_by('-year', '-id')
                    .first()
                )
            if offering is None:
                errors.append(
                    f'Row {i+1}: {profile.student_id} / {course_code} has no mounted course offering.'
                )
                continue
            if assigned_tutor_context:
                if offering.tutor_id != request.user.id:
                    errors.append(
                        f'Row {i+1}: {course_code} is not assigned to you for tutor-mode result entry.'
                    )
                    continue
                if not mount_id and rec.get('exam_score') not in (None, ''):
                    errors.append(
                        f'{_score_context(i+1, profile, course_code)}: end-of-semester exam scores are not accepted in Assigned Tutor Mode.'
                    )
                    continue

            registration = (
                CourseRegistration.objects
                .filter(student=profile, offering=offering)
                .select_related('offering__course')
                .first()
            )
            if registration is None:
                resit_registration = None
                if offering.semester_type == 'RESIT':
                    semester_ids = {
                        offering.standard_semester_id,
                        f'{offering.standard_semester_id}_RESIT',
                    }
                    if semester_id:
                        semester_ids.add(semester_id)
                    resit_registration = (
                        ResitRegistration.objects
                        .filter(
                            student=profile,
                            resit_mount__course_code=course_code,
                            resit_mount__semester_id__in=semester_ids,
                        )
                        .select_related('resit_mount', 'original_result')
                        .order_by('-registered_at', '-id')
                        .first()
                    )
                if resit_registration is None:
                    errors.append(
                        f'Row {i+1}: {profile.student_id} is not registered for offering {offering.id} ({course_code}).'
                    )
                    continue

            if offering.semester_type == 'REGULAR':
                from api.services import RegistrationCompletenessService
                completion = RegistrationCompletenessService().student_status(
                    profile,
                    f'{offering.year}/{offering.year + 1}',
                    offering.semester,
                )
                if not completion.get('complete'):
                    missing_codes = [
                        row.get('code')
                        for row in completion.get('missing_courses', []) + completion.get('setup_gaps', [])
                        if row.get('code')
                    ]
                    errors.append(
                        f'Row {i+1}: {profile.student_id} has incomplete required registration '
                        f'for this semester ({", ".join(missing_codes) or "missing required courses"}).'
                    )
                    continue

            registration_type = update_fields.get('registration_type')
            if offering is not None and offering.semester_type == 'RESIT':
                registration_type = 'RESIT'
                update_fields['registration_type'] = 'RESIT'
            is_single_score = _is_single_score_offering(offering, registration_type, course_code)
            if not mount_id and is_single_score and 'score' in rec and not can_enter_exam:
                raise PermissionDenied('Missing required permission: results.enter_exam')

            # Upsert on the same identity that the database now enforces.
            lookup = {
                'student': profile,
                'registration_type': registration_type or 'REGULAR',
            }
            if mount_id:
                lookup['mount_id'] = str(mount_id)
            else:
                lookup.update({'course_code': course_code, 'semester_id': semester_id, 'mount_id': ''})
            update_fields.setdefault('course_code', course_code)
            update_fields.setdefault('semester_id', semester_id)
            update_fields.setdefault('mount_id', str(mount_id or ''))
            update_fields.setdefault('registration_type', registration_type or 'REGULAR')
            existing = AcademicResult.objects.select_for_update().filter(**lookup).first()
            requested_exam, exam_changed = _requested_exam_state(rec, existing, is_single_score)
            if mount_id and exam_changed:
                if not can_enter_exam:
                    raise PermissionDenied('Missing required permission: results.enter_exam')
                if assigned_tutor_context:
                    errors.append(
                        f'{_score_context(i+1, profile, course_code)}: end-of-semester exam scores are not accepted in Assigned Tutor Mode.'
                    )
                    continue

            # Resolve max scores. Explicit incoming record wins only while CA
            # denominators are still editable; otherwise preserve existing
            # released maxes, then fall back to AssessmentComponent, then 100.
            explicit_max_fields = {f for f in ('quiz_max', 'midsem_max', 'exam_max') if f in update_fields}
            ac_quiz = ac_midsem = ac_exam = None
            if mount_id:
                comps = {
                    c.component_id: c
                    for c in AssessmentComponent.objects.filter(mount_id=mount_id)
                }
                ac_quiz = comps.get('quiz')
                ac_midsem = comps.get('midsem')
                ac_exam = comps.get('exam')
            if 'quiz_max' not in update_fields:
                update_fields['quiz_max'] = (
                    existing.quiz_max if existing and existing.quiz_max is not None
                    else ac_quiz.max_score if ac_quiz else 100.0
                )
            if 'midsem_max' not in update_fields:
                update_fields['midsem_max'] = (
                    existing.midsem_max if existing and existing.midsem_max is not None
                    else ac_midsem.max_score if ac_midsem else 100.0
                )
            update_fields['exam_max'] = 100.0

            if _ca_denominator_locked(existing):
                changed_locked_fields = [
                    field for field in ('quiz_max', 'midsem_max')
                    if field in explicit_max_fields and _changed_number(update_fields.get(field), getattr(existing, field))
                ]
                if changed_locked_fields:
                    errors.append(
                        f'{_score_context(i+1, profile, course_code)}: '
                        f'{", ".join(changed_locked_fields)} cannot be changed after CA release. '
                        'Correct Quiz/Mid-Semester scores without changing tutor-set max scores.'
                    )
                    continue

            # Status allow-list: bulk_upload must not bypass the approval workflow.
            # PUBLISHED / BOARD_APPROVED / ARCHIVED are reachable only via their
            # dedicated endpoints (publish, board approval) so GPA recompute and
            # student notifications fire reliably.
            if 'status' in update_fields:
                requested_status = update_fields['status']
                allowed_statuses: set = set()
                for role, role_set in BULK_UPLOAD_STATUS_ALLOWLIST.items():
                    if _in_group(request.user, role):
                        allowed_statuses |= role_set
                if requested_status not in allowed_statuses:
                    errors.append(
                        f'Row {i+1}: {profile.student_id} — status={requested_status!r} '
                        f'is not writable via bulk_upload for your role. '
                        f'Use the dedicated approval/publish endpoint.'
                    )
                    continue
                # Server-derived CA visibility. True from SUBMITTED onward;
                # cleared when returning to DRAFT or bouncing to DEPT_RETURNED.
                if requested_status in ('SUBMITTED', 'DEPT_APPROVED', 'PRINCIPAL_APPROVED', 'PUBLISHED'):
                    update_fields['is_ca_published'] = True
                elif requested_status in ('DRAFT', 'DEPT_RETURNED'):
                    update_fields['is_ca_published'] = False
                if requested_status == 'SUBMITTED' and existing and existing.status == 'DEPT_RETURNED':
                    update_fields['return_reason'] = ''
                    update_fields['returned_at'] = None
                    update_fields['returned_by'] = ''
                    update_fields['returned_by_tier'] = ''

            numeric_failed = False
            for field in ('quiz_score', 'midsem_score', 'exam_score', 'score', 'quiz_max', 'midsem_max', 'exam_max'):
                if field not in update_fields:
                    continue
                try:
                    update_fields[field] = _to_optional_float(update_fields[field])
                except (TypeError, ValueError):
                    errors.append(
                        f'{_score_context(i+1, profile, course_code)}: {field}={update_fields[field]!r} is not a valid number.'
                    )
                    numeric_failed = True
            if numeric_failed:
                continue

            for max_field in ('quiz_max', 'midsem_max', 'exam_max'):
                max_value = update_fields.get(max_field)
                if max_value is not None and (max_value <= 0 or max_value > 100):
                    errors.append(
                        f'{_score_context(i+1, profile, course_code)}: {max_field}={max_value:g} is invalid; allowed maximum range is 1 to 100.'
                    )
                    numeric_failed = True
            if numeric_failed:
                continue

            if is_single_score:
                if not _in_group(request.user, 'Admin', 'HOD', 'Registrar'):
                    errors.append(
                        f'{_score_context(i+1, profile, course_code)}: resit/practical results are HOD/Admin-only single-score entries.'
                    )
                    continue
                for field in ('quiz_score', 'midsem_score'):
                    value = update_fields.get(field)
                    if value not in (None, 0, 0.0):
                        errors.append(
                            f'{_score_context(i+1, profile, course_code)}: {field} is not accepted for resit/practical results; enter one Score / 100.'
                        )
                        numeric_failed = True
                raw_single_score = update_fields.get('exam_score')
                if raw_single_score is None:
                    raw_single_score = update_fields.get('score')
                if raw_single_score is not None and (raw_single_score < 0 or raw_single_score > 100):
                    errors.append(
                        f'{_score_context(i+1, profile, course_code)}: Score / 100={raw_single_score:g} exceeds allowed maximum 100.'
                    )
                    numeric_failed = True
                if numeric_failed:
                    continue
            else:
                for label, max_field in (
                    ('quiz_score', 'quiz_max'),
                    ('midsem_score', 'midsem_max'),
                    ('exam_score', 'exam_max'),
                ):
                    value = update_fields.get(label)
                    max_value = update_fields.get(max_field) or 100.0
                    if value is None:
                        continue
                    if value < 0 or value > max_value:
                        display = 'Exam Raw Score' if label == 'exam_score' else label
                        errors.append(
                            f'{_score_context(i+1, profile, course_code)}: {display}={value:g} exceeds allowed maximum {max_value:g}.'
                        )
                        numeric_failed = True
                if numeric_failed:
                    continue
                if not _in_group(request.user, 'Admin', 'HOD', 'Registrar') and exam_changed:
                    errors.append(
                        f'{_score_context(i+1, profile, course_code)}: tutors cannot upload end-of-semester exam scores.'
                    )
                    continue

            # Server-side score recalculation — only runs when all three component
            # scores are explicitly non-None.  A null exam_score means the exam
            # has not been entered yet; score and grade must not be written.
            if is_single_score:
                if not exam_changed and existing:
                    # Model.save() recalculates single-score fields. Exclude these
                    # from the UPDATE so an unchanged request preserves them exactly.
                    for field in ('exam_score', 'score', 'grade', 'grade_letter', 'grade_point', 'exam_entered'):
                        update_fields.pop(field, None)
                elif requested_exam is not _EXAM_UNCHANGED and requested_exam is not None:
                    raw_single_score = requested_exam
                    update_fields['quiz_score'] = None
                    update_fields['midsem_score'] = None
                    update_fields['quiz_max'] = 100.0
                    update_fields['midsem_max'] = 100.0
                    update_fields['exam_max'] = 100.0
                    update_fields['exam_score'] = raw_single_score
                    update_fields['score'] = (
                        _calc_resit_score(raw_single_score)
                        if _is_resit_attempt(update_fields.get('registration_type'))
                        else min(raw_single_score, 100.0)
                    )
                    update_fields['grade'] = _calc_grade(update_fields['score'])
                    update_fields['exam_entered'] = True
                else:
                    update_fields['exam_score'] = None
                    update_fields['score'] = None
                    update_fields['grade'] = ''
                    update_fields['grade_letter'] = ''
                    update_fields['grade_point'] = 0
                    update_fields['exam_entered'] = False
            else:
                exam_for_calc = update_fields.get('exam_score')
                if (
                    'exam_score' not in update_fields
                    and exam_for_calc is None
                    and existing is not None
                    and existing.exam_score is not None
                ):
                    exam_for_calc = float(existing.exam_score)
                if exam_for_calc is not None:
                    q = float(update_fields.get('quiz_score') if update_fields.get('quiz_score') is not None else (existing.quiz_score if existing else 0.0) or 0.0)
                    m = float(update_fields.get('midsem_score') if update_fields.get('midsem_score') is not None else (existing.midsem_score if existing else 0.0) or 0.0)
                    e = float(exam_for_calc)
                    qmax = float(update_fields.get('quiz_max') or (existing.quiz_max if existing else None) or 100.0)
                    mmax = float(update_fields.get('midsem_max') or (existing.midsem_max if existing else None) or 100.0)
                    emax = float(update_fields.get('exam_max') or (existing.exam_max if existing else None) or 100.0)
                    update_fields['score'] = min(_calc_weighted_score(q, m, e, qmax, mmax, emax), 100.0)
                    update_fields['grade'] = _calc_grade(update_fields['score'])
                    update_fields['exam_entered'] = True
                else:
                    update_fields['score'] = None
                    update_fields['grade'] = ''
                    update_fields['grade_letter'] = ''
                    update_fields['grade_point'] = 0
                    update_fields['exam_entered'] = False
                if not exam_changed and existing:
                    update_fields['exam_score'] = existing.exam_score
                    update_fields['exam_entered'] = existing.exam_entered

            # Status guard: tutors cannot overwrite results that are past DRAFT/DEPT_RETURNED.
            # HOD, Admin, and Registrar may edit at any stage.
            if not _in_group(request.user, 'Admin', 'HOD', 'Registrar'):
                if existing and existing.status not in ('DRAFT', 'DEPT_RETURNED'):
                    errors.append(
                        f'Row {i+1}: {profile.student_id} / {course_code} is locked '
                        f'(status={existing.status}). Only HOD/Admin can modify.'
                    )
                    continue

            length_errors = []
            for field_name, value in {**lookup, **update_fields}.items():
                field = AcademicResult._meta.get_field(field_name)
                if field.get_internal_type() == 'CharField' and value is not None and len(str(value)) > field.max_length:
                    length_errors.append(f'Row {i+1}: {field_name} is longer than {field.max_length} characters.')
            if length_errors:
                errors.extend(length_errors)
                continue

            if existing:
                for field, value in update_fields.items():
                    setattr(existing, field, value)
                existing.save(update_fields=set(update_fields) | {'updated_at'})
                updated += 1
            else:
                try:
                    with transaction.atomic():
                        AcademicResult.objects.create(**{**lookup, **update_fields})
                except IntegrityError as exc:
                    # PostgreSQL reports constraint names; SQLite reports columns.
                    constraint = getattr(getattr(exc.__cause__, 'diag', None), 'constraint_name', None)
                    identity_columns = (
                        'api_academicresult.student_id, api_academicresult.mount_id, '
                        'api_academicresult.registration_type, api_academicresult.attempt_number',
                        'api_academicresult.student_id, api_academicresult.course_code, '
                        'api_academicresult.semester_id, api_academicresult.registration_type, '
                        'api_academicresult.attempt_number',
                    )
                    if constraint in {'uniq_result_student_mount_attempt', 'uniq_result_student_course_sem_attempt'} or any(
                        str(exc) == f'UNIQUE constraint failed: {columns}' for columns in identity_columns
                    ):
                        raise _ResultCreateConflict() from exc
                    raise
                created += 1

        return Response({
            'created': created,
            'updated': updated,
            'errors': errors,
        })


    def _historical_file_and_mode(self, request):
        mode = str(request.POST.get('mode') or '').strip().upper()
        if mode not in HISTORICAL_IMPORT_MODES:
            return None, None, Response(
                {'detail': f'Invalid mode. Expected one of: {", ".join(sorted(HISTORICAL_IMPORT_MODES))}.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        file_obj = request.FILES.get('file')
        if not file_obj:
            return None, None, Response({'detail': 'No CSV file provided.'}, status=status.HTTP_400_BAD_REQUEST)
        if file_obj.size > MAX_HISTORICAL_CSV_SIZE_BYTES:
            size_mb = file_obj.size / (1024 * 1024)
            return None, None, Response(
                {'detail': f'File too large ({size_mb:.1f}MB). Maximum is 10MB.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return file_obj, mode, None

    @staticmethod
    def _historical_programme_aliases(programme):
        return (
            str(programme.pk), programme.name, programme.legacy_firestore_id,
            getattr(programme.department, 'code', ''),
        )

    def _historical_programme_cache(self, programmes):
        cache = {}
        for programme in programmes.values():
            for alias in self._historical_programme_aliases(programme):
                key = (alias or '').strip().casefold()
                if key:
                    cache.setdefault(key, set()).add(programme.pk)
        return cache

    def _historical_ambiguous_programme_message(self, raw, matches, programmes, aliases):
        labels = []
        for programme in sorted((programmes[pk] for pk in matches), key=lambda p: (p.name, p.pk)):
            label = f'{programme.name} (id {programme.pk})'
            for alias in self._historical_programme_aliases(programme):
                if alias and aliases.get(alias.strip().casefold()) == {programme.pk}:
                    label += f' — use "{alias.strip()}"'
                    break
            labels.append(label)
        return f'programme_code "{raw}" matches several programmes: {", ".join(labels)}'

    @staticmethod
    def _historical_programme_storage(programme, promotion, duration_cache):
        max_length = StudentProfile._meta.get_field('program').max_length
        for value in (programme.name, str(programme.pk)):
            if len(value) > max_length:
                continue
            candidate = StudentProfile(program=value)
            try:
                resolved = resolve_programme_for_student(candidate)
            except ValueError:
                # isdigit() also accepts characters that int() cannot parse.
                continue
            if (
                resolved is not None and resolved.pk == programme.pk
                and promotion._duration_for(candidate, duration_cache) == programme.duration_years
            ):
                return value
        return None

    def _historical_programme_course(self, programme, course_code, semester, course_level=''):
        mappings = list(
            ProgrammeCourse.objects
            .filter(programme=programme, course__code=course_code, semester_number=int(semester))
            .select_related('course')
            .order_by('-level_id')
        )
        if len(mappings) <= 1:
            return mappings[0] if mappings else None
        selected = str(course_level or '').strip()
        if not selected:
            raise ValueError(f'Course {course_code} is mapped at more than one level; add a course_level column.')
        for mapping in mappings:
            if selected.isascii() and selected.isdigit() and int(selected) == mapping.level_id:
                return mapping
        levels = ', '.join(str(value) for value in sorted({mapping.level_id for mapping in mappings}))
        raise ValueError(f'Course {course_code} has no level {selected} mapping; available: {levels}')

    @staticmethod
    def _resolve_historical_profile(student_id, cache=None):
        if cache is None:
            cache = {}
        if student_id not in cache:
            cache[student_id] = list(StudentProfile.objects.filter(student_id__iexact=student_id).order_by('pk')[:2])
        matches = cache[student_id]
        if len(matches) > 1:
            raise ValueError('Student ID matches more than one student; fix the records first.')
        return matches[0] if matches else None

    def _validate_historical_import_rows(self, rows, mode):
        errors = []
        valid_rows = []
        seen_keys = set()
        duplicate_count = 0
        affected_students = set()
        affected_years = set()
        programmes = {}
        programme_aliases = {}
        accepted_programmes = {}
        programme_storage = {}
        profile_cache = {}
        accepted_named_students = set()
        if mode == 'CURRENT_STUDENT':
            programmes = {p.pk: p for p in Programme.objects.select_related('department')}
            programme_aliases = self._historical_programme_cache(programmes)
            promotion = PromotionService()
            duration_cache = promotion._programme_duration_cache()

        for row in rows:
            row_number = row.get('_row_number')
            row_errors = [{'row': row_number, 'message': message} for message in row.get('_row_errors', [])]
            student_id = str(row.get('student_id', '')).strip().upper()
            student_name = str(row.get('student_name', '')).strip()
            programme_code = str(row.get('programme_code', '')).strip()

            if not student_id:
                row_errors.append({'row': row_number, 'message': 'student_id is empty'})
            if not programme_code:
                row_errors.append({'row': row_number, 'message': 'programme_code is empty'})

            existing_profile = None
            if student_id:
                try:
                    existing_profile = self._resolve_historical_profile(student_id, profile_cache)
                except ValueError as exc:
                    row_errors.append({'row': row_number, 'message': str(exc)})

            if not student_name and existing_profile is None and student_id not in accepted_named_students:
                row_errors.append({'row': row_number, 'message': 'student_name is empty'})

            if mode == 'ALUMNI_SERVICE_ONLY':
                if row_errors:
                    errors.extend(row_errors)
                    continue
                valid_rows.append({
                    'row_number': row_number,
                    'student_id': student_id,
                    'student_name': student_name,
                    'programme_code': programme_code,
                    'email': str(row.get('email', '')).strip(),
                    'resolved_profile': existing_profile,
                })
                affected_students.add(student_id)
                if student_name:
                    accepted_named_students.add(student_id)
                continue

            course_code = str(row.get('course_code', '')).strip().upper().replace('  ', ' ')
            academic_year = _historical_academic_year(row.get('academic_year'), row_number, row_errors)
            semester = _historical_semester(row.get('semester'), row_number, row_errors)
            registration_type = _historical_registration_type(row.get('registration_type'))
            if not registration_type:
                row_errors.append({'row': row_number, 'message': f'registration_type value "{row.get("registration_type")}" is invalid'})
            attempt_number = _historical_int(row, 'attempt_number', row_errors, default=1)
            default_level = 400 if mode == 'ALUMNI_WITH_SCORES' else 100
            level = _historical_int(row, 'level', row_errors, default=default_level)
            if level is not None and level not in (100, 200, 300, 400):
                row_errors.append({'row': row_number, 'message': 'level must be one of 100, 200, 300, 400'})
            programme_year = _historical_int(row, 'current_programme_year', row_errors, max_val=4)
            max_credit_hours = 60 if mode == 'ALUMNI_WITH_SCORES' else 30
            credit_hours = _historical_float(row, 'credit_hours', row_errors, min_val=0, max_val=max_credit_hours)
            total_score = _historical_float(row, 'total_score', row_errors)
            course_title = str(row.get('course_title', '')).strip()

            if not course_code:
                row_errors.append({'row': row_number, 'message': 'course_code is empty'})
            if not course_title:
                row_errors.append({'row': row_number, 'message': 'course_title is empty'})
            programme = None
            programme_course = None
            stored_programme = programme_code
            if mode == 'CURRENT_STUDENT' and not row_errors:
                matches = programme_aliases.get(programme_code.casefold(), set())
                if not matches:
                    row_errors.append({
                        'row': row_number,
                        'message': f'Could not resolve programme "{programme_code}" for {student_id}',
                    })
                elif len(matches) > 1:
                    row_errors.append({
                        'row': row_number,
                        'message': self._historical_ambiguous_programme_message(
                            programme_code, matches, programmes, programme_aliases,
                        ),
                    })
                else:
                    programme = programmes[next(iter(matches))]
                    if existing_profile is not None:
                        stored_alias = (existing_profile.program or '').strip().casefold()
                        stored_matches = programme_aliases.get(stored_alias, set())
                        if len(stored_matches) == 1 and programme.pk not in stored_matches:
                            stored = programmes[next(iter(stored_matches))]
                            row_errors.append({
                                'row': row_number,
                                'message': f"programme {programme.name} does not match the student's programme {stored.name}",
                            })
                    accepted_pk = accepted_programmes.get(student_id)
                    if accepted_pk is not None and accepted_pk != programme.pk:
                        row_errors.append({
                            'row': row_number,
                            'message': (
                                f'programme {programme.name} conflicts with programme '
                                f'{programmes[accepted_pk].name} in an earlier row for {student_id}'
                            ),
                        })
                    if existing_profile is None and not row_errors:
                        if programme.pk not in programme_storage:
                            programme_storage[programme.pk] = self._historical_programme_storage(
                                programme, promotion, duration_cache,
                            )
                        stored_programme = programme_storage[programme.pk]
                        if stored_programme is None:
                            row_errors.append({
                                'row': row_number,
                                'message': (
                                    f'programme {programme.name} (id {programme.pk}) cannot be stored '
                                    'unambiguously for promotion; fix the programme catalogue'
                                ),
                            })

                if programme is not None and not row_errors:
                    try:
                        programme_course = self._historical_programme_course(programme, course_code, semester, row.get('course_level', ''))
                    except ValueError as exc:
                        row_errors.append({'row': row_number, 'message': str(exc)})
                    if programme_course is None and not row_errors:
                        row_errors.append({
                            'row': row_number,
                            'message': f'Course {course_code} is not mapped to programme {programme.name} for Semester {semester}',
                        })
                    elif programme_course is not None and abs(float(credit_hours) - float(programme_course.course.credits)) > 0.01:
                        row_errors.append({
                            'row': row_number,
                            'message': (
                                f'Credit hours for {course_code} must match catalog value '
                                f'{programme_course.course.credits}'
                            ),
                        })

            sem_id = academic_year.replace('/', '_') + '_' + semester if academic_year and semester else ''
            identity_key = (student_id, course_code, sem_id, registration_type, attempt_number)
            if identity_key in seen_keys:
                duplicate_count += 1
                row_errors.append({'row': row_number, 'message': 'Duplicate row in uploaded CSV'})

            if existing_profile and sem_id and AcademicResult.objects.filter(
                student=existing_profile,
                course_code=course_code,
                semester_id=sem_id,
                registration_type=registration_type,
                attempt_number=attempt_number,
            ).exists():
                duplicate_count += 1

            if row_errors:
                errors.extend(row_errors)
                continue

            seen_keys.add(identity_key)
            if student_name:
                accepted_named_students.add(student_id)
            if programme is not None:
                accepted_programmes[student_id] = programme.pk
            affected_students.add(student_id)
            affected_years.add(academic_year)
            valid_rows.append({
                'row_number': row_number,
                'student_id': student_id,
                'student_name': student_name,
                'programme_code': programme_code,
                'email': str(row.get('email', '')).strip(),
                'level': level,
                'current_programme_year': programme_year,
                'course_code': course_code,
                'course_title': programme_course.course.title if programme_course else course_title,
                'credit_hours': programme_course.course.credits if programme_course else credit_hours,
                'total_score': total_score,
                'academic_year': academic_year,
                'semester': semester,
                'semester_id': sem_id,
                'registration_type': registration_type,
                'attempt_number': attempt_number,
                'programme_course': programme_course,
                'stored_programme': stored_programme,
                'resolved_profile': existing_profile,
            })

        return {
            'total_rows': len(rows),
            'valid_rows': len(valid_rows),
            'rejected_rows': len(rows) - len(valid_rows),
            'affected_students': len(affected_students),
            'affected_academic_years': sorted(affected_years),
            'duplicates_found': duplicate_count,
            'errors': errors,
        }, valid_rows

    def _profile_defaults_for_historical_row(self, row, mode):
        parts = row['student_name'].split(' ', 1)
        status_value = 'Alumni' if mode in {'ALUMNI_WITH_SCORES', 'ALUMNI_SERVICE_ONLY'} else 'Active'
        level = int(row.get('level') or (400 if status_value == 'Alumni' else 100))
        programme_year = int(row.get('current_programme_year') or max(1, min(4, level // 100 if level >= 100 else 1)))
        return {
            'email': (row.get('email') or f"{row['student_id'].lower()}@{settings.SCHOOL['ACCOUNT_EMAIL_DOMAIN']}").lower(),
            'first_name': parts[0],
            'last_name': parts[1] if len(parts) > 1 else '',
            'status': status_value,
            'level': level,
            'current_programme_year': programme_year,
            'program': row.get('stored_programme', row.get('programme_code', '')),
        }

    def _get_or_create_historical_profile(self, row, mode, student_cache):
        from django.contrib.auth.models import User as DjangoUser

        student_id = row['student_id']
        profile = student_cache.get(student_id) or row.get('resolved_profile')
        if profile is None:
            try:
                profile = self._resolve_historical_profile(student_id)
            except ValueError as exc:
                raise ValidationError(str(exc))
        if profile:
            student_cache[student_id] = profile
            return profile, False

        defaults = self._profile_defaults_for_historical_row(row, mode)
        dj_user, _ = DjangoUser.objects.get_or_create(
            username=student_id,
            defaults={'email': defaults['email'], 'first_name': defaults['first_name'], 'last_name': defaults['last_name']},
        )
        if not dj_user.has_usable_password():
            dj_user.set_unusable_password()
            dj_user.save()

        profile = StudentProfile.objects.create(
            user=dj_user,
            firebase_uid=student_id,
            student_id=student_id,
            level=defaults['level'],
            current_programme_year=defaults['current_programme_year'],
            status=defaults['status'],
            program=defaults['program'],
        )
        student_cache[student_id] = profile
        return profile, True

    def _offering_for_historical_row(self, row):
        programme_course = row['programme_course']
        start_year = int(row['academic_year'].split('/')[0])
        return CourseOffering.objects.get_or_create(
            course=programme_course.course,
            semester=str(programme_course.semester_number),
            year=start_year,
            level=programme_course.level_id,
            semester_type='REGULAR',
            programme_id=str(programme_course.programme_id),
            defaults={'capacity': 0, 'enrolled': 0, 'type': 'CORE', 'is_registration_open': False},
        )

    def _stamp_historical_result(self, result):
        co = None
        if result.mount_id:
            if str(result.mount_id).isascii() and str(result.mount_id).isdigit():
                co = CourseOffering.objects.filter(id=result.mount_id).first()
            if not co:
                co = CourseOffering.objects.filter(legacy_firestore_id=result.mount_id).first()
        if not co:
            co = CourseOffering.objects.filter(course__code=result.course_code).last()
        grading_type = co.grading_type if co else 'STANDARD'

        try:
            grade_letter, grade_point = compute_grade(Decimal(str(result.score)), grading_type)
        except Exception:
            grade_letter, grade_point = '', Decimal('0.0')

        AcademicResult.objects.filter(pk=result.pk).update(
            grade=grade_letter,
            grade_letter=grade_letter,
            grade_point=grade_point,
        )
        if result.score is not None and float(result.score) >= 50 and grade_letter not in ('E', 'F'):
            AcademicResult.objects.filter(
                student=result.student,
                course_code=result.course_code,
                is_carried_forward=True,
            ).exclude(pk=result.pk).update(is_carried_forward=False)

    def _reconcile_historical_attempts(self, student, course_codes, period_sort_key):
        attempts_by_course = defaultdict(list)
        attempts = AcademicResult.objects.filter(
            student=student, course_code__in=course_codes, status='PUBLISHED',
        ).values(
            'pk', 'course_code', 'semester_id', 'registration_type', 'attempt_number',
            'is_active_for_gpa', 'historical_total_score_only',
        )
        for attempt in attempts:
            attempts_by_course[attempt['course_code']].append(attempt)

        changed_periods = set()
        cross_period_courses = set()
        deactivate = []
        activate = []
        cross_period_types = {'TRAIL', 'RESIT'}
        for course_code, course_attempts in attempts_by_course.items():
            # Live publication owns the active flags once a course has an app-origin attempt.
            if any(not row['historical_total_score_only'] for row in course_attempts):
                continue
            # PK is the stable fallback for persisted attempts with identical chronology.
            winner = max(course_attempts, key=lambda row: (
                period_sort_key(row['semester_id']),
                HISTORICAL_ATTEMPT_TYPE_ORDER.get(row['registration_type'], 0),
                row['attempt_number'],
                row['pk'],
            ))
            had_cross_period_result = any(
                row['is_active_for_gpa'] and row['registration_type'] in cross_period_types
                for row in course_attempts
            )
            if had_cross_period_result != (winner['registration_type'] in cross_period_types):
                cross_period_courses.add(course_code)
            for row in course_attempts:
                should_be_active = row is winner
                if row['is_active_for_gpa'] != should_be_active:
                    changed_periods.add(row['semester_id'])
                    (activate if should_be_active else deactivate).append(row['pk'])
        AcademicResult.objects.filter(pk__in=deactivate).update(is_active_for_gpa=False)
        AcademicResult.objects.filter(pk__in=activate).update(is_active_for_gpa=True)
        return changed_periods, cross_period_courses

    def _historical_import_payload(self, request):
        file_obj, mode, error_response = self._historical_file_and_mode(request)
        if error_response:
            return None, None, None, error_response
        rows, parse_errors = _parse_historical_csv_upload(file_obj, mode)
        if parse_errors:
            return None, None, None, Response(
                {'detail': _historical_parse_detail(parse_errors), 'errors': parse_errors},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(rows) > 500:
            return None, None, None, Response(
                {'detail': 'Maximum 500 records allowed per import batch to prevent resource exhaustion.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        summary, valid_rows = self._validate_historical_import_rows(rows, mode)
        return mode, summary, valid_rows, None

    @action(
        detail=False,
        methods=['post'],
        url_path='historical-import-validate',
        permission_classes=[require_uniflow_permission('results.historical_import'), IsAdminGroup],
        parser_classes=[MultiPartParser, FormParser],
    )
    def historical_import_validate(self, request):
        mode, summary, _valid_rows, error_response = self._historical_import_payload(request)
        if error_response:
            return error_response
        return Response({'mode': mode, **summary})

    @extend_schema(request=HistoricalImportRequestSerializer, responses={200: HistoricalImportResponseSerializer})
    @action(
        detail=False,
        methods=['post'],
        url_path='historical-import',
        permission_classes=[require_uniflow_permission('results.historical_import'), IsAdminGroup],
        parser_classes=[MultiPartParser, FormParser],
    )
    @transaction.atomic
    def historical_import(self, request):
        mode, summary, valid_rows, error_response = self._historical_import_payload(request)
        if error_response:
            return error_response

        results_created = 0
        created_result_ids = []
        results_skipped = 0
        profiles_created = 0
        offerings_created = 0
        registrations_created = 0
        registrations_skipped = 0
        student_cache = {}
        imported_periods = defaultdict(set)
        affected_courses = defaultdict(set)

        for row in valid_rows:
            profile, was_profile_created = self._get_or_create_historical_profile(row, mode, student_cache)
            if was_profile_created:
                profiles_created += 1

        if mode != 'ALUMNI_SERVICE_ONLY':
            # Hold all student locks before this batch writes any results.
            list(StudentProfile.objects.select_for_update().filter(
                pk__in={profile.pk for profile in student_cache.values()}
            ).order_by('pk').values_list('pk', flat=True))

        scored_rows = valid_rows if mode != 'ALUMNI_SERVICE_ONLY' else ()
        for row in scored_rows:
            profile = student_cache[row['student_id']]
            if AcademicResult.objects.filter(
                student=profile,
                course_code=row['course_code'],
                semester_id=row['semester_id'],
                registration_type=row['registration_type'],
                attempt_number=row['attempt_number'],
            ).exists():
                results_skipped += 1
                continue

            offering = None
            if mode == 'CURRENT_STUDENT':
                offering, was_offering_created = self._offering_for_historical_row(row)
                if was_offering_created:
                    offerings_created += 1
                _registration, was_registered = CourseRegistration.objects.get_or_create(
                    student=profile,
                    offering=offering,
                    defaults={'registration_type': 'REGULAR'},
                )
                if was_registered:
                    registrations_created += 1
                else:
                    registrations_skipped += 1

            result = AcademicResult.objects.create(
                student=profile,
                course_code=row['course_code'],
                exam_score=None,
                score=row['total_score'],
                grade='',
                historical_course_title='' if mode == 'CURRENT_STUDENT' else row['course_title'],
                historical_credit_hours=None if mode == 'CURRENT_STUDENT' else row['credit_hours'],
                historical_total_score_only=True,
                status='DRAFT',
                semester_id=row['semester_id'],
                mount_id=str(offering.id) if offering else '',
                registration_type=row['registration_type'],
                attempt_number=row['attempt_number'],
                is_active_for_gpa=False,
                is_viewed=False,
            )
            AcademicResult.objects.filter(pk=result.pk).update(status='PUBLISHED')
            self._stamp_historical_result(result)
            imported_periods[profile].add(row['semester_id'])
            affected_courses[profile].add(row['course_code'])
            results_created += 1
            created_result_ids.append(result.pk)

        from api.services.gpa_service import GPAService
        gpa_service = GPAService()
        completion = gpa_service.completion_service
        for profile in sorted(imported_periods, key=lambda student: student.pk):
            changed_periods, cross_period_courses = self._reconcile_historical_attempts(
                profile, affected_courses[profile], completion.semester_sort_key,
            )
            touched_periods = imported_periods[profile] | changed_periods
            if cross_period_courses:
                touched_periods.update(completion.registered_semester_ids(
                    profile, course_codes=cross_period_courses,
                ))
            gpa_service.update_historical_gpas(profile, touched_periods)

        inactive_attempts = AcademicResult.objects.filter(
            pk__in=created_result_ids, is_active_for_gpa=False,
        ).count()

        AuditLog.objects.create(
            user_id=request.user.username,
            action='HISTORICAL_IMPORT',
            entity_name='academic_results',
            entity_id='batch',
            details=(
                f'Historical import ({mode}): {results_created} results created, '
                f'{results_skipped} results skipped, '
                f'{registrations_created} registrations created, '
                f'{registrations_skipped} registrations skipped, '
                f'{offerings_created} offerings created, '
                f'{profiles_created} profiles auto-created, '
                f'{len(summary["errors"])} validation errors'
            ),
        )

        return Response({
            'mode': mode,
            'created': results_created,
            'inactive_attempts': inactive_attempts,
            'skipped': results_skipped,
            'offerings_created': offerings_created,
            'registrations_created': registrations_created,
            'registrations_skipped': registrations_skipped,
            'profiles_created': profiles_created,
            'students_created': profiles_created,
            'errors': summary['errors'],
            'validation_summary': summary,
        })

    @action(detail=False, methods=['post'], url_path='mark-viewed')
    @transaction.atomic
    def mark_viewed(self, request):
        """Mark all results as viewed for a student."""
        student_id = request.data.get('student_id')
        if not student_id:
            return Response({'detail': 'student_id required.'}, status=status.HTTP_400_BAD_REQUEST)
        # Non-staff users may only mark their own results as viewed
        if not _in_group(request.user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            profile = _student_profile_for_user(request.user)
            if not profile or profile.student_id != student_id:
                return Response({'detail': 'You may only mark your own results as viewed.'}, status=status.HTTP_403_FORBIDDEN)
        from api.services.result_service import ResultService
        ResultService.lock_students(student_ids=[student_id])
        count = AcademicResult.objects.filter(
            student__student_id=student_id, is_viewed=False, status='PUBLISHED'
        ).update(is_viewed=True)
        return Response({'marked': count})

    @action(detail=False, methods=['get'], url_path='board-report', permission_classes=[require_uniflow_permission('reports.view_analytics'), IsStaffRole])
    def board_report(self, request):
        """Academic board report — summary by course and semester."""
        semester_id = request.query_params.get('semester_id', '')
        qs = AcademicResult.objects.filter(status='PUBLISHED')
        if semester_id:
            qs = qs.filter(semester_id=semester_id)
        if _in_group(request.user, 'HOD') and not _in_group(request.user, 'Admin', 'Principal'):
            staff = StaffProfile.objects.filter(user=request.user).first()
            hod_dept = (staff.department if staff else '').strip()
            if not hod_dept:
                return Response([])
            dept_codes = set(Course.objects.filter(department=hod_dept).values_list('code', flat=True))
            qs = qs.filter(course_code__in=dept_codes)
        from django.db.models import Avg, Count, Q
        summary = qs.values('course_code').annotate(
            total=Count('id'),
            avg_score=Avg('score'),
            pass_count=Count('id', filter=Q(score__gte=50)),
            fail_count=Count('id', filter=Q(score__lt=50)),
        ).order_by('course_code')
        return Response(list(summary))


    @action(detail=False, methods=['get'], url_path='published-summary', permission_classes=[IsStaffRole])
    def published_summary(self, request):
        """Course-level published-result register summary for a semester."""
        from django.db.models import Avg, Count, Max

        semester_id = request.query_params.get('semester_id', '')
        result_qs = AcademicResult.objects.filter(status='PUBLISHED')
        if semester_id:
            result_qs = result_qs.filter(semester_id=semester_id)

        offering_qs = CourseOffering.objects.select_related('course').all()
        if semester_id:
            is_resit = semester_id.endswith('_RESIT')
            base_id = semester_id[:-6] if is_resit else semester_id
            parts = base_id.split('_')
            if len(parts) >= 3 and parts[0].isdigit():
                offering_qs = offering_qs.filter(
                    year=int(parts[0]),
                    semester=parts[2],
                    semester_type='RESIT' if is_resit else 'REGULAR',
                )

        department_filter = request.query_params.get('department')
        if department_filter:
            result_qs = result_qs.filter(_department_result_filter(department_filter))
            offering_qs = offering_qs.filter(course__department=department_filter)

        programme_id = request.query_params.get('programme_id')
        programme_name = request.query_params.get('programme') or request.query_params.get('program')
        programme_filter = _programme_result_filter(programme_id, programme_name)
        if programme_filter:
            result_qs = result_qs.filter(programme_filter)
        if programme_id:
            offering_qs = offering_qs.filter(programme_id=str(programme_id))

        if _in_group(request.user, 'HOD') and not _in_group(request.user, 'Admin', 'Principal', 'Registrar'):
            staff = StaffProfile.objects.filter(user=request.user).first()
            hod_dept = (staff.department if staff else '').strip()
            if not hod_dept:
                return Response([])
            dept_codes = set(Course.objects.filter(department=hod_dept).values_list('code', flat=True))
            result_qs = result_qs.filter(course_code__in=dept_codes)
            offering_qs = offering_qs.filter(course__department=hod_dept)

        registered_by_course = {
            row['course__code']: {
                'course_code': row['course__code'],
                'course_title': row['course__title'] or '',
                'department': row['course__department'] or '',
                'total_students': row['total_students'] or 0,
            }
            for row in offering_qs.values('course__code', 'course__title', 'course__department')
            .annotate(total_students=Count('registrations', distinct=True))
        }

        published_rows = {
            row['course_code']: row
            for row in result_qs.values('course_code').annotate(
                published=Count('id'),
                average_score=Avg('score'),
                published_at=Max('published_at'),
            )
        }

        course_codes = sorted(set(registered_by_course) | set(published_rows))
        missing_courses = {
            course.code: course
            for course in Course.objects.filter(code__in=(set(course_codes) - set(registered_by_course)))
        }
        response = []
        for code in course_codes:
            course = registered_by_course.get(code)
            if course is None:
                catalog = missing_courses.get(code)
                course = {
                    'course_code': code,
                    'course_title': catalog.title if catalog else '',
                    'department': catalog.department if catalog else '',
                    'total_students': 0,
                }
            published = published_rows.get(code, {})
            published_count = published.get('published') or 0
            total_students = course['total_students'] or published_count
            response.append({
                'course_code': code,
                'course_title': course['course_title'],
                'department': course['department'],
                'total_students': total_students,
                'published': published_count,
                'pending': max(total_students - published_count, 0),
                'average_score': round(float(published.get('average_score') or 0), 1),
                'published_at': published.get('published_at'),
            })
        return Response(response)



class ResitMountViewSet(viewsets.ModelViewSet):
    """
    /api/resits/
    Resit session management.
    - Admin/HOD: mount (create) resit sessions, list/retrieve all.
    - Any authenticated user: list/retrieve active resit sessions.
    - Student: POST /api/resits/{id}/register/ to register (validated).
    """

    serializer_class = ResitMountSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['course_code', 'course_title']
    ordering_fields = ['date', 'created_at']

    def get_queryset(self):
        qs = ResitMount.objects.select_related('mounted_by').all()
        semester_id = self.request.query_params.get('semester_id')
        if semester_id:
            qs = qs.filter(semester_id=semester_id)
        is_active = self.request.query_params.get('is_active')
        if is_active is not None:
            qs = qs.filter(is_active=is_active.lower() == 'true')
        return qs

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'register_student'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]

    def perform_create(self, serializer):
        serializer.save(mounted_by=self.request.user)

    @action(detail=True, methods=['post'], url_path='register')
    @transaction.atomic
    def register_student(self, request, pk=None):
        """
        POST /api/resits/{id}/register/

        Register the authenticated student for this resit session.

        Validation rules:
          1. The resit session must be active (is_active=True).
          2. The student must have a published (PUBLISHED or BOARD_APPROVED)
             AcademicResult for the same course_code.
          3. That result must be failing (score < 50 or legacy failing grade).
          4. The student must not already be registered for this resit.
        """
        resit_mount: ResitMount = self.get_object()

        if not resit_mount.is_active:
            return Response(
                {'detail': 'This resit session is no longer active.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        profile = _student_profile_for_user(request.user)
        if not profile:
            return Response(
                {'detail': 'No student profile found for your account.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        from api.services import RegistrationService
        registration_service = RegistrationService()
        registration_service.validate_registration_eligibility(
            profile,
            resit_mount.semester_id,
        )
        registration_service.validate_registration_clearance(
            profile,
            resit_mount.semester_id,
            'TRAIL',
        )

        def is_failing_result(result: AcademicResult) -> bool:
            if result.score is not None:
                return result.score < 50
            grade = (result.grade_letter or result.grade or '').upper()
            return grade in {'E', 'F'}

        # Must have a published failing result for this course. When the resit
        # mount points at an original offering, bind the registration to that
        # exact failed attempt instead of whichever same-code result is newest.
        published_results = AcademicResult.objects.filter(
            student=profile,
            course_code=resit_mount.course_code,
            status__in=['PUBLISHED', 'BOARD_APPROVED'],
        )
        if resit_mount.original_mount_id:
            published_results = published_results.filter(
                mount_id=resit_mount.original_mount_id
            )
            published_result = next(
                (
                    result
                    for result in published_results.order_by('-created_at', '-id')
                    if is_failing_result(result)
                ),
                None,
            )
        else:
            latest_result = published_results.order_by('-created_at', '-id').first()
            published_result = (
                latest_result
                if latest_result and is_failing_result(latest_result)
                else None
            )

        if not published_result:
            return Response(
                {
                    'detail': (
                        f'Student has no failing grade for {resit_mount.course_code}. '
                        'Only a published failed attempt can be registered for a resit.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Prevent duplicate registration
        if ResitRegistration.objects.filter(
            student=profile, resit_mount=resit_mount
        ).exists():
            return Response(
                {'detail': 'You are already registered for this resit session.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        reg = ResitRegistration.objects.create(
            student=profile,
            resit_mount=resit_mount,
            original_result=published_result,
        )
        return Response(
            ResitRegistrationSerializer(reg).data,
            status=status.HTTP_201_CREATED,
        )



class ResitRegistrationViewSet(viewsets.ReadOnlyModelViewSet):
    """
    /api/resit-registrations/
    Read-only list/retrieve.  Creation is via POST /api/resits/{id}/register/.
    """

    serializer_class = ResitRegistrationSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            return ResitRegistration.objects.select_related(
                'student', 'resit_mount', 'original_result'
            ).all()
        profile = _student_profile_for_user(user)
        if not profile:
            return ResitRegistration.objects.none()
        return ResitRegistration.objects.filter(student=profile).select_related(
            'resit_mount', 'original_result'
        )



class GpaSnapshotViewSet(viewsets.ModelViewSet):
    serializer_class = GpaSnapshotSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            return GpaSnapshot.objects.select_related('student').all()
        profile = _student_profile_for_user(user)
        if not profile:
            return GpaSnapshot.objects.none()
        return GpaSnapshot.objects.filter(student=profile).select_related('student')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('results.manage_gpa_snapshots'), IsAdminOrHOD()]

    @action(detail=False, methods=['post'], url_path='save-snapshot', permission_classes=[require_uniflow_permission('results.manage_gpa_snapshots'), IsAdminOrHOD])
    @transaction.atomic
    def save_snapshot(self, request):
        """
        Save a GPA snapshot and update the student's GPA/CGPA.

        Codex round-5 finding F26 — hardened:
        - select_for_update on the StudentProfile row to serialize concurrent
          snapshot writes (folds F10 for this endpoint).
        - Sanity bounds: semester_gpa and cgpa clamped to [0, 4]. credits
          bounded to [0, 999] to catch accidental negatives.
        - AuditLog entry recording before/after GPA/CGPA + actor.
        """
        from api.models.system import AuditLog

        data = request.data
        student_pk = data.get('student')
        semester_id = data.get('semester_id', '')
        try:
            student = StudentProfile.objects.select_for_update().get(pk=student_pk)
        except StudentProfile.DoesNotExist:
            return Response({'detail': 'Student not found.'}, status=status.HTTP_404_NOT_FOUND)
        try:
            semester_gpa = float(data.get('semester_gpa', 0))
            cgpa_val = float(data.get('cgpa', 0))
            credits_attempted = int(data.get('credits_attempted', 0))
        except (ValueError, TypeError):
            return Response({'detail': 'semester_gpa, cgpa, and credits_attempted must be numeric.'}, status=status.HTTP_400_BAD_REQUEST)
        if not (0 <= semester_gpa <= 4) or not (0 <= cgpa_val <= 4):
            return Response(
                {'detail': 'semester_gpa and cgpa must be within [0.0, 4.0].'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not (0 <= credits_attempted <= 999):
            return Response(
                {'detail': 'credits_attempted must be within [0, 999].'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        prev_gpa = float(student.gpa or 0)
        prev_cgpa = float(student.cgpa or 0)

        snapshot, created = GpaSnapshot.objects.update_or_create(
            student=student, semester_id=semester_id,
            defaults={
                'academic_year': data.get('academic_year', ''),
                'semester': data.get('semester', ''),
                'semester_gpa': semester_gpa,
                'cgpa': cgpa_val,
                'credits_attempted': credits_attempted,
            },
        )
        student.gpa = snapshot.semester_gpa
        student.cgpa = snapshot.cgpa
        student.save(update_fields=['gpa', 'cgpa'])

        try:
            AuditLog.objects.create(
                user_id=request.user.username,
                action='GPA_SNAPSHOT_SAVED',
                entity_name='StudentProfile',
                entity_id=str(student.pk),
                old_value={'gpa': prev_gpa, 'cgpa': prev_cgpa},
                new_value={
                    'gpa': float(snapshot.semester_gpa),
                    'cgpa': float(snapshot.cgpa),
                    'semester_id': semester_id,
                    'created': created,
                },
                details=f'GPA snapshot saved for {student.student_id} ({semester_id})',
            )
        except Exception:
            # AuditLog is best-effort: never block a successful GPA write.
            pass

        return Response(GpaSnapshotSerializer(snapshot).data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)



class AssessmentConfigViewSet(viewsets.ModelViewSet):
    """Tutor assessment configuration per semester. Admin/HOD write, all read."""
    queryset = AssessmentConfig.objects.all()
    serializer_class = AssessmentConfigSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('results.manage_assessment_config'), IsAdminOrHOD()]



class TutorAssessmentViewSet(viewsets.ModelViewSet):
    """Student evaluations of tutors. Students create; admin reads all."""
    serializer_class = TutorAssessmentSerializer

    def _is_anonymous_staff(self):
        user = self.request.user
        return _in_group(user, 'Tutor', 'HOD') and not _in_group(user, 'Admin')

    def get_serializer_class(self):
        if self.action == 'list' and self._is_anonymous_staff():
            return AnonymousTutorAssessmentSerializer
        return TutorAssessmentSerializer

    @extend_schema(responses={200: PolymorphicProxySerializer(
        component_name='TutorAssessmentListResponse',
        serializers=[AnonymousTutorAssessmentSerializer(many=True), IdentifiedTutorAssessmentPageSerializer],
        resource_type_field_name=None,
        many=False,
    )})
    def list(self, request, *args, **kwargs):
        if not self._is_anonymous_staff():
            return super().list(request, *args, **kwargs)
        # One materialized query, no author JOIN/deferred-field N+1, and no
        # cross-request page boundaries. Consumers already fetch the full set.
        queryset = self.filter_queryset(self.get_queryset()).select_related(None).only(
            'id', 'course_id', 'tutor_id', 'semester', 'year',
            'responses', 'question_comments', 'comments', 'timestamp',
        )
        secret = settings.SECRET_KEY.encode('utf-8')
        records = sorted(queryset, key=lambda record: hmac.new(
            secret, f'tutor-assessment:{record.pk}'.encode('utf-8'), hashlib.sha256,
        ).digest())
        return Response(self.get_serializer(records, many=True).data)

    @extend_schema(responses=TutorAssessmentSerializer)
    def retrieve(self, request, *args, **kwargs):
        if self._is_anonymous_staff():
            raise NotFound()
        return super().retrieve(request, *args, **kwargs)

    def get_queryset(self):
        user = self.request.user
        queryset = TutorAssessment.objects.select_related('student')
        if _in_group(user, 'Admin', 'HOD'):
            tutor = self.request.query_params.get('tutor')
            if tutor:
                queryset = queryset.filter(tutor_id=tutor)
            student = self.request.query_params.get('student')
            if student and _in_group(user, 'Admin'):
                student_filter = (
                    Q(student__student_id__iexact=student) |
                    Q(student__firebase_uid__iexact=student)
                )
                if str(student).isdigit():
                    student_filter |= Q(student_id=int(student))
                queryset = queryset.filter(student_filter)
            return queryset
        if _in_group(user, 'Tutor'):
            return queryset.filter(tutor_id=user.username)
        profile = _student_profile_for_user(user)
        if not profile:
            return TutorAssessment.objects.none()
        return queryset.filter(student=profile)

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'create'):
            return [IsAuthenticated()]
        return [IsAdminGroup()]

    def perform_create(self, serializer):
        """
        Stamp student from the authenticated caller so one student cannot
        submit an evaluation under another student's profile (Codex F17).

        Also enforces the server-side gate contract:
          * AssessmentConfig.is_active must be True.
          * Submitted semester must match the active config semester.
          * course_id must resolve to a real CourseOffering (numeric PK or
            legacy_firestore_id) and the student must be registered for it.
          * On success, course_id is normalized to str(offering.id) so the
            frontend gate matcher and the backend stay in sync.
        """
        user = self.request.user
        is_staff_seed = _in_group(user, 'Admin')

        # 1. Window open?
        cfg = AssessmentConfig.objects.filter(is_active=True).order_by('-updated_at').first()
        if not cfg:
            raise ValidationError('Evaluation window is closed.')

        # 2. Semester aligned?
        active_ac = _active_academic_config_for_assessment(cfg)
        active_semester = str(active_ac.semester) if active_ac else str(cfg.semester)
        submitted_semester = serializer.validated_data.get('semester')
        if str(submitted_semester) != active_semester:
            raise ValidationError('Semester does not match the active assessment window.')

        # 3. Resolve student profile
        if is_staff_seed:
            profile = serializer.validated_data.get('student')
            if profile is None:
                raise ValidationError('student is required when seeding on behalf of a user.')
        else:
            profile = _student_profile_for_user(user)
            if not profile:
                raise PermissionDenied(
                    'Only students with a profile may submit tutor evaluations.'
                )

        # 4. Resolve course_id → CourseOffering (accept numeric PK or legacy id)
        raw_course_id = serializer.validated_data.get('course_id') or ''
        offering = None
        if str(raw_course_id).isdigit():
            offering = CourseOffering.objects.filter(pk=int(raw_course_id)).first()
        if offering is None:
            offering = CourseOffering.objects.filter(legacy_firestore_id=str(raw_course_id)).first()
        if offering is None:
            raise ValidationError('course_id does not match any course offering.')

        # 5. Registration required for student submissions. Admin/HOD seeds bypass.
        if not is_staff_seed:
            if not CourseRegistration.objects.filter(student=profile, offering=offering).exists():
                raise ValidationError('You are not registered for this course.')

        # 6. Tutor must match the offering's assigned tutor.
        if not is_staff_seed:
            submitted_tutor = str(serializer.validated_data.get('tutor_id', '')).strip()
            if offering.tutor is None:
                raise ValidationError(
                    'This course offering has no assigned tutor. Contact an administrator.'
                )
            if submitted_tutor != offering.tutor.username:
                raise ValidationError(
                    'tutor_id does not match the tutor assigned to this course offering.'
                )

        # 7. Persist with normalized course_id + stamped student.
        save_kwargs = {
            'course_id': str(offering.id),
            'year': offering.year,
            'semester': str(offering.semester),
        }
        if not is_staff_seed:
            save_kwargs['student'] = profile
        serializer.save(**save_kwargs)



class AssessmentComponentViewSet(viewsets.ModelViewSet):
    """Flexible assessment components per mount.

    Read: any authenticated user.
    Write: Admin/HOD unrestricted; Tutor only for mounts they are assigned to
    (so the tutor-side result-entry page can persist quiz/midsem/exam maxes
    alongside the scores).
    """
    queryset = AssessmentComponent.objects.all()
    serializer_class = AssessmentComponentSerializer

    def get_queryset(self):
        queryset = AssessmentComponent.objects.all().order_by('mount_id', 'order', 'component_id')
        mount_id = (
            self.request.query_params.get('mount_id')
            or self.request.query_params.get('mount')
        )
        if mount_id:
            queryset = queryset.filter(mount_id=str(mount_id))
        return queryset

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAuthenticated()]

    def _mount_id_from_request(self):
        return (
            self.request.data.get('mount_id')
            or self.request.query_params.get('mount_id')
            or self.request.query_params.get('mount')
        )

    def _tutor_owns_mount(self, user, mount_id: str) -> bool:
        if not mount_id:
            return False
        return CourseOffering.objects.filter(id=mount_id, tutor=user).exists()

    def _assert_write_allowed(self, mount_id: str):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD'):
            return
        if _in_group(user, 'Tutor') and self._tutor_owns_mount(user, mount_id):
            return
        raise PermissionDenied(
            'You are not permitted to modify assessment components for this course.'
        )

    def _assert_ca_max_unlocked(self, mount_id: str, component_id: str | None = None):
        if component_id not in {'quiz', 'midsem'}:
            return
        locked = AcademicResult.objects.filter(mount_id=str(mount_id)).exclude(status='DRAFT').exists()
        locked = locked or AcademicResult.objects.filter(
            mount_id=str(mount_id)
        ).filter(Q(is_ca_published=True) | Q(return_reason__gt='')).exists()
        if locked:
            raise ValidationError(
                'Quiz and Mid-Semester max scores are locked after CA release. '
                'Correct student CA scores without changing tutor-set max scores.'
            )

    def create(self, request, *args, **kwargs):
        mount_id = self._mount_id_from_request()
        component_id = request.data.get('component_id') or request.data.get('componentId')
        self._assert_write_allowed(mount_id)
        self._assert_ca_max_unlocked(mount_id, component_id)
        return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        self._assert_write_allowed(instance.mount_id)
        new_mount = request.data.get('mount_id')
        if new_mount and str(new_mount) != str(instance.mount_id):
            self._assert_write_allowed(new_mount)
        self._assert_ca_max_unlocked(instance.mount_id, instance.component_id)
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        instance = self.get_object()
        self._assert_write_allowed(instance.mount_id)
        new_mount = request.data.get('mount_id')
        if new_mount and str(new_mount) != str(instance.mount_id):
            self._assert_write_allowed(new_mount)
        self._assert_ca_max_unlocked(instance.mount_id, instance.component_id)
        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        self._assert_write_allowed(instance.mount_id)
        return super().destroy(request, *args, **kwargs)


# ─── Phase 2: Transcript endpoint ──────────────────────────────────────────────

_GLOSSARY = {
    'CC':    'Cumulative Credit — running total of credit units completed up to and including this semester.',
    'GPA':   'Grade Point Average — weighted average of grade points for the current semester only.',
    'CGPA':  'Cumulative Grade Point Average — weighted average of grade points across all completed semesters to date.',
    'FCGPA': 'Final Cumulative GPA — CGPA calculated over all semesters in the full programme.',
    '*':     'An asterisk beside a result indicates a resit attempt. Only the most recent published attempt counts toward CGPA.',
}


class StudentDemoteView(APIView):
    """
    POST /api/v1/students/{student_id}/demote/
    Administratively demote a student to a previous programme year.
    Updates current_programme_year and registers the history entry for the active session.
    """
    permission_classes = [IsAuthenticated, require_uniflow_permission('students.demote'), IsAdminGroup]

    def post(self, request, student_id):
        from django.shortcuts import get_object_or_404
        student = get_object_or_404(StudentProfile, student_id=student_id)
        
        target_year = request.data.get('new_year')
        if target_year is None:
            target_year = student.current_programme_year - 1
        else:
            try:
                target_year = int(target_year)
            except (ValueError, TypeError):
                return Response({"detail": "Invalid new_year value"}, status=status.HTTP_400_BAD_REQUEST)

        if target_year < 1:
            return Response({"detail": "Cannot demote below year 1"}, status=status.HTTP_400_BAD_REQUEST)
            
        # Identify active session from global config
        config = AcademicConfig.objects.first()
        if not config:
            return Response({"detail": "Academic configuration missing"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
            
        session = AcademicSession.objects.filter(label=config.academic_year).first()
        if not session:
            # Try to infer session from start year
            try:
                start_year = int(config.academic_year.split('/')[0])
                session = AcademicSession.objects.filter(start_year=start_year).first()
            except (ValueError, IndexError):
                pass
                
        if not session:
            return Response({"detail": f"Academic session '{config.academic_year}' not found in database"}, status=status.HTTP_404_NOT_FOUND)

        with transaction.atomic():
            student.current_programme_year = target_year
            student.save()

            # Register history entry for this session so transcript logic groups any
            # results from this session under the demoted year.
            StudentProgrammeYearHistory.objects.update_or_create(
                student=student,
                academic_session=session,
                defaults={'programme_year': target_year}
            )

            AuditLog.objects.create(
                user_id=request.user.username,
                action='STUDENT_DEMOTED',
                entity_name='student',
                entity_id=student.student_id,
                details=f'Demoted to year {target_year} in session {session.label}',
            )

        return Response({
            "student_id": student.student_id,
            "new_programme_year": student.current_programme_year,
            "academic_session": session.label,
            "status": "Demotion successful"
        })


class StudentTranscriptView(APIView):
    """
    GET /api/v1/students/<student_id>/transcript/

    Returns a fully structured transcript payload for the given student.

    Access:
      - Admin / HOD / Registrar: unrestricted
      - Student (owner): own transcript only
      - Others: 403

    Constraints (from Phase 2 plan):
      - CGPA uses only is_active_for_gpa=True rows.
      - CC = running cumulative total across all prior semesters including current.
      - Programme year grouping uses StudentProgrammeYearHistory records.
      - Response includes grading_scales (all three) and glossary.
    """

    permission_classes = [IsAuthenticated]
    official_transcript = False

    def _hod_matches_student_department(self, user, student):
        staff = StaffProfile.objects.filter(user=user).first()
        hod_dept = (staff.department if staff else '').strip()
        student_dept = (student.department or '').strip()
        return bool(hod_dept and student_dept and hod_dept.casefold() == student_dept.casefold())

    def _user_can_access_regular(self, user, student):
        if student.firebase_uid == user.username:
            return True, ''
        group_names = set(user.groups.values_list('name', flat=True))
        is_admin = user.is_superuser or 'Admin' in group_names
        if is_admin or {'Registrar', 'Principal'} & group_names:
            return True, ''
        if 'HOD' in group_names:
            if self._hod_matches_student_department(user, student):
                return True, ''
            return False, 'HODs can only access transcripts for students in their department.'
        return False, 'Access denied.'

    def _user_can_access_official(self, user, student):
        is_admin = user.is_superuser or _in_group(user, 'Admin')
        is_hod = _in_group(user, 'HOD')
        if not (is_admin or is_hod):
            return False, 'Official transcript generation is limited to Admin and HOD users.'
        if is_admin:
            return True, ''

        staff = StaffProfile.objects.filter(user=user).first()
        hod_dept = (staff.department if staff else '').strip()
        student_dept = (student.department or '').strip()
        if not hod_dept or not student_dept or hod_dept.casefold() != student_dept.casefold():
            return False, 'HODs can only generate official transcripts for students in their department.'
        return True, ''

    def get(self, request, student_id):
        from collections import defaultdict
        from django.db.models import Prefetch

        user = request.user
        official_requested = bool(self.official_transcript)
        
        # --- 1. Consolidated Student Data (3 Queries via Prefetch) ---
        # Query 1: Student + User
        # Query 2: AcademicResults (PUBLISHED)
        # Query 3: StudentProgrammeYearHistory + AcademicSession
        results_prefetch = Prefetch(
            'results',
            queryset=AcademicResult.objects.filter(status='PUBLISHED').order_by('semester_id', 'course_code'),
            to_attr='published_results'
        )
        history_prefetch = Prefetch(
            'programme_year_history',
            queryset=StudentProgrammeYearHistory.objects.select_related('academic_session').order_by('academic_session__start_year'),
            to_attr='history_list'
        )
        
        try:
            student = StudentProfile.objects.select_related('user').prefetch_related(
                results_prefetch, history_prefetch
            ).get(student_id=student_id)
        except StudentProfile.DoesNotExist:
            return Response({'detail': 'Student not found.'}, status=status.HTTP_404_NOT_FOUND)

        # Access check. Official generation is intentionally narrower than
        # regular transcript viewing, which still allows student-owner access.
        if official_requested:
            allowed, reason = self._user_can_access_official(user, student)
            if not allowed:
                return Response({'detail': reason}, status=status.HTTP_403_FORBIDDEN)
        else:
            allowed, reason = self._user_can_access_regular(user, student)
            if not allowed:
                return Response({'detail': reason}, status=status.HTTP_403_FORBIDDEN)

        # Tutor-evaluation gate: student owners must complete evaluations
        # before the transcript renders published rows for the active
        # assessment semester. Management roles always bypass.
        is_student_owner = student.firebase_uid == user.username
        if is_student_owner and not official_requested:
            gate = _assessment_gate_context(student)
            if gate:
                return Response(
                    {
                        'detail': (
                            'Please complete tutor evaluations for the current '
                            'semester to unlock your transcript.'
                        ),
                        'pending_semester': gate['active_semester_code'],
                        'pending_count': gate['pending_count'],
                    },
                    status=423,
                )

        # --- 2. Supporting Data (2 Queries) ---
        
        # Query 4: Grading Scales
        grading_scales = list(GradeScale.objects.all().values(
            'grading_type', 'min_score', 'max_score', 'grade_letter', 'grade_point'
        ).order_by('grading_type', '-min_score'))

        # Query 5: CourseOfferings + Courses
        course_codes = list({r.course_code for r in student.published_results})
        offering_data = CourseOffering.objects.filter(course__code__in=course_codes).select_related('course').values(
            'course__code', 'course__title', 'course__credits', 'grading_type'
        )
        
        # Maps from Query 5
        credit_map = {}
        title_map = {}
        grading_type_map = {}
        for off in offering_data:
            code = off['course__code']
            credit_map[code] = off['course__credits']
            title_map[code]  = off['course__title']
            grading_type_map[code] = off['grading_type']

        # Query 6: Semester metadata. This gives transcript labels and RESIT
        # ordering from Academic Setup when available, with a legacy
        # semester_id parser below for imported or pre-setup rows.
        needs_semester_meta = any(
            ('RESIT' in str(r.semester_id or '').upper()) or r.registration_type in {'TRAIL', 'RESIT'}
            for r in student.published_results
        )
        semester_meta = {}
        if needs_semester_meta:
            for sem in Semester.objects.select_related('academic_session').all():
                sid = f'{sem.academic_session.start_year}_{sem.academic_session.start_year + 1}_{sem.semester_number}'
                if sem.semester_type == 'RESIT':
                    sid = f'{sid}_RESIT'
                semester_meta[sid] = {
                    'label': sem.label,
                    'type': sem.semester_type,
                    'sequence': sem.sequence,
                    'session_label': sem.academic_session.label,
                }

        # --- 3. Processing Logic (Memory Only) ---
        def parse_semester_id(sid):
            parts = str(sid or '').split('_')
            is_resit = any(p.upper() == 'RESIT' for p in parts)
            sequence = 99
            for part in parts[2:]:
                if part.isdigit():
                    sequence = int(part)
                    break
            if sid in semester_meta:
                meta = semester_meta[sid]
                return {
                    'label': meta['label'],
                    'type': meta['type'],
                    'sequence': meta['sequence'],
                    'session_label': meta['session_label'],
                    'sort_key': (meta['sequence'], 1 if meta['type'] == 'RESIT' else 0),
                }
            label = (
                'RESIT'
                if is_resit
                else 'FIRST SEMESTER'
                if sequence == 1
                else 'SECOND SEMESTER'
                if sequence == 2
                else f'SEMESTER {sequence}'
            )
            session_label = 'Unknown Session'
            if len(parts) >= 2 and parts[0].isdigit() and parts[1].isdigit():
                session_label = f'{parts[0]}/{parts[1]}'
            return {
                'label': label,
                'type': 'RESIT' if is_resit else 'REGULAR',
                'sequence': sequence,
                'session_label': session_label,
                'sort_key': (sequence, 1 if is_resit else 0),
            }

        session_sem_results = defaultdict(lambda: defaultdict(list))
        undated_results = []
        for result in student.published_results:
            sem_id = result.semester_id or ''
            parts = str(sem_id).split('_')
            session_start = None
            if len(parts) >= 2 and re.fullmatch(r'\d{4}', parts[0], re.ASCII):
                try:
                    candidate = int(parts[0])
                    if int(parts[1]) == candidate + 1:
                        session_start = candidate
                except ValueError:
                    pass
            if session_start is None:
                undated_results.append(result)
            else:
                session_sem_results[session_start][sem_id].append(result)

        dated_starts = sorted(session_sem_results)
        if undated_results:
            first_start = dated_starts[0] if dated_starts else None
            for result in undated_results:
                session_sem_results[first_start][result.semester_id or ''].append(result)

        history_by_start = {h.academic_session.start_year: h for h in student.history_list}
        anchors = {start: h.programme_year for start, h in history_by_start.items()}
        if dated_starts:
            last_start = dated_starts[-1]
            if (last_start not in anchors and student.current_programme_year
                    and not any(start > last_start for start in history_by_start)):
                # The last published session is inferred to use the current year.
                # Imported records may stop earlier; explicit history always wins.
                anchors[last_start] = student.current_programme_year
        anchor_starts = sorted(anchors)

        def programme_year_for(start):
            if start is None:
                return 1
            if start in anchors:
                return anchors[start]
            previous = next((year for year in reversed(anchor_starts) if year < start), None)
            following = next((year for year in anchor_starts if year > start), None)
            if previous is not None and following is not None:
                before, after = anchors[previous], anchors[following]
                # Hold the earlier year until the row recording a demotion.
                return before if before > after else min(before + start - previous, after)
            if following is not None:
                return max(1, anchors[following] - (following - start))
            if previous is not None:
                return anchors[previous] + start - previous
            return 1 + start - dated_starts[0]

        years_data = []
        cumulative_credits        = Decimal('0.0000')
        cumulative_gp_sum         = Decimal('0.0000')
        cumulative_credits_active = Decimal('0.0000')
        passed_credits = Decimal('0.0000')
        passing = PromotionService()._is_passing_result

        for start in dated_starts if dated_starts else session_sem_results:
            sem_dict = session_sem_results[start]
            prog_year = programme_year_for(start)
            session_history = history_by_start.get(start)
            session_label_for_year = session_history.academic_session.label if session_history else 'Unknown Session'
            if session_label_for_year == 'Unknown Session' and start is not None:
                for sem_id in sem_dict.keys():
                    parsed = parse_semester_id(sem_id)
                    if parsed['session_label'] != 'Unknown Session':
                        session_label_for_year = parsed['session_label']
                        break

            semesters_data = []

            for sem_id in sorted(sem_dict.keys(), key=lambda sid: parse_semester_id(sid)['sort_key']):
                results_in_sem = sem_dict[sem_id]
                parsed_semester = parse_semester_id(sem_id)
                seq = parsed_semester['sequence']
                sem_label = parsed_semester['label']
                reg_types = {r.registration_type for r in results_in_sem}
                sem_type = 'RESIT' if parsed_semester['type'] == 'RESIT' or {'TRAIL', 'RESIT'} & reg_types else 'REGULAR'
                
                result_rows        = []
                s_gp_sum         = Decimal('0.0000')
                s_credits        = Decimal('0.0000')
                s_credits_active = Decimal('0.0000')

                for r in results_in_sem:
                    credits      = Decimal(str(r.historical_credit_hours if r.historical_credit_hours is not None else credit_map.get(r.course_code, 0)))
                    course_title = r.historical_course_title or title_map.get(r.course_code, '')
                    grading_type = grading_type_map.get(r.course_code, 'STANDARD')
                    gp           = Decimal(str(r.grade_point))
                    
                    result_rows.append({
                        'result_id':         str(r.id),
                        'course_code':       r.course_code,
                        'course_title':      course_title,
                        'credit_units':      float(credits),
                        'score':             r.score,
                        'grade_letter':      r.grade_letter or '',
                        'grade_point':       gp,
                        'attempt_number':    r.attempt_number,
                        'is_active_for_gpa': r.is_active_for_gpa,
                        'grading_type':      grading_type,
                    })

                    s_credits += credits
                    if r.is_active_for_gpa and credits > 0:
                        s_gp_sum         += gp * Decimal(str(credits))
                        s_credits_active += credits
                        if passing(r):
                            passed_credits += credits

                sem_gpa = (s_gp_sum / s_credits_active).quantize(Decimal('0.0001')) if s_credits_active > 0 else Decimal('0.0000')

                cumulative_credits        += s_credits
                cumulative_gp_sum         += s_gp_sum
                cumulative_credits_active += s_credits_active

                cgpa_at_sem = (cumulative_gp_sum / cumulative_credits_active).quantize(Decimal('0.0001')) if cumulative_credits_active > 0 else Decimal('0.0000')

                semesters_data.append({
                    'semester_label':          sem_label,
                    'semester_type':           sem_type,
                    'sequence':                seq,
                    'results':                 result_rows,
                    'semester_gpa':            sem_gpa,
                    'semester_credit_count':   float(s_credits),
                    'cumulative_credit_count': float(cumulative_credits_active),
                    'cumulative_gpa':          cgpa_at_sem,
                })

            years_data.append({
                'programme_year':         prog_year,
                'academic_session_label': session_label_for_year,
                'semesters':              semesters_data,
            })

        final_cgpa = (cumulative_gp_sum / cumulative_credits_active).quantize(Decimal('0.0001')) if cumulative_credits_active > 0 else Decimal('0.0000')
        institution = InstitutionSettings.objects.filter(pk=1).first() or InstitutionSettings(pk=1)
        graduation_record = GraduationRecord.objects.filter(student=student).first() if official_requested else None
        date_of_admission = getattr(student, 'date_of_admission', None)
        if date_of_admission and graduation_record:
            period_of_training = f"{date_of_admission.year} - {graduation_record.graduation_year}"
        elif date_of_admission:
            period_of_training = str(date_of_admission.year)
        else:
            session_labels = [
                h.academic_session.label
                for h in student.history_list
                if getattr(h, 'academic_session', None)
            ]
            period_of_training = ' - '.join([session_labels[0], session_labels[-1]]) if session_labels else ''

        payload = {
            'student_id':            student.student_id,
            'student_name':          student.user.get_full_name() or student.user.username,
            'programme':             getattr(student, 'program', '') or '',
            'date_of_admission':     date_of_admission,
            'date_of_birth':         getattr(student, 'date_of_birth', None),
            'gender':                getattr(student, 'sex', '') or '',
            'date_of_award':         graduation_record.graduated_at if graduation_record else None,
            'period_of_training':    period_of_training,
            'generated_at':          timezone.now(),
            'years':                 years_data,
            'final_cgpa':            final_cgpa,
            'total_credits_earned':  float(passed_credits),
            'grading_scales':        grading_scales,
            'glossary':              _GLOSSARY,
            'institution': {
                'name': institution.name,
                'address': institution.address,
                'contact': institution.contact,
                'website': institution.website,
                'email': institution.email,
                'head_of_institution': institution.head_of_institution,
            },
        }

        serializer = TranscriptResponseSerializer(payload)
        return Response(serializer.data)


class OfficialStudentTranscriptView(StudentTranscriptView):
    """
    Staff-only official transcript payload used before PDF generation.
    Student-owner result viewing remains on StudentTranscriptView.
    """

    official_transcript = True
