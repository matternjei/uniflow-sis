"""A8 preserves staff attribution and blocks retained inactive identities."""
from datetime import date
from unittest.mock import patch
import pytest
from django.contrib.auth.models import User, Permission
from django.core import signing
from django.db import connection
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.test import APIRequestFactory
from api.models import StaffProfile, UserAuthMap, GuardianProfile, Department, Course, CourseOffering, AttendanceRecord
from authentication import LocalDevTokenAuthentication, FirebaseAuthentication
from api.tests.test_wp7_accounts import user, student, client, post

pytestmark = pytest.mark.django_db(transaction=True)

@pytest.fixture(autouse=True)
def auth_mocks():
    with patch('firebase_admin.auth.delete_user') as delete, patch('firebase_admin.auth.update_user') as update, patch('firebase_admin.auth.verify_id_token') as verify:
        yield delete, update, verify

def test_staff_delete_retains_assignments_history_and_deactivates(auth_mocks,settings):
    actor=user('admin')
    owner=user('target','Tutor')
    owner.is_staff=True
    owner.is_superuser=True
    owner.save()
    owner.user_permissions.add(Permission.objects.first())
    profile=StaffProfile.objects.create(user=owner,firebase_uid='target',role='TUTOR')
    UserAuthMap.objects.create(user=owner,firebase_uid='target',role='TUTOR')
    department=Department.objects.create(name='Nursing',code='NUR',hod=owner)
    course=Course.objects.create(code='HIS101',title='History',department='Nursing')
    offering=CourseOffering.objects.create(course=course,year=2032,semester='1',level=100,tutor=owner)
    record=AttendanceRecord.objects.create(student=student('ward'),offering=offering,date=date(2032,1,1),status='PRESENT',recorded_by=owner)
    def committed(uid):
        assert not connection.in_atomic_block
        assert User.objects.get(pk=owner.pk).is_active is False
    auth_mocks[0].side_effect=committed
    response=client(actor).delete(f'/api/v1/staff-profiles/{profile.pk}/')
    assert response.status_code==200
    assert response.data['account_deactivated'] is True
    assert response.data['auth_account_removed'] is True
    owner.refresh_from_db()
    assert not owner.is_active and not owner.has_usable_password()
    assert not owner.groups.exists()
    assert not owner.is_staff and not owner.is_superuser
    assert not owner.user_permissions.exists()
    assert not StaffProfile.objects.filter(pk=profile.pk).exists()
    assert not UserAuthMap.objects.filter(firebase_uid='target').exists()
    for obj,field in ((department,'hod_id'),(offering,'tutor_id'),(record,'recorded_by_id')):
        obj.refresh_from_db()
        assert getattr(obj,field)==owner.pk
    auth_mocks[0].assert_called_once_with('target')
    settings.LOCAL_PASSWORD_AUTH_ENABLED=True
    token=signing.dumps({'username':'target','role':'TUTOR'},salt='uniflow.local-password-auth')
    auth_mocks[2].return_value={'uid':'target','email':owner.email,'role':'TUTOR'}
    for authenticator,header in ((LocalDevTokenAuthentication(),'Bearer local:'+token),(FirebaseAuthentication(),'Bearer fake')):
        with pytest.raises(AuthenticationFailed):
            authenticator.authenticate(APIRequestFactory().get('/',HTTP_AUTHORIZATION=header))
    assert not UserAuthMap.objects.filter(firebase_uid='target').exists()
    auth_mocks[1].assert_not_called()

@pytest.mark.parametrize('path',['local_login','local_token','firebase_token'])
def test_inactive_user_cannot_authenticate(path,settings,auth_mocks):
    settings.LOCAL_PASSWORD_AUTH_ENABLED=True
    owner=user('inactive','Tutor')
    owner.set_password('a8-test-password')
    owner.is_active=False
    owner.save()
    UserAuthMap.objects.create(user=owner,firebase_uid=owner.username,email=owner.email,role='TUTOR')
    if path=='local_login':
        response=client(None).post('/api/v1/auth/local-login/',{'identifier':owner.email,'password':'a8-test-password'},format='json')
        assert response.status_code==401
        assert 'token' not in response.data
    else:
        token=signing.dumps({'username':owner.username,'role':'TUTOR'},salt='uniflow.local-password-auth')
        auth_mocks[2].return_value={'uid':owner.username,'email':owner.email,'role':'TUTOR'}
        authenticator=LocalDevTokenAuthentication() if path=='local_token' else FirebaseAuthentication()
        header='Bearer local:'+token if path=='local_token' else 'Bearer fake'
        with pytest.raises(AuthenticationFailed):
            authenticator.authenticate(APIRequestFactory().get('/',HTTP_AUTHORIZATION=header))
    auth_mocks[1].assert_not_called()
    owner.refresh_from_db()
    assert not owner.is_active

@pytest.mark.parametrize('kind',['students','staff-profiles'])
@pytest.mark.parametrize('dry',[True,False])
@pytest.mark.parametrize('identity',['email','uid','implicit_uid'])
def test_inactive_identity_cannot_be_reused(kind,dry,identity):
    owner=user('retired','Tutor',email='retired@example.invalid')
    owner.is_active=False
    owner.set_unusable_password()
    owner.save()
    row={'id':'new','email':'new@example.invalid','firebase_uid':'fresh','role':'TUTOR'}
    if identity=='email': row['email']='RETIRED@example.invalid'
    elif identity=='uid': row['firebase_uid']='retired'
    else:
        row['id']='retired'
        row.pop('firebase_uid')
    response=post(client(user('admin')),kind,[row],dry_run=dry)
    assert response.status_code==200
    assert response.data['created']==0
    assert response.data['results'][0]['status']=='skipped'
    assert 'inactive' in response.data['results'][0]['reason']
    owner.refresh_from_db()
    assert not owner.is_active
    assert not StaffProfile.objects.filter(user=owner).exists()
    assert not owner.groups.filter(name='Student').exists()

def test_staff_shared_profile_stays_active(auth_mocks):
    owner=user('target','Tutor')
    p=StaffProfile.objects.create(user=owner,firebase_uid='target',role='TUTOR')
    GuardianProfile.objects.create(user=owner,firebase_uid='target')
    UserAuthMap.objects.create(user=owner,firebase_uid='target',role='PARENT')
    response=client(user('admin')).delete(f'/api/v1/staff-profiles/{p.pk}/')
    assert response.status_code==200
    assert response.data['reason']=='login_kept_shared_profile'
    assert response.data.get('account_deactivated',False) is False
    owner.refresh_from_db()
    assert owner.is_active
    assert UserAuthMap.objects.filter(user=owner).exists()
    auth_mocks[0].assert_not_called()

def test_student_delete_remains_hard_delete(auth_mocks):
    p=student('target')
    pk=p.user_id
    UserAuthMap.objects.create(user=p.user,firebase_uid='target',user_doc_id=p.student_id,role='STUDENT')
    response=client(user('admin')).delete(f'/api/v1/students/{p.pk}/')
    assert response.status_code==200
    assert not User.objects.filter(pk=pk).exists()
    assert response.data.get('account_deactivated',False) is False
    auth_mocks[0].assert_called_once_with('target')
