"""
UniFlow SIS — Notifications domain serializers.
"""

from rest_framework import serializers
from api.models import *  # noqa: F403
from django.contrib.auth.models import User


class ServiceRequestSerializer(serializers.ModelSerializer):
    class Meta:
        model = ServiceRequest
        fields = '__all__'
        # student / status / date_requested / document_url / uploaded_at are
        # controlled by the server. Students may create requests but cannot
        # target a different student, and cannot self-promote a request to
        # READY or attach a document URL.
        read_only_fields = [
            'id', 'student', 'status', 'date_requested',
            'document_url', 'uploaded_at',
        ]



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

