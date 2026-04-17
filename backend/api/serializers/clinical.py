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

    def validate(self, attrs):
        """
        The target student must actually be allocated to the target posting.
        Previously any staff could forge attendance by tampering with posting
        and student IDs in the request body. (Codex adversarial finding:
        critical — fixed.)
        """
        posting = attrs.get('posting') or getattr(self.instance, 'posting', None)
        student = attrs.get('student') or getattr(self.instance, 'student', None)
        if posting and student:
            has_allocation = ClinicalAllocation.objects.filter(
                posting=posting, student=student,
            ).exclude(status='WITHDRAWN').exists()
            if not has_allocation:
                raise serializers.ValidationError(
                    "Student is not allocated to this clinical posting. "
                    "Create a ClinicalAllocation before recording attendance."
                )
        return attrs

    def update(self, instance, validated_data):
        # Posting + student linkage is server-owned state. Blocking mutation
        # here prevents a staff account from silently re-attributing an
        # attendance row to a different student/posting after the fact.
        immutable = {'posting', 'student', 'date'}
        changed = [f for f in immutable if f in validated_data and getattr(instance, f) != validated_data[f]]
        if changed:
            raise serializers.ValidationError(
                {f: "This field is immutable after the attendance row is created." for f in changed}
            )
        return super().update(instance, validated_data)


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
        # max_score is derived from the linked OsceStation — never accept it
        # from the caller. (Codex adversarial finding: critical — fixed.)
        read_only_fields = ['id', 'created_at', 'max_score']

    def validate(self, attrs):
        station = attrs.get('station') or getattr(self.instance, 'station', None)
        score = attrs.get('score', getattr(self.instance, 'score', None))
        if station is not None and score is not None:
            if score < 0 or score > station.max_score:
                raise serializers.ValidationError(
                    {'score': f"Score must be between 0 and {station.max_score} "
                              f"(inclusive) for station '{station.name}'."}
                )
        return attrs

    def create(self, validated_data):
        # Pin max_score to the station at creation.
        validated_data['max_score'] = validated_data['station'].max_score
        return super().create(validated_data)

    def update(self, instance, validated_data):
        # student/station are immutable. Corrections go through delete+recreate,
        # preserving the (student, station) uniqueness invariant.
        immutable = {'student', 'station'}
        changed = [f for f in immutable if f in validated_data and getattr(instance, f) != validated_data[f]]
        if changed:
            raise serializers.ValidationError(
                {f: "This field is immutable once the OSCE score is recorded." for f in changed}
            )
        return super().update(instance, validated_data)


