"""
Phase 2 orchestration endpoints.

Thin HTTP wrappers over MountingService and PromotionService. Both preview
endpoints are side-effect-free; the write endpoints are idempotent per Rule 8.

Mounting endpoints (ADMIN or HOD):
    POST /api/v1/mounting/preview/        — body: {programme_id, semester_id, level}
    POST /api/v1/mounting/bulk-mount/     — body: {programme_id, semester_id, level}
    POST /api/v1/mounting/clone-resit/    — body: {regular_semester_id, resit_semester_id}

Promotion endpoints (ADMIN only):
    POST /api/v1/promotion/preview/             — body: {academic_session_id}
    POST /api/v1/promotion/promote/             — body: {academic_session_id}
    POST /api/v1/promotion/bulk-promote-all/    — body: {academic_session_id, dry_run?}
        Audit-logged wrapper with per-student skip reasons. dry_run=True
        returns the same shape without committing any change.

All endpoints reject non-JSON bodies at the serializer layer (DRF default).
"""
from __future__ import annotations

from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError, PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from api.models import StudentProfile, Programme
from api.services import MountingService, PromotionService, ResitWorkflowService
from api.services.resit_scope import resolve_hod_scope

from .permissions import IsAdminGroup, IsAdminOrHOD, require_uniflow_permission, user_has_uniflow_permission, _in_group


def _require_int(payload: dict, key: str) -> int:
    if key not in payload or payload[key] in (None, ""):
        raise ValidationError({key: "Required."})
    try:
        return int(payload[key])
    except (TypeError, ValueError):
        raise ValidationError({key: "Must be an integer."})


def _hod_department_name(user) -> str:
    staff = getattr(user, "staff_profile", None)
    return (getattr(staff, "department", "") or "").strip()


def _promotion_scope_queryset(user):
    if _in_group(user, "Admin"):
        return None
    if _in_group(user, "HOD"):
        department = _hod_department_name(user)
        if not department:
            return StudentProfile.objects.none()
        return StudentProfile.objects.filter(department__iexact=department)
    return StudentProfile.objects.none()


# ─── Mounting ────────────────────────────────────────────────────────────────

def _check_programme_scope(user, programme_id):
    programme = Programme.objects.select_related('department').filter(pk=programme_id).first()
    if programme is None:
        raise ValidationError(f'Programme {programme_id} does not exist.')
    department = resolve_hod_scope(user)
    if department is not None:
        programme_department = programme.department.name if programme.department_id else ''
        if programme_department.strip().casefold() != department.casefold():
            raise PermissionDenied('This programme belongs to another department.')

@api_view(["POST"])
@permission_classes([IsAuthenticated, require_uniflow_permission('academics.manage_mounting'), IsAdminOrHOD])
def mounting_preview(request):
    data = request.data or {}
    programme_id = _require_int(data, "programme_id")
    semester_id = _require_int(data, "semester_id")
    level = _require_int(data, "level")
    _check_programme_scope(request.user, programme_id)
    try:
        result = MountingService().preview_bulk_mount(programme_id, semester_id, level)
    except ValueError as exc:
        raise ValidationError(str(exc))
    return Response(result)


@api_view(["POST"])
@permission_classes([IsAuthenticated, require_uniflow_permission('academics.manage_mounting'), IsAdminOrHOD])
def mounting_bulk_mount(request):
    data = request.data or {}
    programme_id = _require_int(data, "programme_id")
    semester_id = _require_int(data, "semester_id")
    level = _require_int(data, "level")
    _check_programme_scope(request.user, programme_id)
    try:
        result = MountingService().bulk_mount(programme_id, semester_id, level)
    except ValueError as exc:
        raise ValidationError(str(exc))
    return Response(result)


@api_view(["POST"])
@permission_classes([IsAuthenticated, require_uniflow_permission('academics.manage_mounting'), IsAdminOrHOD])
def mounting_clone_resit(request):
    data = request.data or {}
    regular_id = _require_int(data, "regular_semester_id")
    resit_id = _require_int(data, "resit_semester_id")
    try:
        result = MountingService().clone_resit_offerings(
            regular_id, resit_id, scope_department=resolve_hod_scope(request.user),
        )
    except ValueError as exc:
        raise ValidationError(str(exc))
    return Response(result)


@api_view(["POST"])
@permission_classes([IsAuthenticated, require_uniflow_permission('academics.manage_mounting'), IsAdminGroup])
def mounting_clone_semester(request):
    """POST /api/v1/mounting/clone-semester/

    Body: {source_semester_id, target_semester_id, include_offerings?,
           include_fees?, include_config?, dry_run?}
    """
    data = request.data or {}
    src = _require_int(data, "source_semester_id")
    tgt = _require_int(data, "target_semester_id")
    try:
        result = MountingService().clone_semester_setup(
            src, tgt,
            include_offerings=bool(data.get("include_offerings", True)),
            include_fees=bool(data.get("include_fees", True)),
            include_config=bool(data.get("include_config", True)),
            dry_run=bool(data.get("dry_run", False)),
        )
    except ValueError as exc:
        raise ValidationError(str(exc))
    return Response(result)


# ─── Promotion ───────────────────────────────────────────────────────────────

@api_view(["POST"])
@permission_classes([IsAuthenticated, require_uniflow_permission('academics.manage_mounting'), IsAdminOrHOD])
def resit_workflow_setup(request):
    data = request.data or {}
    regular_id = _require_int(data, "regular_semester_id")
    scope_department = resolve_hod_scope(request.user)
    try:
        result = ResitWorkflowService().setup_resit(
            regular_semester_id=regular_id,
            dry_run=bool(data.get("dry_run", True)),
            scope_department=scope_department,
        )
    except ValueError as exc:
        raise ValidationError(str(exc))
    return Response(result)


@api_view(["POST"])
@permission_classes([IsAuthenticated, IsAdminGroup])
def promotion_preview(request):
    data = request.data or {}
    session_id = _require_int(data, "academic_session_id")
    try:
        result = PromotionService().preview_promotion(session_id)
    except ValueError as exc:
        raise ValidationError(str(exc))
    return Response(result)


@api_view(["POST"])
@permission_classes([IsAuthenticated, require_uniflow_permission('students.promote'), IsAdminOrHOD])
def promotion_promote(request):
    data = request.data or {}
    session_id = _require_int(data, "academic_session_id")
    try:
        result = PromotionService().promote_students(
            session_id,
            students=_promotion_scope_queryset(request.user),
        )
    except ValueError as exc:
        raise ValidationError(str(exc))
    return Response(result)


@api_view(["POST"])
@permission_classes([IsAuthenticated, require_uniflow_permission('students.promote'), IsAdminOrHOD])
def promotion_bulk_promote_all(request):
    data = request.data or {}
    session_id = _require_int(data, "academic_session_id")
    dry_run = bool(data.get("dry_run", False))
    try:
        result = PromotionService().bulk_promote_all_eligible(
            session_id,
            dry_run=dry_run,
            students=_promotion_scope_queryset(request.user),
        )
    except ValueError as exc:
        raise ValidationError(str(exc))
    return Response(result)


@api_view(["GET"])
@permission_classes([IsAuthenticated, IsAdminOrHOD])
def promotion_card_status(request):
    session_id = request.query_params.get("academic_session_id")
    if not session_id:
        raise ValidationError({"academic_session_id": "Required."})
    try:
        session_id_int = int(session_id)
    except (TypeError, ValueError):
        raise ValidationError({"academic_session_id": "Must be an integer."})

    queryset = (
        StudentProfile.objects
        .select_related("user")
        .prefetch_related(
            "registrations__offering__course",
            "results",
            "holds",
            "programme_year_history",
        )
        .exclude(status="Alumni")
        .exclude(academic_standing="GRADUATED")
        .order_by("student_id")
    )
    if _in_group(request.user, "HOD") and not _in_group(request.user, "Admin"):
        staff_department = getattr(getattr(request.user, "staff_profile", None), "department", "")
        if not staff_department:
            queryset = queryset.none()
        else:
            queryset = queryset.filter(department__iexact=staff_department)

    rows = PromotionService().card_statuses(
        session_id_int,
        queryset,
        can_promote_execute=(
            _in_group(request.user, "Admin")
            or user_has_uniflow_permission(request.user, "students.promote")
        ),
        can_graduate_execute=True,
        can_demote_year=_in_group(request.user, "Admin"),
    )
    return Response({
        "academic_session_id": session_id_int,
        "count": len(rows),
        "students": rows,
    })
