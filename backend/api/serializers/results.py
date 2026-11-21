"""
UniFlow SIS — Results domain serializers.
"""

from rest_framework import serializers
from api.models import *  # noqa: F403
from django.contrib.auth.models import User
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema_field


# ─── Academic Results ─────────────────────────────────────────────────────────

class AcademicResultSerializer(serializers.ModelSerializer):
    student_id_number = serializers.CharField(source='student.student_id', read_only=True)
    student_name = serializers.SerializerMethodField()
    course_department = serializers.SerializerMethodField()
    is_fail = serializers.BooleanField(read_only=True)
    weighted_quiz_score = serializers.SerializerMethodField()
    weighted_midsem_score = serializers.SerializerMethodField()
    exam_score = serializers.FloatField(allow_null=True, required=False)

    class Meta:
        model = AcademicResult
        fields = [
            'id', 'student', 'student_id_number', 'student_name', 'course_code',
            'course_department',
            'quiz_score', 'midsem_score', 'exam_score',
            'quiz_max', 'midsem_max', 'exam_max',
            'score', 'grade', 'historical_course_title', 'historical_credit_hours',
            'historical_total_score_only', 'status', 'registration_type',
            'semester_id', 'mount_id', 'attempt_number', 'is_active_for_gpa',
            'is_carried_forward',
            'weighted_quiz_score', 'weighted_midsem_score',
            'is_ca_published', 'is_viewed', 'is_fail',
            # Approval-workflow parity fields (mirror Firestore three-tier flow)
            'submitted_at', 'published_at', 'submitted_by',
            'return_reason', 'returned_at', 'returned_by', 'returned_by_tier',
            'created_at', 'updated_at',
        ]
        # is_ca_published is server-derived from the status transition
        # (see AcademicResultViewSet.bulk_upload + dept_return). Blocking it
        # at the serializer prevents PATCH/PUT from bypassing that rule.
        read_only_fields = ['id', 'created_at', 'updated_at', 'is_fail', 'is_ca_published', 'status']

    def get_student_name(self, obj) -> str:
        if obj.student and obj.student.user:
            return obj.student.user.get_full_name() or obj.student.user.username
        return ''

    def get_course_department(self, obj) -> str:
        course = Course.objects.filter(code=obj.course_code).first()
        return (course.department or '') if course else ''

    def get_weighted_quiz_score(self, obj):
        if obj.quiz_score is None:
            return None
        max_score = float(obj.quiz_max or 100.0)
        return round((float(obj.quiz_score) / max_score) * 15.0, 2)

    def get_weighted_midsem_score(self, obj):
        if obj.midsem_score is None:
            return None
        max_score = float(obj.midsem_max or 100.0)
        return round((float(obj.midsem_score) / max_score) * 25.0, 2)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.exam_score is None and not instance.historical_total_score_only:
            data['score'] = None
            data['grade'] = None
            data['is_fail'] = False

        # Hide exam-weighted fields from students until the result is published.
        # Positive "is student" check via linked StudentProfile — avoids the
        # fragility of a negative staff-group check that would silently leak
        # to any future role we forget to add.
        request = self.context.get('request')
        if request is not None:
            from api.views.permissions import _student_profile_for_user
            user = request.user
            is_student_owner = _student_profile_for_user(user) is not None
            is_tutor_only = (
                user.is_authenticated
                and user.groups.filter(name='Tutor').exists()
                and not user.groups.filter(name__in=['Admin', 'HOD', 'Principal', 'Registrar']).exists()
            )
            if is_tutor_only or (instance.status != 'PUBLISHED' and is_student_owner):
                data['exam_score'] = None
                data['score'] = None
                data['grade'] = None
                data['is_fail'] = False
        return data


# ─── Resit System ─────────────────────────────────────────────────────────────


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
    student_name = serializers.SerializerMethodField()
    student_id_number = serializers.CharField(source='student.student_id', read_only=True)
    original_course_code = serializers.CharField(source='original_result.course_code', read_only=True)
    original_score = serializers.FloatField(source='original_result.score', read_only=True)
    original_grade = serializers.CharField(source='original_result.grade', read_only=True)
    original_status = serializers.CharField(source='original_result.status', read_only=True)
    original_mount_id = serializers.CharField(source='original_result.mount_id', read_only=True)
    original_semester_id = serializers.CharField(source='original_result.semester_id', read_only=True)

    class Meta:
        model = ResitRegistration
        fields = [
            'id', 'student', 'resit_mount', 'resit_mount_detail',
            'original_result', 'registered_at',
            'student_name', 'student_id_number',
            'original_course_code', 'original_score', 'original_grade',
            'original_status', 'original_mount_id', 'original_semester_id',
        ]
        read_only_fields = ['id', 'registered_at']

    def get_student_name(self, obj):
        if obj.student and obj.student.user:
            return obj.student.user.get_full_name() or obj.student.user.username
        return obj.student.student_id if obj.student else ''


# ─── Clinical ─────────────────────────────────────────────────────────────────


class GpaSnapshotSerializer(serializers.ModelSerializer):
    class Meta:
        model = GpaSnapshot
        fields = '__all__'
        read_only_fields = ['id']



class AssessmentConfigSerializer(serializers.ModelSerializer):
    # Field names stay snake_case. The frontend's apiFetch wrapper converts
    # camelCase → snake_case on outgoing bodies and snake_case → camelCase on
    # incoming responses, so `isActive` on the client round-trips correctly
    # against `is_active` on the wire. Aliasing the field here (e.g. declaring
    # `isActive`) would be silently dropped on PATCH because the wrapper would
    # still send `is_active`, which the serializer wouldn't recognize — that
    # was the cause of the "HOD gate won't turn off" bug.
    class Meta:
        model = AssessmentConfig
        fields = ['id', 'is_active', 'semester', 'questions', 'updated_at', 'updated_by']
        read_only_fields = ['id', 'updated_at']



class TutorAssessmentSerializer(serializers.ModelSerializer):
    student = serializers.PrimaryKeyRelatedField(
        queryset=StudentProfile.objects.all(),
        required=False,
    )
    student_id_number = serializers.CharField(source='student.student_id', read_only=True)

    class Meta:
        model = TutorAssessment
        fields = '__all__'
        read_only_fields = ['id', 'timestamp']
        validators = []
        extra_kwargs = {
            'student': {'required': False},
        }


class AnonymousTutorAssessmentSerializer(serializers.Serializer):
    course_id = serializers.CharField(read_only=True)
    tutor_id = serializers.CharField(read_only=True)
    semester = serializers.CharField(read_only=True)
    year = serializers.IntegerField(read_only=True)
    responses = serializers.JSONField(read_only=True)
    question_comments = serializers.JSONField(read_only=True)
    comments = serializers.CharField(read_only=True)
    timestamp = serializers.SerializerMethodField()

    @extend_schema_field(OpenApiTypes.DATE)
    def get_timestamp(self, obj):
        return timezone.localdate(obj.timestamp).isoformat()


class IdentifiedTutorAssessmentPageSerializer(serializers.Serializer):
    """Schema for the unchanged Admin/student paginated representation."""
    count = serializers.IntegerField()
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    results = TutorAssessmentSerializer(many=True)



class AssessmentComponentSerializer(serializers.ModelSerializer):
    class Meta:
        model = AssessmentComponent
        fields = '__all__'
        read_only_fields = ['id']


