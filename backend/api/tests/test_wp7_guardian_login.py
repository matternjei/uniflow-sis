"""G1/L1 real endpoint proofs, with Firebase Auth isolated."""
from unittest.mock import patch
import pytest
from api.models import GuardianProfile, GpaSnapshot, StudentBill, Hold
from api.tests.test_wp7_accounts import user, student, client

pytestmark=pytest.mark.django_db(transaction=True)

def test_guardian_snapshot_bill_hold_and_own_ward_payload():
    guardian=GuardianProfile.objects.create(user=user('guardian','Parent'),firebase_uid='guardian')
    ward=student('own')
    other=student('foreign')
    guardian.wards.add(ward)
    GpaSnapshot.objects.create(student=ward,semester_id='2032_2033_1',academic_year='2032/2033',semester='1',semester_gpa=3.25,cgpa=3.1)
    StudentBill.objects.create(student=ward,semester_id='2032_2033_1',total_amount=150,paid_amount=50,outstanding_amount=100)
    GpaSnapshot.objects.create(student=other,semester_id='2032_2033_1',academic_year='2032/2033',semester='1',semester_gpa=1.5,cgpa=1.5)
    StudentBill.objects.create(student=other,semester_id='2032_2033_1',total_amount=999,paid_amount=0,outstanding_amount=999)
    Hold.objects.create(student=ward,type='FINANCE',reason='internal reason must stay private',placed_by=user('internal-staff','Tutor'))
    Hold.objects.create(student=other,type='DISCIPLINARY',reason='foreign private reason',placed_by=user('other-staff','Tutor'))
    response=client(guardian.user).get('/api/v1/guardians/dashboard/?student_id='+other.student_id)
    assert response.status_code==200
    assert len(response.data['wards'])==1
    data=response.data['wards'][0]
    assert data['student_id']==ward.student_id
    assert data['semester_gpa']==3.25
    assert data['outstanding_fees']==100
    assert data['holds']==['FINANCE']
    assert 'internal reason' not in str(response.data)
    assert 'foreign private' not in str(response.data)
    assert other.student_id not in str(response.data)
    assert set(data)=={'student_id','name','level','department','gpa','cgpa','attendance_missed','outstanding_fees','holds','academic_standing','semester_gpa'}

def test_local_login_does_not_attempt_firebase_claim_write(settings):
    settings.LOCAL_PASSWORD_AUTH_ENABLED=True
    owner=user('local-no-claims','Tutor')
    owner.set_password('g1-local-synthetic-password')
    owner.save()
    owner.groups.clear()
    from api.models import UserAuthMap
    UserAuthMap.objects.create(user=owner,firebase_uid=owner.username,email=owner.email,role='TUTOR')
    with patch('firebase_admin.auth.update_user') as update:
        response=client(None).post('/api/v1/auth/local-login/',{'identifier':owner.email,'password':'g1-local-synthetic-password'},format='json')
    assert response.status_code==200
    assert response.data['token'].startswith('local:')
    assert list(owner.groups.values_list('name',flat=True))==['Tutor']
    update.assert_not_called()
