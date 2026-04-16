"""
Phase 2 orchestration endpoints.

Thin HTTP wrappers over MountingService and PromotionService. Both preview
endpoints are side-effect-free; the write endpoints are idempotent per Rule 8.

Mounting endpoints (ADMIN or HOD):
    POST /api/v1/mounting/preview/        — body: {programme_id, semester_id, level}
    POST /api/v1/mounting/bulk-mount/     — body: {programme_id, semester_id, level}
    POST /api/v1/mounting/clone-resit/    — body: {regular_semester_id, resit_semester_id}

Promotion endpoints (ADMIN only):
    POST /api/v1/promotion/preview/       — body: {academic_session_id}
    POST /api/v1/promotion/promote/       — body: {academic_session_id}

All endpoints reject non-JSON bodies at the serializer layer (DRF default).
"""
from __future__ import annotations

from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from api.services import MountingService, PromotionService

from .permissions import IsAdminGroup, IsAdminOrHOD


def _require_int(payload: dict, key: str) -> int:
    if key not in payload or payload[key] in (None, ""):
        raise ValidationError({key: "Required."})
    try:
        return int(payload[key])
    except (TypeError, ValueError):
        raise ValidationError({key: "Must be an integer."})


# ─── Mounting ────────────────────────────────────────────────────────────────

@api_view(["POST"])
@permission_classes([IsAuthenticated, IsAdminOrHOD])
def mounting_preview(request):
    data = request.data or {}
    programme_id = _require_int(data, "programme_id")
    semester_id = _require_int(data, "semester_id")
    level = _require_int(data, "level")
    try:
        result = MountingService().preview_bulk_mount(programme_id, semester_id, level)
    except ValueError as exc:
        raise ValidationError(str(exc))
    return Response(result)


@api_view(["POST"])
@permission_classes([IsAuthenticated, IsAdminOrHOD])
def mounting_bulk_mount(request):
    data = request.data or {}
    programme_id = _require_int(data, "programme_id")
    semester_id = _require_int(data, "semester_id")
    level = _require_int(data, "level")
    try:
        result = MountingService().bulk_mount(programme_id, semester_id, level)
    except ValueError as exc:
        raise ValidationError(str(exc))
    return Response(result)


@api_view(["POST"])
@permission_classes([IsAuthenticated, IsAdminOrHOD])
def mounting_clone_resit(request):
    data = request.data or {}
    regular_id = _require_int(data, "regular_semester_id")
    resit_id = _require_int(data, "resit_semester_id")
    try:
        result = MountingService().clone_resit_offerings(regular_id, resit_id)
    except ValueError as exc:
        raise ValidationError(str(exc))
    return Response(result)


# ─── Promotion ───────────────────────────────────────────────────────────────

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
@permission_classes([IsAuthenticated, IsAdminGroup])
def promotion_promote(request):
    data = request.data or {}
    session_id = _require_int(data, "academic_session_id")
    try:
        result = PromotionService().promote_students(session_id)
    except ValueError as exc:
        raise ValidationError(str(exc))
    return Response(result)
