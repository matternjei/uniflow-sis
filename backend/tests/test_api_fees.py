"""
API integration tests — Fee & Payment endpoints.
"""

import pytest
from api.models import FeeItem, PaymentRecord
from .factories import FeeItemFactory, PaymentRecordFactory, StudentBillFactory


@pytest.mark.django_db
class TestFeeItemAPI:
    def test_list_requires_auth(self, anon_client):
        resp = anon_client.get('/api/v1/fees/')
        assert resp.status_code in (401, 403)

    def test_list_as_admin(self, admin_client):
        FeeItemFactory(name='Tuition', amount=3000)
        FeeItemFactory(name='Exam Fee', amount=500)
        resp = admin_client.get('/api/v1/fees/')
        assert resp.status_code == 200

    def test_create_fee_item(self, admin_client):
        resp = admin_client.post('/api/v1/fees/', {
            'name': 'Library Fee',
            'amount': '200.00',
            'semester_id': '2024_2025_1',
            'is_active': True,
        }, format='json')
        assert resp.status_code == 201
        assert FeeItem.objects.filter(name='Library Fee').exists()

    def test_update_fee_item(self, admin_client):
        fee = FeeItemFactory(name='Old Name', amount=100)
        resp = admin_client.patch(
            f'/api/v1/fees/{fee.pk}/',
            {'name': 'Updated Name'},
            format='json',
        )
        assert resp.status_code == 200
        fee.refresh_from_db()
        assert fee.name == 'Updated Name'

    def test_deactivate_fee_item(self, admin_client):
        fee = FeeItemFactory(is_active=True)
        resp = admin_client.patch(
            f'/api/v1/fees/{fee.pk}/',
            {'is_active': False},
            format='json',
        )
        assert resp.status_code == 200
        fee.refresh_from_db()
        assert fee.is_active is False


@pytest.mark.django_db
class TestPaymentAPI:
    def test_list_requires_auth(self, anon_client):
        resp = anon_client.get('/api/v1/payments/')
        assert resp.status_code in (401, 403)

    def test_list_as_admin(self, admin_client, student_profile):
        PaymentRecordFactory(student=student_profile)
        resp = admin_client.get('/api/v1/payments/')
        assert resp.status_code == 200

    def test_create_payment(self, admin_client, student_profile):
        resp = admin_client.post('/api/v1/payments/', {
            'student': student_profile.pk,
            'amount': '1500.00',
            'reference': 'MANUAL-TEST-001',
            'description': 'Manual payment',
            'channel': 'CASH',
            'semester_id': '2024_2025_1',
        }, format='json')
        assert resp.status_code == 201
