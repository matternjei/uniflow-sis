"""WP7a endpoint proofs. Firebase is always mocked; transaction tests use disposable DBs."""
from unittest.mock import patch
import pytest
from django.contrib.auth.models import User, Group
from django.core import signing
from django.db import connection
from rest_framework.test import APIClient, APIRequestFactory
from api.models import StudentProfile, StaffProfile, GuardianProfile, UserAuthMap
from authentication import LocalDevTokenAuthentication, FirebaseAuthentication
from api.models import Department, Programme, AcademicConfig

pytestmark = pytest.mark.django_db(transaction=True)

@pytest.fixture(autouse=True)
def firebase():
    with patch('firebase_admin.auth.delete_user') as delete, patch('firebase_admin.auth.update_user') as update, patch('firebase_admin.auth.verify_id_token') as verify:
        yield delete, update, verify

def user(uid, role='Admin', email=None):
    u = User.objects.create_user(username=uid, email=email or uid+'@example.invalid')
    u.groups.add(Group.objects.get_or_create(name=role)[0])
    return u

def student(uid, email=None):
    u = user(uid, 'Student', email)
    return StudentProfile.objects.create(user=u, firebase_uid=uid, student_id='id-'+uid)

def client(u):
    c = APIClient()
    c.force_authenticate(u)
    return c

def post(c, kind, rows, **extra):
    return c.post('/api/v1/'+kind+'/bulk-create/', {'users': rows, **extra}, format='json')

@pytest.mark.parametrize('source,target', [('student','students'), ('student','staff-profiles'), ('staff','students'), ('guardian','students')])
def test_email_identity_is_case_insensitive_across_profiles(source, target):
    owner = user('owner', email='Existing@Example.invalid')
    {'student': lambda: StudentProfile.objects.create(user=owner, firebase_uid='owner', student_id='old'),
     'staff': lambda: StaffProfile.objects.create(user=owner, firebase_uid='owner', role='TUTOR'),
     'guardian': lambda: GuardianProfile.objects.create(user=owner, firebase_uid='owner')}[source]()
    response = post(client(user('admin')), target, [{'id':'new','firebase_uid':'new-uid','email':'existing@example.invalid','role':'TUTOR'}])
    assert response.status_code == 200
    assert response.data['created'] == 0
    assert response.data['results'][0]['reason'] == 'email already in use'
    assert not User.objects.filter(username='new-uid').exists()

@pytest.mark.parametrize('kind', ['students','staff-profiles'])
def test_dry_run_without_uid_writes_nothing(kind):
    c = client(user('admin'))
    counts = (User.objects.count(),StudentProfile.objects.count(),StaffProfile.objects.count(),UserAuthMap.objects.count())
    response = post(c,kind,[{'id':'new','email':'new@example.invalid','role':'TUTOR'}],dry_run=True)
    assert response.status_code == 200
    assert response.data['results'][0]['status'] == 'accepted'
    assert counts == (User.objects.count(),StudentProfile.objects.count(),StaffProfile.objects.count(),UserAuthMap.objects.count())

@pytest.mark.parametrize('kind', ['students','staff-profiles'])
def test_final_results_and_same_batch_duplicates(kind):
    rows=[{'id':'new','firebase_uid':'new-uid','email':'new@example.invalid','role':'TUTOR'},
          {'id':'new2','firebase_uid':'other-uid','email':'NEW@example.invalid','role':'TUTOR'},
          {'id':'new','firebase_uid':'third-uid','email':'third@example.invalid','role':'TUTOR'}]
    response=post(client(user('admin')),kind,rows)
    assert response.data['created'] == 1
    results=response.data['results']
    assert [r['row'] for r in results] == [1,2,3]
    assert [r['status'] for r in results] == ['created','skipped','skipped']
    assert results[0]['profile_pk'] and results[0]['firebase_uid']=='new-uid'

def test_legacy_student_skip_key_is_preserved():
    response=post(client(user('admin')),'students',[{'id':'legacy','sex':'INVALID'}])
    assert response.data['created']==0
    assert response.data['skipped'][0]['student_id']=='legacy'

def test_intervening_create_is_rechecked_and_explicit_orphan_is_reused():
    c=client(user('admin'))
    row={'id':'new','firebase_uid':'orphan','email':'new@example.invalid'}
    orphan=user('orphan',email=row['email'])
    assert post(c,'students',[row],dry_run=True).status_code==200
    first=post(c,'students',[row])
    assert first.data['created']==1
    assert StudentProfile.objects.get(student_id='new').user_id==orphan.pk
    second=post(c,'staff-profiles',[{**row,'id':'staff','firebase_uid':'second','role':'TUTOR'}])
    assert second.data['created']==0

@pytest.mark.parametrize('kind', ['students','staff-profiles'])
def test_delete_removes_identity_after_commit(kind,firebase):
    actor=user('admin')
    u=user('target')
    p=(StudentProfile.objects.create(user=u,firebase_uid=u.username,student_id='index-target') if kind=='students'
       else StaffProfile.objects.create(user=u,firebase_uid=u.username,role='TUTOR'))
    UserAuthMap.objects.create(user=u,firebase_uid=u.username,role='STUDENT')
    def committed(uid):
        assert not connection.in_atomic_block
        assert uid=='target'
        if kind == 'students':
            assert not User.objects.filter(pk=u.pk).exists()
        else:
            assert User.objects.get(pk=u.pk).is_active is False
    firebase[0].side_effect=committed
    response=client(actor).delete('/api/v1/'+kind+'/'+str(p.pk)+'/')
    assert response.status_code==200
    assert response.data['auth_account_removed'] is True
    firebase[0].assert_called_once_with('target')
    assert not UserAuthMap.objects.filter(firebase_uid='target').exists()

def test_delete_keeps_shared_profile(firebase):
    actor=user('admin')
    p=student('target')
    GuardianProfile.objects.create(user=p.user,firebase_uid='target')
    UserAuthMap.objects.create(user=p.user,firebase_uid='target',role='PARENT')
    response=client(actor).delete(f'/api/v1/students/{p.pk}/')
    assert response.status_code==200
    assert response.data['reason']=='login_kept_shared_profile'
    assert User.objects.filter(pk=p.user_id).exists()
    assert UserAuthMap.objects.filter(firebase_uid='target').exists()
    firebase[0].assert_not_called()

def test_create_then_delete_uses_staff_pk_not_institutional_id(firebase):
    actor=user('admin')
    unrelated=StaffProfile.objects.create(id=71,user=user('unrelated'),firebase_uid='unrelated',role='TUTOR')
    c=client(actor)
    response=post(c,'staff-profiles',[{'id':'71','firebase_uid':'new-staff','email':'new-staff@example.invalid','role':'TUTOR'}])
    assert response.data['created']==1
    pk=response.data['results'][0]['profile_pk']
    assert pk!=71
    assert c.delete(f'/api/v1/staff-profiles/{pk}/').status_code==200
    assert StaffProfile.objects.filter(pk=unrelated.pk).exists()
    assert User.objects.filter(username='unrelated').exists()
    assert User.objects.get(username='new-staff').is_active is False

@pytest.mark.parametrize('missing', [False,True])
def test_delete_firebase_outcome_body(missing,firebase):
    from firebase_admin.auth import UserNotFoundError
    p=student('target')
    UserAuthMap.objects.create(user=p.user,firebase_uid='target',user_doc_id=p.student_id,role='STUDENT')
    firebase[0].side_effect=UserNotFoundError('missing') if missing else RuntimeError('offline')
    response=client(user('admin')).delete(f'/api/v1/students/{p.pk}/')
    assert response.status_code==200
    assert response.data['auth_account_removed'] is missing
    assert response.data['firebase_uid']=='target'
    if not missing: assert response.data['reason']=='auth_delete_failed'

def test_rollback_prevents_external_delete(firebase):
    p=student('target')
    actor=user('admin')
    with patch.object(User,'delete',side_effect=RuntimeError('rollback')):
        with pytest.raises(RuntimeError): client(actor).delete(f'/api/v1/students/{p.pk}/')
    assert StudentProfile.objects.filter(pk=p.pk).exists()
    firebase[0].assert_not_called()

@pytest.mark.parametrize('role',['HOD','Registrar','Student','Parent','Tutor'])
@pytest.mark.parametrize('kind',['students','staff-profiles'])
def test_delete_is_admin_only(role,kind,firebase):
    p=student('target') if kind=='students' else StaffProfile.objects.create(user=user('target'),firebase_uid='target',role='TUTOR')
    response=client(user('actor',role)).delete(f'/api/v1/{kind}/{p.pk}/')
    assert response.status_code==403
    assert type(p).objects.filter(pk=p.pk).exists()
    firebase[0].assert_not_called()

def test_local_auth_does_not_write_firebase_claims(settings,firebase):
    settings.LOCAL_PASSWORD_AUTH_ENABLED=True
    u=user('local','Tutor')
    token=signing.dumps({'username':u.username,'role':'TUTOR'},salt='uniflow.local-password-auth')
    request=APIRequestFactory().get('/',HTTP_AUTHORIZATION='Bearer local:'+token)
    got=LocalDevTokenAuthentication().authenticate(request)
    assert got[0].pk==u.pk
    assert list(u.groups.values_list('name',flat=True))==['Tutor']
    firebase[1].assert_not_called()

@pytest.mark.parametrize('cached',[False,True])
def test_firebase_claim_sync_path_unchanged(cached,firebase):
    u=user('firebase','Tutor')
    if cached: UserAuthMap.objects.create(user=u,firebase_uid=u.username,role='TUTOR')
    firebase[2].return_value={'uid':u.username,'email':u.email,'role':'TUTOR'}
    got=FirebaseAuthentication().authenticate(APIRequestFactory().get('/',HTTP_AUTHORIZATION='Bearer fake'))
    assert got[0].pk==u.pk
    assert firebase[1].call_count==(0 if cached else 1)

def test_parent_me_group_fallback():
    response=client(user('parent','Parent')).get('/api/v1/me/')
    assert response.status_code==200
    assert response.data['role']=='PARENT'

@pytest.mark.parametrize('role',['Registrar','Student','Tutor','Parent'])
def test_registration_completeness_permission(role):
    response=client(user('actor',role)).get('/api/v1/registrations/completeness/?academic_year=2032/2033&semester=1')
    assert response.status_code==(200 if role=='Registrar' else 403)

def test_guardian_own_ward_scope_and_mutation_denial():
    a=GuardianProfile.objects.create(user=user('a','Parent'),firebase_uid='a')
    b=GuardianProfile.objects.create(user=user('b','Parent'),firebase_uid='b')
    ward=student('ward')
    a.wards.add(ward)
    c=client(a.user)
    response=c.get('/api/v1/guardians/dashboard/?guardian=b&student_id=other')
    assert response.status_code==200
    assert [w['student_id'] for w in response.data['wards']]==[ward.student_id]
    assert c.get(f'/api/v1/guardians/{b.pk}/').status_code==404
    data=c.get('/api/v1/guardians/').data
    assert [p['id'] for p in data['results']]==[a.pk]
    for method in ('patch','delete'):
        r=getattr(c,method)(f'/api/v1/guardians/{a.pk}/',{'wards':[]},format='json')
        assert r.status_code==403
    assert c.post('/api/v1/guardians/',{'firebase_uid':'new'},format='json').status_code==403

@pytest.mark.parametrize('role',['Student','Tutor'])
def test_non_guardian_dashboard_has_no_wards(role):
    r=client(user('actor',role)).get('/api/v1/guardians/dashboard/')
    assert r.status_code==404

@pytest.mark.parametrize('role', ['Registrar', 'HOD'])
def test_registration_department_rows_and_hod_scope(role):
    actor=user('actor',role)
    for name in ('Nursing','Midwifery'):
        department=Department.objects.create(name=name,code=name[:3])
        programme=Programme.objects.create(name=name,department=department,award_type='DIPLOMA',duration_years=3)
        p=student(name)
        p.department=name
        p.program=str(programme.pk)
        p.save()
    if role=='HOD':
        StaffProfile.objects.create(user=actor,firebase_uid=actor.username,role='HOD',department='Nursing')
    else:
        AcademicConfig.objects.create(academic_year='2032/2033',semester='1',is_open=True)
        for path in ('academic-config/current/','departments/','programmes/'):
            assert client(actor).get('/api/v1/'+path).status_code==200
    response=client(actor).get('/api/v1/registrations/completeness/?academic_year=2032/2033&semester=1&department=Midwifery' if role=='HOD'
                               else '/api/v1/registrations/completeness/?academic_year=2032/2033&semester=1')
    assert response.status_code==200
    rows=response.data['complete']+response.data['incomplete']
    assert {r['student_id'] for r in rows}==({'id-Nursing'} if role=='HOD' else {'id-Nursing','id-Midwifery'})

@pytest.mark.parametrize('action', ['exam-register','patch'])
def test_registrar_gets_no_other_registration_action(action):
    c=client(user('registrar','Registrar'))
    response=c.patch('/api/v1/registrations/123/',{},format='json') if action=='patch' else c.get('/api/v1/registrations/exam-register/?academic_year=2032/2033&semester=1')
    assert response.status_code==403

def test_postgres_overlapping_student_staff_creation():
    if connection.vendor!='postgresql':
        pytest.skip('OPEN: separate disposable PostgreSQL overlap run; SQLite proves no overlap safety')
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event, Lock
    from django.db import connections
    from api.services import account_service
    actor=user('admin')
    second_entered=Event()
    counter_lock=Lock()
    entered=[]
    real_lock=account_service.creation_lock
    def overlapping_lock():
        with counter_lock:
            entered.append(True)
            order=len(entered)
        if order==2: second_entered.set()
        real_lock()
        if order==1: assert second_entered.wait(5), 'second creator never attempted the lock'
    def create(kind,uid):
        try:
            actor_in_thread=User.objects.get(pk=actor.pk)
            return post(client(actor_in_thread),kind,[{'id':uid,'firebase_uid':uid,'email':'Race@Example.invalid' if kind=='students' else 'race@example.invalid','role':'TUTOR'}]).data
        finally:
            connections.close_all()
    with patch.object(account_service,'creation_lock',side_effect=overlapping_lock):
        with ThreadPoolExecutor(max_workers=2) as pool:
            first=pool.submit(create,'students','student-race')
            second=pool.submit(create,'staff-profiles','staff-race')
            responses=[first.result(timeout=15),second.result(timeout=15)]
    assert sorted(r['created'] for r in responses)==[0,1]
    assert sorted(r['results'][0]['status'] for r in responses)==['created','skipped']
    assert User.objects.filter(email__iexact='race@example.invalid').count()==1
