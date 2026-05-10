"""
UniFlow SIS — System domain serializers.
"""

from rest_framework import serializers
from api.models import *  # noqa: F403
from django.contrib.auth.models import User


# ─── Auth ─────────────────────────────────────────────────────────────────────

class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'first_name', 'last_name']
        read_only_fields = ['id', 'username']


# ─── Students ─────────────────────────────────────────────────────────────────


class AuditLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = AuditLog
        fields = '__all__'
        read_only_fields = ['id']



class ExamSlotSerializer(serializers.ModelSerializer):
    class Meta:
        model = ExamSlot
        fields = '__all__'
        read_only_fields = ['id', 'created_at']



class ClassScheduleSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClassSchedule
        fields = '__all__'
        read_only_fields = ['id']



class SystemFeatureFlagSerializer(serializers.ModelSerializer):
    class Meta:
        model = SystemFeatureFlag
        fields = '__all__'
        read_only_fields = ['id', 'updated_at']


class InstitutionSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = InstitutionSettings
        fields = [
            'id', 'name', 'address', 'contact', 'website', 'email',
            'head_of_institution', 'updated_at',
        ]
        read_only_fields = ['id', 'updated_at']



class RequestTypeConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = RequestTypeConfig
        fields = '__all__'
        read_only_fields = ['id', 'created_at']



class AttendanceRecordSerializer(serializers.ModelSerializer):
    student_id_number = serializers.CharField(source='student.student_id', read_only=True)

    class Meta:
        model = AttendanceRecord
        fields = '__all__'
        read_only_fields = ['id', 'created_at']



class UserAuthMapSerializer(serializers.ModelSerializer):
    class Meta:
        model = UserAuthMap
        fields = '__all__'
        read_only_fields = ['id', 'created_at']



class StaffProfileSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source='user.email', read_only=True)
    name = serializers.SerializerMethodField()
    user_id = serializers.IntegerField(source='user.id', read_only=True)

    class Meta:
        model = StaffProfile
        fields = [
            'id', 'user_id', 'firebase_uid', 'role', 'email', 'name',
            'department', 'program', 'sex', 'avatar_url', 'must_change_password',
        ]
        read_only_fields = ['id', 'user_id', 'firebase_uid', 'email', 'name']

    def get_name(self, obj) -> str:
        return obj.user.get_full_name() or obj.user.username


# ─── Early Warning ───────────────────────────────────────────────────────────


# ─── Early Warning ───────────────────────────────────────────────────────────

class EarlyWarningConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = EarlyWarningConfig
        fields = '__all__'



class EarlyWarningInterventionSerializer(serializers.ModelSerializer):
    class Meta:
        model = EarlyWarningIntervention
        fields = '__all__'


# ─── Onboarding ──────────────────────────────────────────────────────────────


# ─── Hostel / Accommodation ──────────────────────────────────────────────────

class HostelSerializer(serializers.ModelSerializer):
    occupancy = serializers.SerializerMethodField()

    class Meta:
        model = Hostel
        fields = ['id', 'name', 'code', 'gender', 'capacity', 'address', 'is_active', 'occupancy']

    def get_occupancy(self, obj) -> int:
        return RoomAllocation.objects.filter(
            room__hostel=obj, status='ACTIVE'
        ).count()



class RoomSerializer(serializers.ModelSerializer):
    hostel_name = serializers.CharField(source='hostel.name', read_only=True)
    current_occupants = serializers.SerializerMethodField()

    class Meta:
        model = Room
        fields = [
            'id', 'hostel', 'hostel_name', 'room_number', 'floor',
            'capacity', 'room_type', 'is_available', 'current_occupants',
        ]

    def get_current_occupants(self, obj) -> int:
        return obj.allocations.filter(status='ACTIVE').count()



class RoomAllocationSerializer(serializers.ModelSerializer):
    student_id = serializers.CharField(source='student.student_id', read_only=True)
    student_name = serializers.SerializerMethodField()
    room_number = serializers.CharField(source='room.room_number', read_only=True)
    hostel_name = serializers.CharField(source='room.hostel.name', read_only=True)

    class Meta:
        model = RoomAllocation
        fields = [
            'id', 'student', 'student_id', 'student_name',
            'room', 'room_number', 'hostel_name',
            'semester_id', 'check_in_date', 'check_out_date',
            'status', 'created_at',
        ]
        read_only_fields = ['id', 'student_id', 'student_name', 'room_number', 'hostel_name', 'created_at']

    def get_student_name(self, obj) -> str:
        return obj.student.user.get_full_name() or obj.student.student_id


# ─── SMS Log ─────────────────────────────────────────────────────────────────


# ─── Job Run Log ─────────────────────────────────────────────────────────────

class JobRunLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = JobRunLog
        fields = '__all__'
        read_only_fields = ['id', 'started_at']
