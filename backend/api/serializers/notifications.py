"""
UniFlow SIS — Notifications domain serializers.
"""

from rest_framework import serializers
from api.models import *  # noqa: F403
from django.contrib.auth.models import User


class ServiceRequestSerializer(serializers.ModelSerializer):
    student_id = serializers.CharField(source='student.student_id', read_only=True)
    student_name = serializers.SerializerMethodField()
    department = serializers.CharField(source='student.department', read_only=True)
    student_status = serializers.CharField(source='student.status', read_only=True)

    class Meta:
        model = ServiceRequest
        fields = '__all__'
        # Students may create requests but cannot target a different student.
        # Status/document fields are editable only by staff request managers.
        read_only_fields = [
            'id', 'student', 'date_requested',
        ]

    def get_extra_kwargs(self):
        extra_kwargs = super().get_extra_kwargs()
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        can_manage = bool(
            user
            and getattr(user, 'is_authenticated', False)
            and user.groups.filter(name__in=['Admin', 'HOD', 'Registrar']).exists()
        )
        if not can_manage:
            for field_name in ['status', 'document_url', 'uploaded_at', 'rejection_reason']:
                kwargs = extra_kwargs.setdefault(field_name, {})
                kwargs['read_only'] = True
        return extra_kwargs

    def validate(self, attrs):
        attrs = super().validate(attrs)
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        can_manage = bool(
            user
            and getattr(user, 'is_authenticated', False)
            and user.groups.filter(name__in=['Admin', 'HOD', 'Registrar']).exists()
        )
        status = attrs.get('status', getattr(self.instance, 'status', None))
        reason = attrs.get('rejection_reason', getattr(self.instance, 'rejection_reason', ''))
        if can_manage and status == 'REJECTED' and not str(reason or '').strip():
            raise serializers.ValidationError({
                'rejection_reason': 'A rejection reason is required.'
            })
        return attrs

    def get_student_name(self, obj) -> str:
        if obj.student and obj.student.user:
            return obj.student.user.get_full_name() or obj.student.student_id
        return ''



class AnnouncementSerializer(serializers.ModelSerializer):
    class Meta:
        model = Announcement
        fields = '__all__'
        # author_name / author_role / date_posted are stamped by the view from
        # request.user — clients MUST NOT set them (prevents impersonation).
        read_only_fields = ['id', 'author_name', 'author_role', 'date_posted']


# ─── Phase 1A: Migration — New Serializers ──────────────────────────────────


# ─── Phase 1A: Migration — New Serializers ──────────────────────────────────

class AppNotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = AppNotification
        fields = '__all__'
        read_only_fields = ['id', 'created_at']



# ─── SMS Log ─────────────────────────────────────────────────────────────────

class SmsLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = SmsLog
        fields = '__all__'
        read_only_fields = ['id', 'created_at']


# ─── Calendar Events ─────────────────────────────────────────────────────────


# ─── Calendar Events ─────────────────────────────────────────────────────────

class CalendarEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = CalendarEvent
        fields = '__all__'
        read_only_fields = ['id', 'executed', 'executed_at', 'created_at']


# ─── Job Run Log ─────────────────────────────────────────────────────────────

