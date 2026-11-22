"""Multipart historical-import action contract."""
from rest_framework import serializers
from drf_spectacular.utils import extend_schema_field
from drf_spectacular.types import OpenApiTypes


@extend_schema_field(OpenApiTypes.BINARY)
class HistoricalCSVField(serializers.FileField):
    pass


class HistoricalImportRequestSerializer(serializers.Serializer):
    file = HistoricalCSVField()
    mode = serializers.ChoiceField(
        choices=['CURRENT_STUDENT', 'ALUMNI_WITH_SCORES', 'ALUMNI_SERVICE_ONLY'],
        required=False, default='CURRENT_STUDENT',
    )


class HistoricalImportErrorSerializer(serializers.Serializer):
    row = serializers.IntegerField(allow_null=True)
    message = serializers.CharField()


class HistoricalImportSummarySerializer(serializers.Serializer):
    total_rows = serializers.IntegerField()
    valid_rows = serializers.IntegerField()
    rejected_rows = serializers.IntegerField()
    affected_students = serializers.IntegerField()
    affected_academic_years = serializers.ListField(child=serializers.CharField())
    duplicates_found = serializers.IntegerField()
    errors = HistoricalImportErrorSerializer(many=True)


class HistoricalImportResponseSerializer(serializers.Serializer):
    mode = serializers.CharField()
    created = serializers.IntegerField()
    skipped = serializers.IntegerField()
    inactive_attempts = serializers.IntegerField()
    offerings_created = serializers.IntegerField()
    registrations_created = serializers.IntegerField()
    registrations_skipped = serializers.IntegerField()
    profiles_created = serializers.IntegerField()
    students_created = serializers.IntegerField()
    errors = HistoricalImportErrorSerializer(many=True)
    validation_summary = HistoricalImportSummarySerializer()
