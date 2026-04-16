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
        read_only_fields = ['id']



class AnnouncementSerializer(serializers.ModelSerializer):
    class Meta:
        model = Announcement
        fields = '__all__'
        read_only_fields = ['id']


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

