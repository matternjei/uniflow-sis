from __future__ import annotations

from django.http import HttpResponse
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from api.services.dashboard_analytics_service import AnalyticsFilters, DashboardAnalyticsService

from .permissions import IsAdminOrHOD


def _optional_int(params, name: str) -> int | None:
    value = params.get(name)
    if value in (None, ""):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        raise ValidationError({name: "Must be an integer."})


def _filters(params) -> AnalyticsFilters:
    return AnalyticsFilters(
        academic_session_id=_optional_int(params, "academic_session_id"),
        department=params.get("department") or None,
        programme=params.get("programme") or None,
        level=_optional_int(params, "level"),
        gender=params.get("gender") or None,
        completion_year=_optional_int(params, "completion_year"),
        graduation_year=_optional_int(params, "graduation_year"),
        search=params.get("search") or None,
        page=_optional_int(params, "page") or 1,
        page_size=_optional_int(params, "page_size") or 50,
    )


def _service_scope(request):
    service = DashboardAnalyticsService()
    return service, service.scoped_students(request.user), service.scoped_graduation_records(request.user)


@api_view(["GET"])
@permission_classes([IsAuthenticated, IsAdminOrHOD])
def dashboard_level_counts(request):
    service, students, _records = _service_scope(request)
    session = service.resolve_session(_optional_int(request.query_params, "academic_session_id"))
    return Response(service.level_counts(students, session))


@api_view(["GET"])
@permission_classes([IsAuthenticated, IsAdminOrHOD])
def dashboard_programme_counts(request):
    service, students, _records = _service_scope(request)
    session = service.resolve_session(_optional_int(request.query_params, "academic_session_id"))
    return Response(service.programme_counts(students, session))


@api_view(["GET"])
@permission_classes([IsAuthenticated, IsAdminOrHOD])
def dashboard_graduation_eligible(request):
    service, students, _records = _service_scope(request)
    session = service.resolve_session(_optional_int(request.query_params, "academic_session_id"))
    return Response(service.graduation_eligible(students, session))


@api_view(["GET"])
@permission_classes([IsAuthenticated, IsAdminOrHOD])
def dashboard_earlier_completion(request):
    service, _students, records = _service_scope(request)
    session = service.resolve_session(_optional_int(request.query_params, "academic_session_id"))
    return Response(service.earlier_completion(records, session))


@api_view(["GET"])
@permission_classes([IsAuthenticated, IsAdminOrHOD])
def dashboard_student_analytics(request):
    service, students, records = _service_scope(request)
    return Response(service.student_rows(students, records, _filters(request.query_params)))


@api_view(["GET"])
@permission_classes([IsAuthenticated, IsAdminOrHOD])
def dashboard_student_analytics_export(request):
    service, students, records = _service_scope(request)
    csv_text = service.export_student_rows(students, records, _filters(request.query_params))
    response = HttpResponse(csv_text, content_type="text/csv")
    response["Content-Disposition"] = 'attachment; filename="student-analytics.csv"'
    return response
