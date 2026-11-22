"""Account administration action contracts."""
from rest_framework import serializers

class BulkAccountRequestSerializer(serializers.Serializer):
    users = serializers.ListField(child=serializers.DictField(), required=False)
    students = serializers.ListField(child=serializers.DictField(), required=False)
    staff = serializers.ListField(child=serializers.DictField(), required=False)
    dry_run = serializers.BooleanField(required=False, default=False)

class AccountRowResultSerializer(serializers.Serializer):
    row = serializers.IntegerField()
    input_id = serializers.CharField(allow_blank=True)
    status = serializers.ChoiceField(choices=['accepted', 'created', 'skipped'])
    reason = serializers.CharField(allow_blank=True)
    profile_pk = serializers.IntegerField(allow_null=True)
    firebase_uid = serializers.CharField(allow_blank=True)

class AccountSkippedSerializer(serializers.Serializer):
    student_id = serializers.CharField(required=False)
    id = serializers.CharField(allow_blank=True)
    row = serializers.IntegerField()
    reason = serializers.CharField()

class BulkAccountResponseSerializer(serializers.Serializer):
    created = serializers.IntegerField()
    results = AccountRowResultSerializer(many=True)
    skipped = AccountSkippedSerializer(many=True)
    accepted = serializers.ListField(child=serializers.CharField())

class DeleteAccountResponseSerializer(serializers.Serializer):
    deleted = serializers.BooleanField()
    auth_account_removed = serializers.BooleanField()
    account_deactivated = serializers.BooleanField(required=False)
    firebase_uid = serializers.CharField()
    reason = serializers.ChoiceField(choices=['login_kept_shared_profile', 'auth_delete_failed', 'no_login_found'], required=False)
