"""Council C1-C3 endpoint proofs."""
from unittest.mock import patch
import pytest
from django.contrib.auth.models import User, Group, Permission
from api.models import StudentProfile, StaffProfile, GuardianProfile, UserAuthMap, Department
from api.tests.test_wp7_accounts import user, student, client, post

pytestmark=pytest.mark.django_db(transaction=True)

@pytest.fixture(autouse=True)
def auth_mocks():
    with patch('firebase_admin.auth.delete_user') as delete, patch('firebase_admin.auth.update_user') as update:
        yield delete, update

def counts():
    return tuple(m.objects.count() for m in (User,Group,StudentProfile,StaffProfile,GuardianProfile,UserAuthMap,Department))

@pytest.mark.parametrize('case',['student_sex','staff_sex','student_role','missing_department','unknown_department','occupied_department'])
def test_preflight_reuses_real_row_rules_without_persisting(case):
    actor=user('admin')
    hod=user('hod','HOD')
    department=Department.objects.create(name='Occupied',code='OCC',hod=hod)
    row={'id':'new','email':'new@example.invalid','role':'TUTOR'}
    kind='staff-profiles'
    reason='sex must be MALE or FEMALE'
    if case=='student_sex': kind='students';row['sex']='M'
    elif case=='staff_sex': row['sex']='M'
    elif case=='student_role': row['role']='STUDENT';reason='role=STUDENT belongs on the student endpoint'
    else:
        row['role']='HOD'
        reason={'missing_department':'HOD department is required','unknown_department':'HOD department must be an existing department','occupied_department':'Occupied already has an HOD'}[case]
        if case=='unknown_department':row['department']='Missing'
        if case=='occupied_department':row['department']='Occupied'
    before=counts()
    c=client(actor)
    dry=post(c,kind,[row],dry_run=True)
    assert dry.status_code==200
    assert counts()==before
    assert dry.data['results'][0]['status']=='skipped'
    assert dry.data['results'][0]['reason']==reason
    real=post(c,kind,[{**row,'firebase_uid':'new-uid'}])
    assert real.data['results'][0]['reason']==reason
    assert counts()==before
    department.refresh_from_db()
    assert department.hod_id==hod.pk

def test_successful_preflight_rolls_back_signal_writes_and_on_commit_callbacks(auth_mocks):
    from django.db import transaction
    from django.db.models.signals import post_save
    seen=[]
    def receiver(sender,instance,**kwargs):
        transaction.on_commit(lambda:seen.append(instance.pk))
    post_save.connect(receiver,sender=StaffProfile,weak=False)
    try:
        before=counts()
        response=post(client(user('admin')),'staff-profiles',[{'id':'new','email':'new@example.invalid','role':'TUTOR'}],dry_run=True)
        # Admin setup itself is outside the dry run.
        assert response.data['results'][0]['status']=='accepted'
        assert not StaffProfile.objects.exists()
        assert not User.objects.filter(email='new@example.invalid').exists()
        assert not UserAuthMap.objects.exists()
        assert not Group.objects.filter(name='Tutor').exists()
        assert seen==[]
        auth_mocks[0].assert_not_called()
        auth_mocks[1].assert_not_called()
    finally:
        post_save.disconnect(receiver,sender=StaffProfile)

@pytest.mark.parametrize('mode',['institutional','empty','staff_fallback'])
def test_unknown_or_legacy_login_is_not_deleted(mode,auth_mocks):
    actor=user('admin')
    owner=user('target')
    uid='' if mode=='empty' else 'legacy-id' if mode in ('institutional','staff_fallback') else 'target'
    if mode=='staff_fallback':
        profile=StaffProfile.objects.create(user=owner,firebase_uid=uid,role='TUTOR')
        UserAuthMap.objects.create(user=owner,firebase_uid=uid,user_doc_id='legacy-id',role='TUTOR')
        kind='staff-profiles'
    else:
        profile=StudentProfile.objects.create(user=owner,firebase_uid=uid,student_id='legacy-id')
        kind='students'
        if mode=='institutional':
            UserAuthMap.objects.create(user=owner,firebase_uid=uid,user_doc_id='legacy-id',role='STUDENT')
    if mode=='empty':
        unrelated=UserAuthMap.objects.create(user=user('unrelated'),firebase_uid='',role='TUTOR')
    response=client(actor).delete(f'/api/v1/{kind}/{profile.pk}/')
    assert response.status_code==200
    assert response.data['auth_account_removed'] is False
    assert response.data['reason']=='no_login_found'
    auth_mocks[0].assert_not_called()
    if mode=='empty': assert UserAuthMap.objects.filter(pk=unrelated.pk).exists()

def test_never_signed_in_student_login_is_deleted_without_authmap(auth_mocks):
    c=client(user('admin'))
    response=post(c,'students',[{'id':'S-NEW','email':'new@example.invalid','firebase_uid':'firebase-style-uid-never-signed-in'}])
    assert response.data['created']==1
    pk=response.data['results'][0]['profile_pk']
    assert not UserAuthMap.objects.filter(firebase_uid='firebase-style-uid-never-signed-in').exists()
    deleted=c.delete(f'/api/v1/students/{pk}/')
    assert deleted.status_code==200
    assert deleted.data['auth_account_removed'] is True
    auth_mocks[0].assert_called_once_with('firebase-style-uid-never-signed-in')

def test_retained_staff_has_no_privilege_flags_or_direct_permissions(auth_mocks):
    owner=user('target','Admin')
    owner.is_staff=True;owner.is_superuser=True;owner.save()
    owner.user_permissions.add(Permission.objects.first())
    profile=StaffProfile.objects.create(user=owner,firebase_uid='target',role='ADMIN')
    UserAuthMap.objects.create(user=owner,firebase_uid='target',user_doc_id='staff-id',role='ADMIN')
    response=client(user('actor')).delete(f'/api/v1/staff-profiles/{profile.pk}/')
    assert response.status_code==200
    owner.refresh_from_db()
    assert not owner.is_staff and not owner.is_superuser
    assert not owner.user_permissions.exists()
    auth_mocks[0].assert_called_once_with('target')
