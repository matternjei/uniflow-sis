"""
UniFlow SIS — Finance domain views.
"""

import uuid

from rest_framework import viewsets, status, filters
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from django.db.models import Q, Sum
from django.db import transaction
from django.contrib.auth.models import User, Group, Permission
from django.contrib.contenttypes.models import ContentType

from api.models import *  # noqa: F403
from api.serializers import *  # noqa: F403
from .permissions import (
    HasUniFlowPermission,
    IsAdminGroup,
    IsStaffRole,
    IsAdminOrHOD,
    IsAdminOrHODOrRegistrar,
    IsOwnerOrStaff,
    require_uniflow_permission,
    _in_group,
    _student_profile_for_user,
)


def _hod_department_name(user) -> str:
    staff = StaffProfile.objects.filter(user=user).first()
    return (staff.department if staff else '').strip()


def _finance_scope_for_user(qs, user):
    if _in_group(user, 'HOD') and not _in_group(user, 'Admin', 'Registrar'):
        dept = _hod_department_name(user)
        if not dept:
            return qs.none()
        return qs.filter(student__department__iexact=dept)
    return qs


def _assert_hod_student_scope(user, student):
    if _in_group(user, 'HOD') and not _in_group(user, 'Admin', 'Registrar'):
        dept = _hod_department_name(user)
        student_dept = (getattr(student, 'department', '') or '').strip()
        if not dept or dept.casefold() != student_dept.casefold():
            raise ValidationError({'student': 'HOD finance actions are limited to students in their department.'})


def _assert_hod_bill_scope(user, bill):
    if bill:
        _assert_hod_student_scope(user, bill.student)


class FeeItemViewSet(viewsets.ModelViewSet):
    """
    /api/fees/
    Fee catalogue CRUD.
    """

    queryset = FeeItem.objects.select_related('created_by').all()
    serializer_class = FeeItemSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['name', 'semester_id']
    ordering_fields = ['semester_id', 'name', 'amount']

    def get_queryset(self):
        qs = super().get_queryset()
        semester_id = self.request.query_params.get('semester_id') or self.request.query_params.get('semesterId')
        is_active = self.request.query_params.get('is_active') or self.request.query_params.get('isActive')
        if semester_id:
            qs = qs.filter(semester_id=semester_id)
        if is_active is not None:
            qs = qs.filter(is_active=str(is_active).lower() in ('1', 'true', 'yes'))
        return qs

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAdminOrHODOrRegistrar()]
        if self.action == 'bulk_adjust':
            return [HasUniFlowPermission('fees.bulk_adjust'), IsAdminGroup()]
        return [HasUniFlowPermission('fees.manage_catalog'), IsAdminOrHOD()]

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    @action(
        detail=False,
        methods=['post'],
        url_path='bulk-adjust',
        permission_classes=[require_uniflow_permission('fees.bulk_adjust'), IsAdminGroup],
    )
    @transaction.atomic
    def bulk_adjust(self, request):
        """Adjust amounts for multiple fee items at once.

        Each adjustment is validated up-front; a single bad row aborts the
        entire batch via the atomic wrapper so partial application cannot
        leave the fee catalogue inconsistent.
        """
        from decimal import Decimal, InvalidOperation
        adjustments = request.data.get('adjustments', [])
        if len(adjustments) > 500:
            return Response({'detail': 'Maximum 500 adjustments allowed per batch.'}, status=status.HTTP_400_BAD_REQUEST)
        # Each: {id: <fee_item_id>, amount: <new_amount>}
        updated = 0
        for i, adj in enumerate(adjustments):
            fee_id = adj.get('id')
            new_amount = adj.get('amount')
            if not fee_id or new_amount is None:
                continue
            try:
                amt = Decimal(str(new_amount))
            except (InvalidOperation, TypeError):
                return Response(
                    {'detail': f'Row {i + 1}: amount must be a number.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if amt <= 0:
                return Response(
                    {'detail': f'Row {i + 1}: amount must be greater than 0 '
                               f'(got {amt}). Negative or zero fees open the '
                               f'fee gate without payment.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            FeeItem.objects.filter(pk=fee_id).update(amount=amt)
            updated += 1
        return Response({'updated': updated})



class StudentBillViewSet(viewsets.ModelViewSet):
    """
    /api/bills/
    Student billing records.
    """

    serializer_class = StudentBillSerializer
    filter_backends = [filters.OrderingFilter]
    ordering_fields = ['semester_id', 'status', 'total_amount']

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            qs = StudentBill.objects.select_related('student').all()
            qs = _finance_scope_for_user(qs, user)
            semester_id = self.request.query_params.get('semester_id') or self.request.query_params.get('semesterId')
            student = self.request.query_params.get('student') or self.request.query_params.get('student_id')
            if semester_id:
                qs = qs.filter(semester_id=semester_id)
            if student:
                if str(student).isdigit():
                    qs = qs.filter(student_id=int(student))
                else:
                    qs = qs.filter(student__student_id=student)
            return qs
        profile = _student_profile_for_user(user)
        if not profile:
            return StudentBill.objects.none()
        qs = StudentBill.objects.filter(student=profile).select_related('student')
        semester_id = self.request.query_params.get('semester_id') or self.request.query_params.get('semesterId')
        if semester_id:
            qs = qs.filter(semester_id=semester_id)
        return qs

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        if self.action == 'bulk_generate':
            return [HasUniFlowPermission('fees.bulk_generate'), IsAdminGroup()]
        return [HasUniFlowPermission('fees.manage_bills'), IsAdminOrHODOrRegistrar()]

    def perform_create(self, serializer):
        student = serializer.validated_data.get('student')
        _assert_hod_student_scope(self.request.user, student)
        serializer.save()

    def perform_update(self, serializer):
        student = serializer.validated_data.get('student') or serializer.instance.student
        _assert_hod_student_scope(self.request.user, student)
        serializer.save()

    def perform_destroy(self, instance):
        _assert_hod_student_scope(self.request.user, instance.student)
        instance.delete()

    @action(
        detail=False,
        methods=['post'],
        url_path='bulk-generate',
        permission_classes=[require_uniflow_permission('fees.bulk_generate'), IsAdminGroup],
    )
    @transaction.atomic
    def bulk_generate(self, request):
        """Generate bills for all active students in a semester."""
        from decimal import Decimal, InvalidOperation
        semester_id = request.data.get('semester_id')
        try:
            total_amount = Decimal(str(request.data.get('total_amount', 0)))
        except (InvalidOperation, TypeError):
            return Response({'detail': 'total_amount must be a number.'}, status=status.HTTP_400_BAD_REQUEST)
        if not semester_id:
            return Response({'detail': 'semester_id required.'}, status=status.HTTP_400_BAD_REQUEST)
        if total_amount < 0:
            # A negative total_amount flips _recompute_bill to status='PAID'
            # the moment any payment (even 0.01) posts, opening the fee gate
            # without the student actually paying.
            return Response(
                {'detail': 'total_amount must be zero or positive.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        fee_items = list(FeeItem.objects.filter(semester_id=semester_id, is_active=True))
        if fee_items:
            total_amount = sum((fee.amount for fee in fee_items), Decimal('0.00'))

        students = StudentProfile.objects.filter(status='Active')
        if _in_group(request.user, 'HOD') and not _in_group(request.user, 'Admin', 'Registrar'):
            dept = _hod_department_name(request.user)
            students = students.filter(department__iexact=dept) if dept else students.none()
        created = 0
        synced_items = 0
        for student in students:
            bill, was_created = StudentBill.objects.get_or_create(
                student=student,
                semester_id=semester_id,
                defaults={
                    'total_amount': total_amount,
                    'paid_amount': 0,
                    'outstanding_amount': total_amount,
                    'status': 'UNPAID',
                },
            )
            if was_created:
                created += 1

            for fee_item in fee_items:
                bill_item = StudentBillItem.objects.filter(bill=bill, fee_item=fee_item).order_by('id').first()
                if bill_item:
                    changed = (
                        bill_item.student_id != student.id or
                        bill_item.semester_id != semester_id or
                        bill_item.fee_name != fee_item.name or
                        bill_item.amount != fee_item.amount
                    )
                    if changed:
                        bill_item.student = student
                        bill_item.semester_id = semester_id
                        bill_item.fee_name = fee_item.name
                        bill_item.amount = fee_item.amount
                        bill_item.save(update_fields=['student', 'semester_id', 'fee_name', 'amount'])
                        synced_items += 1
                    continue
                StudentBillItem.objects.create(
                    bill=bill,
                    student=student,
                    semester_id=semester_id,
                    fee_item=fee_item,
                    fee_name=fee_item.name,
                    amount=fee_item.amount,
                )
                synced_items += 1

            paid_amount = bill.payments.filter(amount__gt=0).aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
            outstanding_amount = total_amount - paid_amount
            if outstanding_amount <= 0:
                outstanding_amount = Decimal('0.00')
                bill_status = 'PAID'
            elif paid_amount > 0:
                bill_status = 'PARTIAL'
            else:
                bill_status = 'UNPAID'
            StudentBill.objects.filter(pk=bill.pk).update(
                total_amount=total_amount,
                paid_amount=paid_amount,
                outstanding_amount=outstanding_amount,
                status=bill_status,
            )
        return Response({'created': created, 'synced_items': synced_items})



class PaymentViewSet(viewsets.ModelViewSet):
    """
    /api/payments/
    Payment transaction records.
    """

    serializer_class = PaymentRecordSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['reference', 'student__student_id']
    ordering_fields = ['timestamp', 'amount']

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            qs = PaymentRecord.objects.select_related(
                'student', 'student_bill', 'recorded_by'
            ).all()
            qs = _finance_scope_for_user(qs, user)
            semester_id = self.request.query_params.get('semester_id') or self.request.query_params.get('semesterId')
            student = self.request.query_params.get('student') or self.request.query_params.get('student_id')
            if semester_id:
                qs = qs.filter(semester_id=semester_id)
            if student:
                if str(student).isdigit():
                    qs = qs.filter(student_id=int(student))
                else:
                    qs = qs.filter(student__student_id=student)
            return qs
        profile = _student_profile_for_user(user)
        if not profile:
            return PaymentRecord.objects.none()
        qs = PaymentRecord.objects.filter(student=profile).select_related('student')
        semester_id = self.request.query_params.get('semester_id') or self.request.query_params.get('semesterId')
        if semester_id:
            qs = qs.filter(semester_id=semester_id)
        return qs

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('fees.record_payment'), IsAdminOrHODOrRegistrar()]

    def perform_create(self, serializer):
        """
        Stamp recorded_by from the caller. If student_bill was supplied
        without student, lock student to the bill owner so the cross-field
        validator can never be bypassed by omission.
        (Codex round-5 finding F15 — fixed.)
        """
        bill = serializer.validated_data.get('student_bill')
        student = serializer.validated_data.get('student')
        amount = serializer.validated_data.get('amount')
        _assert_hod_bill_scope(self.request.user, bill)
        if student:
            _assert_hod_student_scope(self.request.user, student)
        save_kwargs = {'recorded_by': self.request.user}
        if not serializer.validated_data.get('description'):
            save_kwargs['description'] = 'Manual payment'
        if not serializer.validated_data.get('reference'):
            save_kwargs['reference'] = f'MANUAL-{uuid.uuid4().hex[:12].upper()}'
        if bill:
            bill.refresh_from_db()
            if student and student != bill.student:
                raise ValidationError({'student': 'Payment student must match the selected bill.'})
            if bill.outstanding_amount <= 0:
                raise ValidationError({'amount': 'This bill is already fully paid.'})
            if amount and amount > bill.outstanding_amount:
                raise ValidationError({
                    'amount': f'Payment cannot exceed outstanding balance of GHS {bill.outstanding_amount}.'
                })
            semester_id = serializer.validated_data.get('semester_id') or bill.semester_id
            serializer.save(**save_kwargs, student=bill.student, semester_id=semester_id)
            return
        serializer.save(**save_kwargs)

    def perform_update(self, serializer):
        bill = serializer.validated_data.get('student_bill') or serializer.instance.student_bill
        student = serializer.validated_data.get('student') or serializer.instance.student
        _assert_hod_bill_scope(self.request.user, bill)
        _assert_hod_student_scope(self.request.user, student)
        serializer.save()

    def perform_destroy(self, instance):
        _assert_hod_student_scope(self.request.user, instance.student)
        instance.delete()

    @action(detail=False, methods=['get'], url_path='collection-summary', permission_classes=[IsAdminOrHODOrRegistrar])
    def collection_summary(self, request):
        """GET /api/payments/collection-summary/?semester_id=2025_2026_1"""
        from django.db.models import Sum, Count
        semester_id = request.query_params.get('semester_id', '').strip()

        # Aggregate billing stats from StudentBill for the semester
        bill_qs = StudentBill.objects.all()
        bill_qs = _finance_scope_for_user(bill_qs, request.user)
        if semester_id:
            bill_qs = bill_qs.filter(semester_id=semester_id)

        bill_agg = bill_qs.aggregate(
            total_billed=Sum('total_amount'),
            total_collected=Sum('paid_amount'),
        )
        total_billed = float(bill_agg['total_billed'] or 0)
        total_collected = float(bill_agg['total_collected'] or 0)
        total_outstanding = total_billed - total_collected

        bill_count = bill_qs.count()
        paid_count = bill_qs.filter(status='PAID').count()
        partial_count = bill_qs.filter(status='PARTIAL').count()
        unpaid_count = bill_qs.filter(status='UNPAID').count()
        collection_rate = round((total_collected / total_billed) * 100) if total_billed > 0 else 0

        # Transaction-level breakdown by channel (PaymentRecord)
        payment_qs = PaymentRecord.objects.all()
        payment_qs = _finance_scope_for_user(payment_qs, request.user)
        if semester_id:
            payment_qs = payment_qs.filter(student_bill__semester_id=semester_id)

        by_channel = list(
            payment_qs.values('channel').annotate(
                total=Sum('amount'), count=Count('id')
            ).order_by('-total')
        )

        return Response({
            'semesterId': semester_id,
            'totalBilled': total_billed,
            'totalCollected': total_collected,
            'totalOutstanding': total_outstanding,
            'billCount': bill_count,
            'paidCount': paid_count,
            'partialCount': partial_count,
            'unpaidCount': unpaid_count,
            'collectionRate': collection_rate,
            'byChannel': [
                {'channel': r['channel'], 'total': float(r['total'] or 0), 'count': r['count']}
                for r in by_channel
            ],
        })



class StudentBillItemViewSet(viewsets.ModelViewSet):
    serializer_class = StudentBillItemSerializer

    def get_queryset(self):
        user = self.request.user
        if _in_group(user, 'Admin', 'HOD', 'Registrar'):
            qs = StudentBillItem.objects.select_related('bill', 'student', 'fee_item').all()
            qs = _finance_scope_for_user(qs, user)
            bill = self.request.query_params.get('bill') or self.request.query_params.get('bill_id')
            student = self.request.query_params.get('student') or self.request.query_params.get('student_id')
            semester_id = self.request.query_params.get('semester_id') or self.request.query_params.get('semesterId')
            if bill:
                qs = qs.filter(bill_id=bill)
            if student:
                if str(student).isdigit():
                    qs = qs.filter(student_id=int(student))
                else:
                    qs = qs.filter(student__student_id=student)
            if semester_id:
                qs = qs.filter(semester_id=semester_id)
            return qs
        profile = _student_profile_for_user(user)
        if not profile:
            return StudentBillItem.objects.none()
        qs = StudentBillItem.objects.filter(student=profile).select_related('bill', 'fee_item')
        bill = self.request.query_params.get('bill') or self.request.query_params.get('bill_id')
        semester_id = self.request.query_params.get('semester_id') or self.request.query_params.get('semesterId')
        if bill:
            qs = qs.filter(bill_id=bill)
        if semester_id:
            qs = qs.filter(semester_id=semester_id)
        return qs

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasUniFlowPermission('fees.manage_bill_items'), IsAdminOrHODOrRegistrar()]

    def perform_create(self, serializer):
        student = serializer.validated_data.get('student')
        bill = serializer.validated_data.get('bill')
        _assert_hod_student_scope(self.request.user, student)
        _assert_hod_bill_scope(self.request.user, bill)
        serializer.save()

    def perform_update(self, serializer):
        student = serializer.validated_data.get('student') or serializer.instance.student
        bill = serializer.validated_data.get('bill') or serializer.instance.bill
        _assert_hod_student_scope(self.request.user, student)
        _assert_hod_bill_scope(self.request.user, bill)
        serializer.save()

    def perform_destroy(self, instance):
        _assert_hod_student_scope(self.request.user, instance.student)
        instance.delete()


