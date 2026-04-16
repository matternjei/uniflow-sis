"""
UniFlow SIS — Finance domain serializers.
"""

from rest_framework import serializers
from api.models import *  # noqa: F403
from django.contrib.auth.models import User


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


class StudentBillItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = StudentBillItem
        fields = '__all__'
        read_only_fields = ['id', 'created_at']


