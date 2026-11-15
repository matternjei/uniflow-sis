"""
Automation orchestration endpoints.

Thin HTTP wrappers over ``AutomationService``. Permissions mirror the rest of
the orchestration surface — debarment is HOD-or-Admin (academic action), GPA
recalculation is Admin-only, etc. All endpoints accept ``dry_run`` so the UI
can offer a preview before committing.
"""
from __future__ import annotations

from datetime import date

from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from api.services.automation_service import AutomationService
from api.services.resit_scope import resolve_hod_scope

from .permissions import IsAdminGroup, IsAdminOrHOD, require_uniflow_permission


@api_view(["POST"])
@permission_classes([IsAuthenticated, IsAdminOrHOD])
def automation_apply_debarment(request):
    """POST /api/v1/automation/apply-debarment/  body: {dry_run?: bool}."""
    data = request.data or {}
    dry_run = bool(data.get("dry_run", False))
    result = AutomationService().apply_debarment_holds(dry_run=dry_run)
    return Response(result)


@api_view(["POST"])
@permission_classes([IsAuthenticated, require_uniflow_permission('academics.manage_mounting'), IsAdminOrHOD])
def automation_generate_trails(request):
    """POST /api/v1/automation/generate-trails/

    Body: {source_semester_id, target_semester_id, target_venue?, target_date?, dry_run?}
    Identifies PUBLISHED failed results in the source semester and creates
    ResitMount + ResitRegistration rows for each in the target semester.
    """
    data = request.data or {}
    source = data.get("source_semester_id")
    target = data.get("target_semester_id")
    if not source or not target:
        raise ValidationError(
            {"detail": "source_semester_id and target_semester_id are required."}
        )

    target_date = None
    if data.get("target_date"):
        try:
            target_date = date.fromisoformat(str(data["target_date"]))
        except (TypeError, ValueError):
            raise ValidationError({"target_date": "Must be ISO date (YYYY-MM-DD)."})

    result = AutomationService().generate_trail_registrations(
        source_semester_id=str(source),
        target_semester_id=str(target),
        target_semester_date=target_date,
        target_venue=str(data.get("target_venue") or "TBD"),
        dry_run=bool(data.get("dry_run", False)),
        scope_department=resolve_hod_scope(request.user),
    )
    return Response(result)


@api_view(["POST"])
@permission_classes([IsAuthenticated, IsAdminOrHOD])
def automation_bulk_clearance(request):
    """POST /api/v1/automation/bulk-clearance/   body: {dry_run?: bool}.

    Initiates clearance for every active, final-year student that doesn't
    already have a ClearanceRecord, and pre-clears offices the student has
    no outstanding blocker for (no hold / no unpaid bill).
    """
    data = request.data or {}
    result = AutomationService().bulk_initiate_clearance(
        dry_run=bool(data.get("dry_run", False)),
    )
    return Response(result)


@api_view(["POST"])
@permission_classes([IsAuthenticated, IsAdminGroup])
def automation_recalc_gpa(request):
    """POST /api/v1/automation/recalc-gpa/  body: {semester_id, student_ids?: [str]}.

    Recomputes per-student GPA + GpaSnapshot for the given semester. If
    ``student_ids`` is omitted, every active student with results in that
    semester is recalculated.
    """
    from api.models.results import AcademicResult
    from api.models.students import StudentProfile
    from api.services import GPAService
    from api.services.automation_service import audit_system

    data = request.data or {}
    semester_id = data.get("semester_id")
    if not semester_id:
        raise ValidationError({"semester_id": "Required."})
    student_ids_filter = data.get("student_ids") or []

    students_qs = StudentProfile.objects.filter(status="Active")
    if student_ids_filter:
        students_qs = students_qs.filter(student_id__in=student_ids_filter)
    else:
        # Limit to students who actually have results in this semester to
        # avoid touching every active student unnecessarily.
        student_pks = (
            AcademicResult.objects
            .filter(semester_id=semester_id)
            .values_list("student_id", flat=True)
            .distinct()
        )
        students_qs = students_qs.filter(pk__in=list(student_pks))

    service = GPAService()
    recalculated: list[str] = []
    for student in students_qs:
        service.update_student_gpa(student, str(semester_id))
        recalculated.append(student.student_id)

    audit_system(
        action="AUTO_RECALC_GPA",
        task_name="recalc_gpa",
        entity_name="academic_results",
        entity_id=str(semester_id),
        details=(
            f"Recalculated GPA for {len(recalculated)} student(s) in "
            f"{semester_id}."
        ),
        new_value={"semester_id": semester_id, "students": recalculated},
    )
    return Response({
        "semester_id": semester_id,
        "recalculated_count": len(recalculated),
        "recalculated": recalculated,
    })
