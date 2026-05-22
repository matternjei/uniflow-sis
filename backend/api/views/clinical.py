"""
UniFlow SIS — Clinical domain views.
"""

from rest_framework import viewsets, status, filters
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from django.db.models import Q, Count, Sum, Avg
from django.contrib.auth.models import User, Group, Permission
from django.contrib.contenttypes.models import ContentType

from api.models import *  # noqa: F403
from api.serializers import *  # noqa: F403
from .permissions import HasUniFlowPermission, IsAdminGroup, IsStaffRole, IsAdminOrHOD, IsAdminOrHODOrTutor, IsAdminOrHODOrRegistrar, IsOwnerOrStaff, _in_group, _student_profile_for_user



class ClinicalPostingViewSet(viewsets.ModelViewSet):
    """
    /api/clinical/postings/
    Clinical rotation posting management.
    """

    serializer_class = ClinicalPostingSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['cohort_label', 'hospital_name', 'ward_name']
    ordering_fields = ['start_date', 'status']

    def get_queryset(self):
        """
        Staff see all postings; students only see postings they are
        allocated to. Previously `queryset = ...all()` leaked every
        cohort's hospital/ward assignment to any authenticated student.
        (Codex adversarial finding: high — fixed.)
        """
        qs = ClinicalPosting.objects.select_related('supervisor', 'created_by')
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            return qs.all()
        profile = _student_profile_for_user(user)
        if not profile:
            return qs.none()
        return qs.filter(allocations__student=profile).distinct()

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('clinical.manage_postings'), IsAdminOrHOD()]

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)



class ClinicalAttendanceViewSet(viewsets.ModelViewSet):
    """
    /api/clinical/attendance/
    Daily clinical attendance records.
    """

    serializer_class = ClinicalAttendanceSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['posting__cohort_label', 'student__student_id']
    ordering_fields = ['date', 'status']

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            return ClinicalAttendance.objects.select_related(
                'posting', 'student', 'recorded_by'
            ).all()
        profile = _student_profile_for_user(user)
        if not profile:
            return ClinicalAttendance.objects.none()
        return ClinicalAttendance.objects.filter(student=profile).select_related('posting')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('clinical.record_attendance'), IsAdminOrHODOrTutor()]

    def perform_create(self, serializer):
        """
        Codex round-5 F23: a tutor may only record clinical attendance on a
        posting they actually supervise. Admin/HOD/Registrar may record on
        any posting. Without this scoping, any staff role could mark any
        student present/absent in any rotation.
        """
        user = self.request.user
        posting = serializer.validated_data.get('posting')
        if not posting:
            raise PermissionDenied(
                'posting is required to record clinical attendance.'
            )
        if not _in_group(user, 'Admin', 'HOD', 'Registrar'):
            if getattr(posting, 'supervisor_id', None) != user.id:
                raise PermissionDenied(
                    'You may only record attendance for clinical postings you supervise.'
                )
        serializer.save(recorded_by=user)


# ─── Phase 2–7 ViewSets ─────────────────────────────────────────────────────


class ClinicalFacilityViewSet(viewsets.ModelViewSet):
    queryset = ClinicalFacility.objects.all()
    serializer_class = ClinicalFacilitySerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('clinical.manage_facilities'), IsAdminOrHOD()]



class ClinicalAllocationViewSet(viewsets.ModelViewSet):
    serializer_class = ClinicalAllocationSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            return ClinicalAllocation.objects.select_related('posting', 'student', 'allocated_by').all()
        profile = _student_profile_for_user(user)
        if not profile:
            return ClinicalAllocation.objects.none()
        return ClinicalAllocation.objects.filter(student=profile).select_related('posting', 'allocated_by')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('clinical.manage_allocations'), IsAdminOrHOD()]



class ClinicalSkillDefinitionViewSet(viewsets.ModelViewSet):
    queryset = ClinicalSkillDefinition.objects.all()
    serializer_class = ClinicalSkillDefinitionSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('clinical.manage_skills'), IsAdminOrHOD()]



class ClinicalSkillLogViewSet(viewsets.ModelViewSet):
    serializer_class = ClinicalSkillLogSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            return ClinicalSkillLog.objects.select_related('student', 'skill', 'posting').all()
        profile = _student_profile_for_user(user)
        if not profile:
            return ClinicalSkillLog.objects.none()
        return ClinicalSkillLog.objects.filter(student=profile).select_related('skill', 'posting')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('clinical.log_skills'), IsAdminOrHODOrTutor()]

    def perform_create(self, serializer):
        user = self.request.user
        if not _in_group(user, 'Admin', 'HOD'):
            posting = serializer.validated_data.get('posting')
            if posting and posting.supervisor != user and posting.created_by != user:
                raise PermissionDenied('You are not the supervisor for this posting.')
        serializer.save(signed_off_by=user.username)

    def perform_update(self, serializer):
        user = self.request.user
        if not _in_group(user, 'Admin', 'HOD'):
            posting = serializer.instance.posting
            if posting and posting.supervisor != user and posting.created_by != user:
                raise PermissionDenied('You are not the supervisor for this posting.')
        serializer.save()

    def perform_destroy(self, instance):
        user = self.request.user
        if not _in_group(user, 'Admin', 'HOD'):
            posting = instance.posting
            if posting and posting.supervisor != user and posting.created_by != user:
                raise PermissionDenied('You are not the supervisor for this posting.')
        instance.delete()



class OsceStationViewSet(viewsets.ModelViewSet):
    queryset = OsceStation.objects.all()
    serializer_class = OsceStationSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('clinical.manage_osce_stations'), IsAdminOrHOD()]



class OsceScoreViewSet(viewsets.ModelViewSet):
    serializer_class = OsceScoreSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar', 'Tutor'):
            return OsceScore.objects.select_related('student', 'station').all()
        profile = _student_profile_for_user(user)
        if not profile:
            return OsceScore.objects.none()
        return OsceScore.objects.filter(student=profile).select_related('station')

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('clinical.score_osce'), IsAdminOrHODOrTutor()]


