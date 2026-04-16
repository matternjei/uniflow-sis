"""
UniFlow SIS — Clinical domain serializers.
"""

from rest_framework import serializers
from api.models import *  # noqa: F403
from django.contrib.auth.models import User


# ─── Clinical ─────────────────────────────────────────────────────────────────

class ClinicalPostingSerializer(serializers.ModelSerializer):
    supervisor_full_name = serializers.SerializerMethodField()

    class Meta:
        model = ClinicalPosting
        fields = [
            'id', 'cohort_label', 'hospital_name', 'ward_name', 'ward_location',
            'supervisor_name', 'supervisor', 'supervisor_full_name',
            'start_date', 'end_date', 'status', 'programme_id', 'notes',
            'created_by', 'created_at',
        ]
        read_only_fields = ['id', 'created_at']

    def get_supervisor_full_name(self, obj):
        if obj.supervisor:
            return obj.supervisor.get_full_name() or obj.supervisor.username
        return obj.supervisor_name



class ClinicalAttendanceSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClinicalAttendance
        fields = [
            'id', 'posting', 'student', 'date', 'status',
            'recorded_by', 'notes', 'created_at',
        ]
        read_only_fields = ['id', 'created_at']


# ─── Phase 2–7 New Serializers ───────────────────────────────────────────────


class ClinicalFacilitySerializer(serializers.ModelSerializer):
    class Meta:
        model = ClinicalFacility
        fields = '__all__'
        read_only_fields = ['id', 'created_at']



class ClinicalAllocationSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClinicalAllocation
        fields = '__all__'
        read_only_fields = ['id']



class ClinicalSkillDefinitionSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClinicalSkillDefinition
        fields = '__all__'
        read_only_fields = ['id', 'created_at']



class ClinicalSkillLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClinicalSkillLog
        fields = '__all__'
        read_only_fields = ['id', 'created_at']



class OsceStationSerializer(serializers.ModelSerializer):
    class Meta:
        model = OsceStation
        fields = '__all__'
        read_only_fields = ['id', 'created_at']



class OsceScoreSerializer(serializers.ModelSerializer):
    class Meta:
        model = OsceScore
        fields = '__all__'
        read_only_fields = ['id', 'created_at']


