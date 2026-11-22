"""
UniFlow SIS — System domain serializers.
"""

from rest_framework import serializers
from api.models import *  # noqa: F403
from django.contrib.auth.models import User
from django.conf import settings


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
    tutor_name = serializers.SerializerMethodField()

    def get_tutor_name(self, obj) -> str:
        return (obj.tutor.get_full_name() or obj.tutor.username) if obj.tutor else ''

    def create(self, validated_data):
        course = validated_data['course']
        validated_data.update(course_code=course.code, course_title=course.title)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        course = validated_data.get('course', instance.course)
        validated_data.update(course_code=course.code, course_title=course.title)
        return super().update(instance, validated_data)

    class Meta:
        model = ClassSchedule
        fields = '__all__'
        read_only_fields = ['id', 'course_code', 'course_title', 'tutor_name']



class SystemFeatureFlagSerializer(serializers.ModelSerializer):
    class Meta:
        model = SystemFeatureFlag
        fields = '__all__'
        read_only_fields = ['id', 'updated_at']


class InstitutionSettingsSerializer(serializers.ModelSerializer):
    short_name = serializers.SerializerMethodField()
    display_name = serializers.SerializerMethodField()
    signoff_name = serializers.SerializerMethodField()
    footer_name = serializers.SerializerMethodField()
    subtitle = serializers.SerializerMethodField()
    account_email_domain = serializers.SerializerMethodField()

    def get_short_name(self, obj) -> str: return settings.SCHOOL['SHORT_NAME']
    def get_display_name(self, obj) -> str: return settings.SCHOOL['DISPLAY_NAME']
    def get_signoff_name(self, obj) -> str: return settings.SCHOOL['SIGNOFF_NAME']
    def get_footer_name(self, obj) -> str: return settings.SCHOOL['FOOTER_NAME']
    def get_subtitle(self, obj) -> str: return settings.SCHOOL['SUBTITLE']
    def get_account_email_domain(self, obj) -> str: return settings.SCHOOL['ACCOUNT_EMAIL_DOMAIN']

    class Meta:
        model = InstitutionSettings
        fields = [
            'id', 'name', 'address', 'contact', 'website', 'email',
            'head_of_institution', 'updated_at',
            'short_name', 'display_name', 'signoff_name', 'footer_name', 'subtitle', 'account_email_domain',
        ]
        read_only_fields = ['id', 'updated_at']



class RequestTypeConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = RequestTypeConfig
        fields = '__all__'
        read_only_fields = ['id', 'created_at']



class AttendanceRecordSerializer(serializers.ModelSerializer):
    student_id_number = serializers.CharField(source='student.student_id', read_only=True)
    student_name = serializers.SerializerMethodField()
    course_code = serializers.CharField(source='offering.course.code', read_only=True)
    course_title = serializers.CharField(source='offering.course.title', read_only=True)
    effective_status = serializers.SerializerMethodField()

    class Meta:
        model = AttendanceRecord
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'recorded_by', 'marked_at', 'ip_address']

    def get_effective_status(self, obj):
        correction = obj.corrections.filter(status='APPROVED').order_by('-approved_at', '-id').first()
        return correction.new_status if correction else obj.status

    def get_student_name(self, obj):
        user = getattr(obj.student, 'user', None)
        if not user:
            return ''
        return user.get_full_name() or user.username


class AttendanceCorrectionSerializer(serializers.ModelSerializer):
    student_id_number = serializers.CharField(source='original_attendance.student.student_id', read_only=True)
    student_name = serializers.SerializerMethodField()
    course_code = serializers.CharField(source='original_attendance.offering.course.code', read_only=True)
    course_title = serializers.CharField(source='original_attendance.offering.course.title', read_only=True)
    original_status = serializers.CharField(source='original_attendance.status', read_only=True)
    requested_by_name = serializers.SerializerMethodField()
    approved_by_name = serializers.SerializerMethodField()

    class Meta:
        model = AttendanceCorrection
        fields = '__all__'
        read_only_fields = ['id', 'requested_by', 'approved_by', 'status', 'requested_at', 'approved_at']

    def get_requested_by_name(self, obj):
        if not obj.requested_by:
            return ''
        return obj.requested_by.get_full_name() or obj.requested_by.username

    def get_approved_by_name(self, obj):
        if not obj.approved_by:
            return ''
        return obj.approved_by.get_full_name() or obj.approved_by.username

    def get_student_name(self, obj):
        student = getattr(obj.original_attendance, 'student', None)
        user = getattr(student, 'user', None)
        if not user:
            return ''
        return user.get_full_name() or user.username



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

    def validate(self, attrs):
        role = (attrs.get('role', getattr(self.instance, 'role', '')) or '').upper()
        department_name = (attrs.get('department', getattr(self.instance, 'department', '')) or '').strip()
        if role == 'HOD':
            if not department_name:
                raise serializers.ValidationError({'department': 'A HOD must be assigned to a department.'})
            department = Department.objects.filter(name__iexact=department_name).first()
            if department is None:
                raise serializers.ValidationError({'department': 'Select an existing department for the HOD.'})
            current_user_id = getattr(getattr(self.instance, 'user', None), 'id', None)
            if department.hod_id and department.hod_id != current_user_id:
                raise serializers.ValidationError({'department': f'{department.name} already has an HOD.'})
        return attrs

    def update(self, instance, validated_data):
        previous_user = instance.user
        profile = super().update(instance, validated_data)
        role = (profile.role or '').upper()
        department_name = (profile.department or '').strip()
        Department.objects.filter(hod=previous_user).exclude(name__iexact=department_name).update(hod=None)
        if role == 'HOD' and department_name:
            department = Department.objects.filter(name__iexact=department_name).first()
            if department is not None and department.hod_id in (None, profile.user_id):
                department.hod = profile.user
                department.save(update_fields=['hod'])
        elif role != 'HOD':
            Department.objects.filter(hod=profile.user).update(hod=None)
        return profile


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
