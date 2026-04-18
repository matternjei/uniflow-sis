"""
UniFlow SIS — Finance domain models.
"""

from decimal import Decimal

from django.db import models
from django.db.models import Q, CheckConstraint
from django.core.validators import MinValueValidator
from django.contrib.auth.models import User



# ─── Fee Management ───────────────────────────────────────────────────────────

class FeeItem(models.Model):
    """A fee line-item for a given semester (e.g. Tuition, Exam Fees)."""

    name = models.CharField(max_length=200)
    # DB-level CHECK blocks a negative or zero fee. Without this, a mis-typed
    # bulk-adjust amount (e.g. -5000 instead of 5000) flows through
    # StudentBillItem and can flip StudentBill.status to PAID via recompute.
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.01'))],
    )
    semester_id = models.CharField(max_length=30, db_index=True)  # e.g. '2024_2025_1'
    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    created_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='created_fee_items'
    )
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['semester_id', 'name']
        constraints = [
            CheckConstraint(
                condition=Q(amount__gt=0),
                name='fee_item_amount_positive',
            ),
        ]

    def __str__(self):
        return f'{self.name} ({self.semester_id}) — GHS {self.amount}'



class StudentBill(models.Model):
    """Aggregated bill for a student per semester."""

    STATUS_CHOICES = [
        ('UNPAID', 'Unpaid'),
        ('PARTIAL', 'Partially Paid'),
        ('PAID', 'Paid'),
    ]

    student = models.ForeignKey('api.StudentProfile', on_delete=models.CASCADE, related_name='bills')
    semester_id = models.CharField(max_length=30, db_index=True)
    # Every amount on a bill is non-negative. Zero means "no fee due for this
    # semester" (fee gate open). Negative is a class of bug that previously
    # caused _recompute_bill to flip status='PAID' for free — blocked at DB.
    total_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0'))],
    )
    paid_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=0,
        validators=[MinValueValidator(Decimal('0'))],
    )
    outstanding_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0'))],
    )
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='UNPAID')
    due_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        unique_together = [['student', 'semester_id']]
        ordering = ['-semester_id']
        constraints = [
            CheckConstraint(
                condition=Q(total_amount__gte=0),
                name='student_bill_total_amount_nonneg',
            ),
            CheckConstraint(
                condition=Q(paid_amount__gte=0),
                name='student_bill_paid_amount_nonneg',
            ),
            CheckConstraint(
                condition=Q(outstanding_amount__gte=0),
                name='student_bill_outstanding_amount_nonneg',
            ),
        ]

    def __str__(self):
        return f'Bill {self.student.student_id}/{self.semester_id} ({self.status})'



class PaymentRecord(models.Model):
    """Individual payment transaction record."""

    CHANNEL_CHOICES = [
        ('CASH', 'Cash'),
        ('BANK_TRANSFER', 'Bank Transfer'),
        ('MOBILE_MONEY', 'Mobile Money'),
        ('PAYSTACK', 'Paystack'),
    ]

    student = models.ForeignKey('api.StudentProfile', on_delete=models.CASCADE, related_name='payments')
    student_bill = models.ForeignKey(
        StudentBill, on_delete=models.SET_NULL, null=True, blank=True, related_name='payments'
    )
    # Positive-only. A negative or zero amount corrupts bill.paid_amount via
    # the post_save signal and can revert a PAID bill to UNPAID.
    # (Codex round-5 finding F16 — fixed.)
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.01'))],
    )
    reference = models.CharField(max_length=100, unique=True)
    description = models.CharField(max_length=500)
    channel = models.CharField(max_length=30, choices=CHANNEL_CHOICES, default='PAYSTACK')
    semester_id = models.CharField(max_length=30, blank=True)
    timestamp = models.DateTimeField(auto_now_add=True)
    recorded_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='recorded_payments'
    )
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['-timestamp']
        indexes = [
            models.Index(fields=['student', 'semester_id'], name='idx_payment_student_sem'),
        ]

    def __str__(self):
        return f'{self.reference} — GHS {self.amount}'


from django.db.models.signals import post_save, post_delete
from django.dispatch import receiver


def _recompute_bill(bill):
    """Recalculate paid/outstanding/status on a StudentBill from its payments."""
    if not bill:
        return
    from django.db.models import Sum, Q
    # Belt under the model validator: if a non-positive row slipped in via a
    # raw SQL path, ignore it when recomputing the bill. (F16 defence-in-depth.)
    total_paid = bill.payments.filter(amount__gt=0).aggregate(s=Sum('amount'))['s'] or 0
    bill.paid_amount = total_paid
    bill.outstanding_amount = bill.total_amount - total_paid
    if bill.outstanding_amount <= 0:
        bill.status = 'PAID'
        bill.outstanding_amount = 0
    elif total_paid > 0:
        bill.status = 'PARTIAL'
    else:
        bill.status = 'UNPAID'
    bill.save(update_fields=['paid_amount', 'outstanding_amount', 'status'])


@receiver(post_save, sender='api.PaymentRecord')
def update_bill_on_payment(sender, instance, **kwargs):
    _recompute_bill(instance.student_bill)


@receiver(post_delete, sender='api.PaymentRecord')
def update_bill_on_payment_delete(sender, instance, **kwargs):
    """
    Without this, deleting a payment leaves the bill's cached
    paid_amount/status stale, and the fee gate keeps trusting it.
    (Codex adversarial finding: high — fixed.)
    """
    _recompute_bill(instance.student_bill)


# ─── Academic Results ─────────────────────────────────────────────────────────


# ─── Student Bill Items ──────────────────────────────────────────────────────

class StudentBillItem(models.Model):
    """Individual line item on a student bill."""

    bill = models.ForeignKey(
        StudentBill, on_delete=models.CASCADE, related_name='items'
    )
    student = models.ForeignKey(
        'api.StudentProfile', on_delete=models.CASCADE, related_name='bill_items'
    )
    semester_id = models.CharField(max_length=30, db_index=True)
    fee_item = models.ForeignKey(
        FeeItem, on_delete=models.CASCADE, related_name='bill_items'
    )
    fee_name = models.CharField(max_length=200)
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.01'))],
    )
    created_at = models.DateTimeField(auto_now_add=True)
    legacy_firestore_id = models.CharField(max_length=255, null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['bill', 'fee_name']
        constraints = [
            CheckConstraint(
                condition=Q(amount__gt=0),
                name='student_bill_item_amount_positive',
            ),
        ]

    def __str__(self):
        return f'{self.fee_name} — GHS {self.amount} (Bill #{self.bill_id})'


# ─── Clearance ────────────────────────────────────────────────────────────────

