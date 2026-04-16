"""
UniFlow SIS — Students domain serializers.
"""

from rest_framework import serializers
from api.models import *  # noqa: F403
from django.contrib.auth.models import User


# ─── Students ─────────────────────────────────────────────────────────────────

class StudentProfileSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source='user.email', read_only=True)
    name = serializers.SerializerMethodField()

    class Meta:
        model = StudentProfile
        fields = [
            'id', 'firebase_uid', 'student_id', 'email', 'name',
            'level', 'gpa', 'cgpa', 'credits_earned',
            'status', 'academic_standing',
            'attendance_days_missed', 'failed_courses_count',
            'is_deferred', 'repeat_count',
            'department', 'program', 'admission_year',
            'date_of_birth', 'sex', 'address',
            'admission_number', 'national_id', 'nmc_index_number',
            'sponsor_type', 'phone',
            'next_of_kin_name', 'next_of_kin_phone', 'next_of_kin_relation',
            # Parity fields (Firestore Student interface)
            'avatar_url', 'must_change_password',
        ]
        read_only_fields = ['id', 'firebase_uid', 'email', 'name']

    def get_name(self, obj) -> str:
        return obj.user.get_full_name() or obj.user.username


# ─── Courses ──────────────────────────────────────────────────────────────────


# ─── Onboarding ──────────────────────────────────────────────────────────────

class OnboardingChecklistSerializer(serializers.ModelSerializer):
    student_id = serializers.CharField(source='student.student_id', read_only=True)
    student_name = serializers.SerializerMethodField()

    class Meta:
        model = OnboardingChecklist
        fields = [
            'id', 'student', 'student_id', 'student_name',
            'password_changed', 'profile_verified',
            'documents_uploaded', 'enrollment_confirmed',
            'completed_at', 'created_at',
        ]
        read_only_fields = ['id', 'student_id', 'student_name', 'completed_at', 'created_at']

    def get_student_name(self, obj) -> str:
        return obj.student.user.get_full_name() or obj.student.student_id


# ─── Guardian Portal ─────────────────────────────────────────────────────────


# ─── Guardian Portal ─────────────────────────────────────────────────────────

class GuardianProfileSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    email = serializers.EmailField(source='user.email', read_only=True)
    ward_ids = serializers.PrimaryKeyRelatedField(
        source='wards', many=True,
        queryset=StudentProfile.objects.all(),
        required=False,
    )

    class Meta:
        model = GuardianProfile
        fields = [
            'id', 'firebase_uid', 'name', 'email', 'phone',
            'relationship', 'ward_ids',
        ]
        read_only_fields = ['id', 'firebase_uid', 'name', 'email']

    def get_name(self, obj) -> str:
        return obj.user.get_full_name() or obj.user.username


# ─── Hostel / Accommodation ──────────────────────────────────────────────────

