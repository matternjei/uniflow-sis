"""
UniFlow SIS — Governance domain serializers.
"""

from rest_framework import serializers
from api.models import *  # noqa: F403
from django.contrib.auth.models import User


class HoldSerializer(serializers.ModelSerializer):
    class Meta:
        model = Hold
        fields = '__all__'
        read_only_fields = ['id']



class ClearanceItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClearanceItem
        fields = '__all__'
        read_only_fields = ['id']



class ClearanceRecordSerializer(serializers.ModelSerializer):
    items = ClearanceItemSerializer(many=True, read_only=True)
    student_id = serializers.CharField(source='student.student_id', read_only=True)

    class Meta:
        model = ClearanceRecord
        fields = '__all__'
        read_only_fields = ['id', 'items', 'student_id']



class GraduationRecordSerializer(serializers.ModelSerializer):
    student_id = serializers.CharField(source='student.student_id', read_only=True)

    class Meta:
        model = GraduationRecord
        fields = '__all__'
        read_only_fields = ['id', 'student_id']



class NmcRecordSerializer(serializers.ModelSerializer):
    class Meta:
        model = NmcRecord
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']


class PrivacyConsentSerializer(serializers.ModelSerializer):
    class Meta:
        model = PrivacyConsent
        fields = '__all__'
        read_only_fields = ['id', 'granted_at']


class DataExportRequestSerializer(serializers.ModelSerializer):
    class Meta:
        model = DataExportRequest
        fields = '__all__'
        read_only_fields = ['id', 'requested_at', 'completed_at', 'expires_at', 'file_path', 'download_count']


