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

    def validate_amount(self, value):
        """Reject zero or negative fee amounts — they bypass the fee gate via
        StudentBill.outstanding_amount <= 0 ⇒ status='PAID'."""
        if value is None or value <= 0:
            raise serializers.ValidationError(
                "Fee amount must be greater than 0."
            )
        return value



class StudentBillSerializer(serializers.ModelSerializer):
    student_id_number = serializers.CharField(source='student.student_id', read_only=True)

    class Meta:
        model = StudentBill
        fields = [
            'id', 'student', 'student_id_number', 'semester_id',
            'total_amount', 'paid_amount', 'outstanding_amount',
            'status', 'due_date', 'created_at', 'updated_at',
        ]
        # paid_amount / outstanding_amount / status are derived from
        # aggregated PaymentRecord rows via the post_save signal on
        # PaymentRecord. Allowing direct writes here would let an
        # Admin/HOD/Registrar mark any bill PAID with no payment record,
        # bypassing the fee gate. (Codex adversarial finding: high — fixed.)
        read_only_fields = [
            'id', 'created_at', 'updated_at',
            'paid_amount', 'outstanding_amount', 'status',
        ]

    def validate_total_amount(self, value):
        """Reject negative totals. A negative total_amount makes
        outstanding_amount negative, which `_recompute_bill` treats as
        fully-paid and opens the fee gate without any payment."""
        if value is None or value < 0:
            raise serializers.ValidationError(
                "total_amount must be zero or positive."
            )
        return value



class PaymentRecordSerializer(serializers.ModelSerializer):
    student = serializers.PrimaryKeyRelatedField(queryset=StudentProfile.objects.all(), required=False)
    reference = serializers.CharField(required=False, allow_blank=True)
    description = serializers.CharField(required=False, allow_blank=True)
    student_id_number = serializers.CharField(source='student.student_id', read_only=True)

    class Meta:
        model = PaymentRecord
        fields = [
            'id', 'student', 'student_id_number', 'student_bill',
            'amount', 'reference', 'description', 'channel',
            'semester_id', 'timestamp', 'recorded_by',
        ]
        read_only_fields = ['id', 'timestamp']

    def validate_amount(self, value):
        """
        Reject non-positive amounts. Negative values would reverse a bill's
        paid_amount via the post_save signal; zero-amount rows inflate
        collection counts without contributing revenue.
        (Codex round-5 finding F16 — fixed.)
        """
        if value is None or value <= 0:
            raise serializers.ValidationError(
                "Payment amount must be greater than 0."
            )
        return value

    def validate(self, attrs):
        """
        Cross-field: when both student and student_bill are provided, they
        must point at the same student — otherwise a payment could be
        credited to bill A but indexed under student B, poisoning reports
        and the fee-gate lookup. (Codex round-5 finding F15 — fixed.)
        """
        student = attrs.get('student') or getattr(self.instance, 'student', None)
        bill = attrs.get('student_bill') or getattr(self.instance, 'student_bill', None)
        if not student and not bill:
            raise serializers.ValidationError(
                {'student': 'Student is required when no bill is selected.'}
            )
        if student and bill and bill.student_id != student.id:
            raise serializers.ValidationError(
                {'student_bill': 'Bill does not belong to the selected student.'}
            )
        return attrs

    def validate_channel(self, value):
        """
        PAYSTACK settlements must originate from a signature-verified webhook,
        not manual entry. Until a dedicated webhook endpoint exists, this
        serializer refuses to record PAYSTACK rows directly.
        (Codex adversarial finding: medium — fixed pending webhook.)
        """
        if value == 'PAYSTACK':
            raise serializers.ValidationError(
                "PAYSTACK channel is reserved for gateway-verified webhook "
                "settlements. Use a different channel for manual entry."
            )
        return value

    def update(self, instance, validated_data):
        """
        Applied payments are immutable accounting records. Reassigning
        student_bill or amount through generic PATCH leaves the original
        bill stale while the new bill is credited — a double-credit path.
        To correct a mistake: delete the row and create a new one.
        (Codex adversarial finding: high — fixed.)
        """
        immutable = {'student', 'student_bill', 'amount', 'reference', 'channel', 'semester_id'}
        changed = [f for f in immutable if f in validated_data and getattr(instance, f) != validated_data[f]]
        if changed:
            raise serializers.ValidationError(
                {f: "This field is immutable once the payment is recorded." for f in changed}
            )
        return super().update(instance, validated_data)


# ─── Academic Results ─────────────────────────────────────────────────────────


class StudentBillItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = StudentBillItem
        fields = '__all__'
        read_only_fields = ['id', 'created_at']

    def validate_amount(self, value):
        """Reject zero or negative line items — same fee-gate reasoning as
        FeeItemSerializer.validate_amount."""
        if value is None or value <= 0:
            raise serializers.ValidationError(
                "Bill item amount must be greater than 0."
            )
        return value


