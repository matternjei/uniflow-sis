"""
UniFlow SIS — Academics domain serializers.
"""

from rest_framework import serializers
from api.models import *  # noqa: F403
from api.models.academics import canonical_semester_label
from django.contrib.auth.models import User


# ─── Academic Sessions (P4 read, P2a admin-only create) ─────────────────────

class AcademicSessionSerializer(serializers.ModelSerializer):
    """Projection used by SessionSelect (read) and the Academic Years card
    (admin-only create). `start_year` and `label` are unique on the model, so
    DRF's auto-generated UniqueValidator returns clean 400 errors on dup."""

    class Meta:
        model = AcademicSession
        fields = [
            'id', 'start_year', 'label', 'resit_window_closed',
            'bypass_attendance_check',
        ]
        read_only_fields = ['id']


# ─── Semesters ───────────────────────────────────────────────────────────────

class SemesterSerializer(serializers.ModelSerializer):
    academic_session_label = serializers.CharField(source='academic_session.label', read_only=True)

    class Meta:
        model = Semester
        fields = [
            'id', 'academic_session', 'academic_session_label',
            'label', 'semester_type', 'sequence', 'semester_number',
            'parent_semester',
        ]
        extra_kwargs = {
            'label': {'required': False, 'allow_blank': True},
        }

    def validate(self, attrs):
        attrs = super().validate(attrs)
        semester_number = attrs.get('semester_number', getattr(self.instance, 'semester_number', 1))
        semester_type = attrs.get('semester_type', getattr(self.instance, 'semester_type', 'REGULAR'))
        attrs['label'] = canonical_semester_label(semester_number, semester_type)
        return attrs


# ─── Courses ──────────────────────────────────────────────────────────────────

class CourseSerializer(serializers.ModelSerializer):
    class Meta:
        model = Course
        fields = ['id', 'code', 'title', 'credits', 'department', 'description']



class CourseOfferingSerializer(serializers.ModelSerializer):
    course_code = serializers.CharField(source='course.code', read_only=True)
    course_title = serializers.CharField(source='course.title', read_only=True)
    course_credits = serializers.IntegerField(source='course.credits', read_only=True)
    course_department = serializers.CharField(source='course.department', read_only=True)
    tutor_name = serializers.SerializerMethodField()
    tutor_firebase_uid = serializers.SerializerMethodField()
    programme_name = serializers.SerializerMethodField()
    trail_count = serializers.SerializerMethodField()

    class Meta:
        model = CourseOffering
        fields = [
            'id', 'course', 'course_code', 'course_title', 'course_credits',
            'course_department',
            'tutor', 'tutor_name', 'tutor_firebase_uid',
            'semester', 'year', 'enrolled', 'capacity',
            'type', 'level', 'programme_id', 'programme_name',
            'is_registration_open', 'registration_deadline',
            'grading_type', 'semester_type', 'trail_count',
        ]
        extra_kwargs = {
            'programme_id': {'required': False, 'allow_blank': True},
        }
        validators = []

    def get_tutor_name(self, obj):
        if obj.tutor:
            return obj.tutor.get_full_name() or obj.tutor.username
        return None

    def get_tutor_firebase_uid(self, obj):
        if obj.tutor:
            return obj.tutor.username
        return None

    def get_trail_count(self, obj):
        if obj.semester_type != 'RESIT':
            return 0
        base_semester_id = obj.standard_semester_id
        original_offering = CourseOffering.objects.filter(
            course=obj.course,
            year=obj.year,
            semester=obj.semester,
            semester_type='REGULAR',
            level=obj.level,
            programme_id=obj.programme_id,
        ).first()
        if original_offering is None:
            return 0
        return ResitRegistration.objects.filter(
            resit_mount__course_code=obj.course.code,
            resit_mount__semester_id__in=[base_semester_id, f'{base_semester_id}_RESIT'],
            original_result__mount_id=str(original_offering.id),
        ).count()

    def get_programme_name(self, obj):
        raw_programme_id = str(obj.programme_id or '').strip()
        if raw_programme_id:
            programme = None
            if raw_programme_id.isdigit():
                programme = Programme.objects.filter(pk=int(raw_programme_id)).first()
            if programme is None:
                programme = Programme.objects.filter(legacy_firestore_id=raw_programme_id).first()
            if programme is None:
                programme = Programme.objects.filter(name__iexact=raw_programme_id).first()
            if programme is not None:
                return programme.name

        registered_programmes = (
            obj.registrations
            .exclude(student__program='')
            .values_list('student__program', flat=True)
        )
        programmes = sorted({name.strip() for name in registered_programmes if name and name.strip()})
        return programmes[0] if len(programmes) == 1 else None



class CourseRegistrationSerializer(serializers.ModelSerializer):
    offering_detail = CourseOfferingSerializer(source='offering', read_only=True)
    registration_status = serializers.SerializerMethodField()
    student_name = serializers.SerializerMethodField()
    student_id_number = serializers.CharField(source='student.student_id', read_only=True)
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
            'registration_type', 'registration_status',
            'student_name', 'student_id_number',
            'registered_at', 'semester_id',
        ]
        read_only_fields = ['id', 'registered_at']

    def get_registration_status(self, obj):
        """
        Dynamically determine the status of this registration based on fee clearance.
        - If 'PAID' in billing -> 'PAID'
        - Else -> 'REGISTERED'
        """
        semester_id = obj.offering.standard_semester_id
        
        # Fee clearance check (mirrors view logic)
        from api.models.finance import StudentBill, FeeItem
        if FeeItem.objects.filter(semester_id=semester_id, is_active=True).exists():
            bill = StudentBill.objects.filter(
                student=obj.student, semester_id=semester_id
            ).first()
            if bill and bill.status == 'PAID':
                return 'PAID'
            return 'REGISTERED' # Fallback for edge cases where record exists but bill status changed
        return 'REGISTERED'

    def get_student_name(self, obj):
        student = getattr(obj, 'student', None)
        if not student:
            return ''
        user = getattr(student, 'user', None)
        if user:
            return user.get_full_name() or user.username or student.student_id
        return student.student_id


# ─── Fees & Billing ───────────────────────────────────────────────────────────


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



class AcademicConfigSerializer(serializers.ModelSerializer):
    late_registration_enabled_by_name = serializers.SerializerMethodField()

    class Meta:
        model = AcademicConfig
        fields = '__all__'
        read_only_fields = ['id', 'updated_at', 'late_registration_enabled_at', 'late_registration_enabled_by']
        extra_kwargs = {
            'is_open': {'validators': []},
        }
        validators = []

    def get_late_registration_enabled_by_name(self, obj):
        user = getattr(obj, 'late_registration_enabled_by', None)
        if not user:
            return ''
        return user.get_full_name() or user.username


class RegistrationClearanceSerializer(serializers.ModelSerializer):
    student_id_number = serializers.CharField(source='student.student_id', read_only=True)
    student_name = serializers.SerializerMethodField()
    student_department = serializers.CharField(source='student.department', read_only=True)
    student_program = serializers.CharField(source='student.program', read_only=True)
    student_level = serializers.IntegerField(source='student.level', read_only=True)
    academic_year = serializers.CharField(source='academic_config.academic_year', read_only=True)
    semester = serializers.CharField(source='academic_config.semester', read_only=True)
    granted_by_name = serializers.SerializerMethodField()

    class Meta:
        model = RegistrationClearance
        fields = [
            'id', 'student', 'student_id_number', 'student_name',
            'student_department', 'student_program', 'student_level',
            'academic_config', 'academic_year', 'semester',
            'registration_type', 'status', 'reason',
            'granted_by', 'granted_by_name', 'created_at', 'updated_at',
        ]
        read_only_fields = [
            'id', 'student_id_number', 'student_name',
            'student_department', 'student_program', 'student_level',
            'academic_year', 'semester', 'granted_by', 'granted_by_name',
            'created_at', 'updated_at',
        ]
        validators = []

    def get_student_name(self, obj):
        user = getattr(obj.student, 'user', None)
        if not user:
            return obj.student.student_id
        return user.get_full_name() or user.username or obj.student.student_id

    def get_granted_by_name(self, obj):
        user = getattr(obj, 'granted_by', None)
        if not user:
            return ''
        return user.get_full_name() or user.username

    def validate_registration_type(self, value):
        value = (value or 'REGULAR').upper()
        if value not in {'REGULAR', 'TRAIL'}:
            raise serializers.ValidationError('registration_type must be REGULAR or TRAIL.')
        return value

    def validate_status(self, value):
        value = (value or '').upper()
        if value not in {'CLEARED', 'DENIED'}:
            raise serializers.ValidationError('status must be CLEARED or DENIED.')
        return value

    def create(self, validated_data):
        user = self.context.get('request').user if self.context.get('request') else None
        obj, _ = RegistrationClearance.objects.update_or_create(
            student=validated_data['student'],
            academic_config=validated_data['academic_config'],
            registration_type=validated_data.get('registration_type', 'REGULAR'),
            defaults={
                'status': validated_data['status'],
                'reason': validated_data.get('reason', ''),
                'granted_by': user if user and user.is_authenticated else None,
            },
        )
        return obj


class PromotionRuleConfigSerializer(serializers.ModelSerializer):
    programme_name = serializers.CharField(source='programme.name', read_only=True)
    academic_session_label = serializers.CharField(source='academic_session.label', read_only=True)
    updated_by_name = serializers.SerializerMethodField()

    class Meta:
        model = PromotionRuleConfig
        fields = [
            'id', 'scope', 'programme', 'programme_name',
            'academic_session', 'academic_session_label',
            'cgpa_withdrawal', 'cgpa_repeat', 'cgpa_promotion', 'cgpa_graduation',
            'failed_courses_repeat', 'failed_courses_withdrawal',
            'carry_forward_limit', 'attendance_days_limit',
            'created_at', 'updated_at', 'updated_by', 'updated_by_name',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at', 'updated_by', 'updated_by_name']
        validators = []

    def get_updated_by_name(self, obj):
        if not obj.updated_by:
            return ''
        return obj.updated_by.get_full_name() or obj.updated_by.username

    def validate(self, attrs):
        instance = self.instance or PromotionRuleConfig()
        for field, value in attrs.items():
            setattr(instance, field, value)
        try:
            instance.clean()
        except Exception as exc:
            if hasattr(exc, 'message_dict'):
                raise serializers.ValidationError(exc.message_dict)
            raise serializers.ValidationError(str(exc))

        scope = attrs.get('scope', getattr(instance, 'scope', None))
        programme = attrs.get('programme', getattr(instance, 'programme', None))
        academic_session = attrs.get('academic_session', getattr(instance, 'academic_session', None))
        qs = PromotionRuleConfig.objects.all()
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if scope == PromotionRuleConfig.SCOPE_SYSTEM:
            duplicate = qs.filter(scope=scope).exists()
        elif scope == PromotionRuleConfig.SCOPE_PROGRAMME:
            duplicate = qs.filter(scope=scope, programme=programme).exists()
        elif scope == PromotionRuleConfig.SCOPE_SESSION:
            duplicate = qs.filter(
                scope=scope,
                programme=programme,
                academic_session=academic_session,
            ).exists()
        else:
            duplicate = False
        if duplicate:
            raise serializers.ValidationError('A promotion-rule config already exists for this scope.')
        return attrs


class BulkMountOfferingsSerializer(serializers.Serializer):
    # Item validation belongs to the same upsert path as single POST, including
    # partial updates of existing mounts. Do not prevalidate as a full create.
    offerings = serializers.ListField(child=serializers.DictField(), allow_empty=False, max_length=500)


class MountMetaSerializer(serializers.Serializer):
    is_update = serializers.BooleanField()
    previous_tutor_id = serializers.IntegerField(allow_null=True)


class BulkMountResultSerializer(CourseOfferingSerializer):
    mount_meta = MountMetaSerializer(read_only=True)

    class Meta(CourseOfferingSerializer.Meta):
        fields = [*CourseOfferingSerializer.Meta.fields, 'mount_meta']


class BulkRegistrationSerializer(serializers.Serializer):
    ids = serializers.ListField(child=serializers.IntegerField(min_value=1), allow_empty=False, max_length=500)
    is_registration_open = serializers.BooleanField()
    registration_deadline = serializers.DateTimeField(allow_null=True, required=False, default=None)

    def to_internal_value(self, data):
        unknown = set(data) - set(self.fields)
        if unknown:
            raise serializers.ValidationError({key: 'Unknown field.' for key in sorted(unknown)})
        return super().to_internal_value(data)


class ExamRegisterCourseSerializer(serializers.Serializer):
    code = serializers.CharField()
    title = serializers.CharField()


class ExamRegisterHeldStudentSerializer(serializers.Serializer):
    student_id = serializers.CharField()
    student_name = serializers.CharField()
    hold_type = serializers.CharField()


class ExamRegisterSummarySerializer(serializers.Serializer):
    students = serializers.IntegerField()
    courses = serializers.IntegerField()
    held_off = serializers.IntegerField()


class ExamRegisterResponseSerializer(serializers.Serializer):
    academic_year = serializers.CharField()
    semester = serializers.CharField()
    department = serializers.CharField(allow_blank=True)
    courses = ExamRegisterCourseSerializer(many=True)
    students = serializers.ListField(child=serializers.DictField())
    held_off = ExamRegisterHeldStudentSerializer(many=True)
    summary = ExamRegisterSummarySerializer()
