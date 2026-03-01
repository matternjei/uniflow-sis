"""
UniFlow SIS — DRF Serializers.

One serializer per Django ORM model, mirroring the TypeScript interfaces
defined in the frontend's types.ts.
"""

from rest_framework import serializers
from django.contrib.auth.models import User

from .models import (
    StudentProfile,
    Course,
    CourseOffering,
    CourseRegistration,
    FeeItem,
    StudentBill,
    PaymentRecord,
    AcademicResult,
    ResitMount,
    ResitRegistration,
    ClinicalPosting,
    ClinicalAttendance,
    Department,
    Programme,
    ProgrammeCourse,
    CoursePrerequisite,
    ClinicalFacility,
    ClinicalAllocation,
    ClinicalSkillDefinition,
    ClinicalSkillLog,
    OsceStation,
    OsceScore,
    Hold,
    StudentBillItem,
    ClearanceRecord,
    ClearanceItem,
    GraduationRecord,
    NmcRecord,
    AuditLog,
    GpaSnapshot,
    ExamSlot,
    ClassSchedule,
    ServiceRequest,
    Announcement,
)


# ─── Auth ─────────────────────────────────────────────────────────────────────

class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'first_name', 'last_name']
        read_only_fields = ['id', 'username']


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
            'sponsor_type',
            'next_of_kin_name', 'next_of_kin_phone', 'next_of_kin_relation',
            # Parity fields (Firestore Student interface)
            'avatar_url', 'must_change_password',
        ]
        read_only_fields = ['id', 'firebase_uid', 'email', 'name']

    def get_name(self, obj) -> str:
        return obj.user.get_full_name() or obj.user.username


# ─── Courses ──────────────────────────────────────────────────────────────────

class CourseSerializer(serializers.ModelSerializer):
    class Meta:
        model = Course
        fields = ['id', 'code', 'title', 'credits', 'department', 'description']


class CourseOfferingSerializer(serializers.ModelSerializer):
    course_code = serializers.CharField(source='course.code', read_only=True)
    course_title = serializers.CharField(source='course.title', read_only=True)
    course_credits = serializers.IntegerField(source='course.credits', read_only=True)
    tutor_name = serializers.SerializerMethodField()

    class Meta:
        model = CourseOffering
        fields = [
            'id', 'course', 'course_code', 'course_title', 'course_credits',
            'tutor', 'tutor_name', 'semester', 'year', 'enrolled', 'capacity',
            'type', 'programme_id',
        ]

    def get_tutor_name(self, obj):
        if obj.tutor:
            return obj.tutor.get_full_name() or obj.tutor.username
        return None


class CourseRegistrationSerializer(serializers.ModelSerializer):
    offering_detail = CourseOfferingSerializer(source='offering', read_only=True)
    # semester_id accepted on write so the view can run the fee-cleared check.
    # It is NOT stored on this model; it's popped before save.
    semester_id = serializers.CharField(
        write_only=True,
        required=False,
        default='',
        help_text=(
            "Semester identifier used to look up the student's bill "
            "(e.g. '2024_2025_1'). If omitted, derived from the offering."
        ),
    )

    class Meta:
        model = CourseRegistration
        fields = [
            'id', 'student', 'offering', 'offering_detail',
            'registration_type', 'registered_at', 'semester_id',
        ]
        read_only_fields = ['id', 'registered_at']


# ─── Fees & Billing ───────────────────────────────────────────────────────────

class FeeItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = FeeItem
        fields = [
            'id', 'name', 'amount', 'semester_id',
            'description', 'is_active', 'created_at', 'created_by',
        ]
        read_only_fields = ['id', 'created_at']


class StudentBillSerializer(serializers.ModelSerializer):
    student_id_number = serializers.CharField(source='student.student_id', read_only=True)

    class Meta:
        model = StudentBill
        fields = [
            'id', 'student', 'student_id_number', 'semester_id',
            'total_amount', 'paid_amount', 'outstanding_amount',
            'status', 'due_date', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']


class PaymentRecordSerializer(serializers.ModelSerializer):
    student_id_number = serializers.CharField(source='student.student_id', read_only=True)

    class Meta:
        model = PaymentRecord
        fields = [
            'id', 'student', 'student_id_number', 'student_bill',
            'amount', 'reference', 'description', 'channel',
            'semester_id', 'timestamp', 'recorded_by',
        ]
        read_only_fields = ['id', 'timestamp']


# ─── Academic Results ─────────────────────────────────────────────────────────

class AcademicResultSerializer(serializers.ModelSerializer):
    student_id_number = serializers.CharField(source='student.student_id', read_only=True)
    is_fail = serializers.BooleanField(read_only=True)

    class Meta:
        model = AcademicResult
        fields = [
            'id', 'student', 'student_id_number', 'course_code',
            'quiz_score', 'midsem_score', 'exam_score',
            'quiz_max', 'midsem_max', 'exam_max',
            'score', 'grade', 'status', 'registration_type',
            'semester_id', 'mount_id',
            'is_ca_published', 'is_viewed', 'is_fail',
            # Approval-workflow parity fields (mirror Firestore three-tier flow)
            'submitted_at', 'submitted_by',
            'return_reason', 'returned_at', 'returned_by', 'returned_by_tier',
            'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at', 'is_fail']


# ─── Resit System ─────────────────────────────────────────────────────────────

class ResitMountSerializer(serializers.ModelSerializer):
    mounted_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ResitMount
        fields = [
            'id', 'course_code', 'course_title', 'semester_id',
            'original_mount_id', 'date', 'venue',
            'mounted_by', 'mounted_by_name', 'is_active', 'created_at',
        ]
        read_only_fields = ['id', 'created_at']

    def get_mounted_by_name(self, obj):
        if obj.mounted_by:
            return obj.mounted_by.get_full_name() or obj.mounted_by.username
        return None


class ResitRegistrationSerializer(serializers.ModelSerializer):
    resit_mount_detail = ResitMountSerializer(source='resit_mount', read_only=True)

    class Meta:
        model = ResitRegistration
        fields = [
            'id', 'student', 'resit_mount', 'resit_mount_detail',
            'original_result', 'registered_at',
        ]
        read_only_fields = ['id', 'registered_at']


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

class DepartmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Department
        fields = '__all__'


class ProgrammeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Programme
        fields = '__all__'


class ProgrammeCourseSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProgrammeCourse
        fields = '__all__'


class CoursePrerequisiteSerializer(serializers.ModelSerializer):
    class Meta:
        model = CoursePrerequisite
        fields = '__all__'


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


class HoldSerializer(serializers.ModelSerializer):
    class Meta:
        model = Hold
        fields = '__all__'
        read_only_fields = ['id']


class StudentBillItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = StudentBillItem
        fields = '__all__'
        read_only_fields = ['id', 'created_at']


class ClearanceRecordSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClearanceRecord
        fields = '__all__'
        read_only_fields = ['id']


class ClearanceItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClearanceItem
        fields = '__all__'
        read_only_fields = ['id']


class GraduationRecordSerializer(serializers.ModelSerializer):
    class Meta:
        model = GraduationRecord
        fields = '__all__'
        read_only_fields = ['id']


class NmcRecordSerializer(serializers.ModelSerializer):
    class Meta:
        model = NmcRecord
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'updated_at']


class AuditLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = AuditLog
        fields = '__all__'
        read_only_fields = ['id']


class GpaSnapshotSerializer(serializers.ModelSerializer):
    class Meta:
        model = GpaSnapshot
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
