from datetime import timedelta
from unittest.mock import patch
import pytest
from django.contrib.auth.models import User,Group
from django.utils import timezone
from rest_framework.test import APIClient
from api.models import (Course,CourseOffering,CourseRegistration,StudentProfile,StaffProfile,AcademicConfig,
                        RegistrationClearance,AuditLog,Hold,FeeItem,StudentBill)
from api.services.registration_service import RegistrationService

pytestmark=pytest.mark.django_db

@pytest.fixture
def env():
    admin=User.objects.create_user(username='CR1-admin');admin.groups.add(Group.objects.get_or_create(name='Admin')[0])
    client=APIClient();client.force_authenticate(admin)
    user=User.objects.create_user(username='CR1-student')
    student=StudentProfile.objects.create(user=user,firebase_uid=user.username,student_id='CR1',department='Nursing',level=100)
    courses=[Course.objects.create(code=f'CR1-{n}',title=f'Course {n}',credits=3,department='Nursing') for n in range(2)]
    config=AcademicConfig.objects.create(academic_year='2026/2027',semester='1',is_open=True,fee_gate_open=True)
    return client,student,courses,config

def payload(course,**extra):
    return {'course':course.pk,'semester':'1','year':2026,'level':100,**extra}

@pytest.mark.parametrize('failure',['missing','invalid','scope'])
@pytest.mark.parametrize('update_first',[False,True])
def test_mount_failure_rolls_back_all_rows_and_audits(env,failure,update_first):
    client,student,courses,config=env
    if failure=='scope':
        hod=User.objects.create_user(username='CR1-hod');hod.groups.add(Group.objects.get_or_create(name='HOD')[0])
        StaffProfile.objects.create(user=hod,firebase_uid=hod.username,role='HOD',department='Nursing');client.force_authenticate(hod)
        courses[1].department='Other';courses[1].save()
    original=CourseOffering.objects.create(**payload_model(courses[0])) if update_first else None
    second=payload(courses[1])
    if failure=='missing':second['course']=999999
    if failure=='invalid':second['type']='INVALID'
    before=list(CourseOffering.objects.values());audits=AuditLog.objects.filter(entity_name='CourseOffering').count()
    r=client.post('/api/v1/course-offerings/bulk-mount/',{'offerings':[payload(courses[0],type='ELECTIVE'),second]},format='json')
    assert r.status_code==(403 if failure=='scope' else 400),r.data
    assert list(CourseOffering.objects.values())==before
    assert AuditLog.objects.filter(entity_name='CourseOffering').count()==audits
    assert AuditLog.objects.filter(action='POST').exists()

def payload_model(course):return {'course':course,'semester':'1','year':2026,'level':100,'is_registration_open':True}

def test_bulk_mount_retry_uses_item_payload_and_meta(env):
    client,student,courses,config=env
    existing=CourseOffering.objects.create(**payload_model(courses[0]))
    from django.db.models.query import QuerySet
    real=QuerySet.first;missed=[]
    def first(qs):
        if qs.model is CourseOffering and not missed:
            missed.append(True);return None
        return real(qs)
    with patch.object(QuerySet,'first',first):
        r=client.post('/api/v1/course-offerings/bulk-mount/',{'offerings':[payload(courses[0],type='ELECTIVE')]},format='json')
    assert r.status_code==200,r.data
    existing.refresh_from_db();assert existing.type=='ELECTIVE'
    assert r.data[0]['mount_meta']=={'is_update':True,'previous_tutor_id':None}

@pytest.mark.parametrize('failure',['missing','invalid','scope'])
def test_bulk_open_rollback_and_whitelist(env,failure):
    client,student,courses,config=env
    offerings=[CourseOffering.objects.create(**payload_model(c)) for c in courses]
    if failure=='scope':
        hod=User.objects.create_user(username='CR1-hod');hod.groups.add(Group.objects.get_or_create(name='HOD')[0])
        StaffProfile.objects.create(user=hod,firebase_uid=hod.username,role='HOD',department='Nursing');client.force_authenticate(hod)
        courses[1].department='Other';courses[1].save()
    ids=[o.pk for o in offerings];changes={'is_registration_open':False,'registration_deadline':None}
    if failure=='missing':ids[1]=999999
    if failure=='invalid':changes['type']='ELECTIVE'
    before=list(CourseOffering.objects.values())
    r=client.post('/api/v1/course-offerings/bulk-registration/',{'ids':ids,**changes},format='json')
    assert r.status_code==(403 if failure=='scope' else 400),r.data
    assert list(CourseOffering.objects.values())==before

@pytest.mark.parametrize('deadline',[None,'2000-01-01T00:00:00Z','bad'])
def test_open_requires_future_deadline_server_side(env,deadline):
    client,student,courses,config=env;o=CourseOffering.objects.create(**payload_model(courses[0]))
    r=client.post('/api/v1/course-offerings/bulk-registration/',{'ids':[o.pk],'is_registration_open':True,'registration_deadline':deadline},format='json')
    assert r.status_code==400,r.data
    if deadline is None:assert r.data['detail']=='Please set a registration deadline before opening registration.'
    elif deadline!='bad':assert r.data['detail']=='Registration deadline must be in the future.'

@pytest.mark.parametrize('ids',[[],['bad'],None])
def test_bulk_ids_fail_closed(env,ids):
    client,*_=env
    r=client.post('/api/v1/course-offerings/bulk-registration/',{'ids':ids,'is_registration_open':False},format='json')
    assert r.status_code==400

@pytest.mark.parametrize('role',['Student','Tutor','Registrar','HOD'])
@pytest.mark.parametrize('action',['bulk-mount','bulk-registration'])
def test_bulk_permissions_and_missing_hod_profile(env,role,action):
    client,student,courses,config=env
    u=User.objects.create_user(username='CR1-'+role);u.groups.add(Group.objects.get_or_create(name=role)[0]);client.force_authenticate(u)
    data={'offerings':[payload(courses[0])]} if action=='bulk-mount' else {'ids':[CourseOffering.objects.create(**payload_model(courses[0])).pk],'is_registration_open':False}
    r=client.post('/api/v1/course-offerings/'+action+'/',data,format='json')
    assert r.status_code==403

def test_bulk_success_and_close_clears_deadline(env):
    client,student,courses,config=env
    r=client.post('/api/v1/course-offerings/bulk-mount/',{'offerings':[payload(c) for c in courses]},format='json')
    assert r.status_code==200,r.data
    assert len(r.data)==2 and all(not row['mount_meta']['is_update'] for row in r.data)
    ids=[r['id'] for r in r.data]
    future=(timezone.now()+timedelta(days=1)).isoformat()
    for changes in [dict(is_registration_open=True,registration_deadline=future),dict(is_registration_open=False,registration_deadline=None)]:
        r=client.post('/api/v1/course-offerings/bulk-registration/',{'ids':ids,**changes},format='json');assert r.status_code==200,r.data
    assert not CourseOffering.objects.filter(pk__in=ids,registration_deadline__isnull=False).exists()

@pytest.mark.parametrize('value',['not-a-boolean',None])
def test_bulk_open_validates_boolean_without_changing_rows(env,value):
    client,student,courses,config=env;o=CourseOffering.objects.create(**payload_model(courses[0]))
    r=client.post('/api/v1/course-offerings/bulk-registration/',{'ids':[o.pk],'is_registration_open':value},format='json')
    assert r.status_code==400
    o.refresh_from_db();assert o.is_registration_open

@pytest.mark.parametrize('endpoint',['create','finalize'])
@pytest.mark.parametrize('gate',['denied','pending','closed_config','hold','closed','deadline','late'])
def test_exact_existing_endpoint_gates(env,endpoint,gate):
    client,student,courses,config=env
    o=CourseOffering.objects.create(**payload_model(courses[0]))
    messages={'denied':'Registration denied: Reason','pending':'Late registration requires clearance. Contact your department.',
      'closed_config':'Course registration is not currently open for this semester. Contact the academic office.',
      'hold':'Registration blocked: you have an active hold on your account. Contact administration.'}
    if gate=='denied':RegistrationClearance.objects.create(student=student,academic_config=config,registration_type='REGULAR',status='DENIED',reason='Reason')
    if gate in ('pending','late'):
        config.late_registration_mode=True;config.save()
        if gate=='late':RegistrationClearance.objects.create(student=student,academic_config=config,registration_type='REGULAR',status='CLEARED')
    if gate=='closed_config':config.is_open=False;config.save()
    if gate=='hold':Hold.objects.create(student=student,type='FINANCIAL',reason='Hold',is_active=True)
    if gate=='closed':o.is_registration_open=False;o.save();messages[gate]=f'Course registration is currently closed for {o.course.code}.' if endpoint=='finalize' else 'Course registration is currently closed for this offering.'
    if gate in ('deadline','late'):
        o.registration_deadline=timezone.now()-timedelta(days=1);o.save()
        messages['deadline']=f'The registration deadline for {o.course.code} has passed.' if endpoint=='finalize' else f'The registration deadline for {o.course.code} has passed ({o.registration_deadline.strftime("%Y-%m-%d %H:%M UTC")}).'
    if endpoint=='create':r=client.post('/api/v1/registrations/',{'student':student.pk,'offering':o.pk,'registration_type':'REGULAR'},format='json')
    else:
        with patch('api.services.registration_completeness_service.RegistrationCompletenessService.missing_for_selection',return_value={'missing_courses':[]}):
            r=client.post('/api/v1/registrations/finalize/',{'student':student.pk,'offerings':[o.pk]},format='json')
    if gate=='late':assert r.status_code in (200,201),r.data
    else:assert r.status_code==400 and str(r.data['detail'])==messages[gate],r.data

def test_shared_chain_preserves_per_offering_order(env):
    client,student,courses,config=env
    first=CourseOffering.objects.create(**payload_model(courses[0]),registration_deadline=timezone.now()-timedelta(days=1))
    second=CourseOffering.objects.create(course=courses[1],year=2026,semester='1',level=100,is_registration_open=False)
    service=RegistrationService()
    with pytest.raises(Exception) as caught:service.check_registration_gates(student,'2026_2027_1','REGULAR',[first,second])
    assert caught.value.code=='deadline' and caught.value.offering.pk==first.pk

@pytest.mark.parametrize('endpoint',['create','finalize'])
@pytest.mark.parametrize('gate',['fee_closed','no_bill','unpaid'])
def test_fee_gate_text_unchanged_through_both_endpoints(env,endpoint,gate):
    client,student,courses,config=env;o=CourseOffering.objects.create(**payload_model(courses[0]))
    if gate=='fee_closed':config.fee_gate_open=False;config.save();message='Registration is temporarily locked while fee structures are being finalised. Contact the academic office.'
    else:
        FeeItem.objects.create(name='Fee',semester_id='2026_2027_1',amount=100,is_active=True)
        message='No fee record has been generated for your account this semester. Contact the finance office to have your bill issued.'
        if gate=='unpaid':
            StudentBill.objects.create(student=student,semester_id='2026_2027_1',total_amount=100,paid_amount=0,outstanding_amount=100,status='PARTIAL')
            message="Registration blocked. Your bill status is 'PARTIAL'. Please clear your outstanding balance before registering."
    url='/api/v1/registrations/' if endpoint=='create' else '/api/v1/registrations/finalize/'
    data={'student':student.pk,'offering':o.pk,'registration_type':'REGULAR'} if endpoint=='create' else {'student':student.pk,'offerings':[o.pk]}
    real=RegistrationService.check_registration_gates
    with patch.object(RegistrationService,'check_registration_gates',autospec=True,side_effect=real) as shared:
        response=client.post(url,data,format='json')
    assert shared.call_count==1
    assert response.status_code==400 and str(response.data['detail'])==message,response.data

def test_retry_then_later_failure_restores_original_and_audits(env):
    client,student,courses,config=env
    existing=CourseOffering.objects.create(**payload_model(courses[0]))
    from django.db.models.query import QuerySet
    real=QuerySet.first;missed=[]
    def first(qs):
        if qs.model is CourseOffering and not missed:missed.append(True);return None
        return real(qs)
    before=list(AuditLog.objects.filter(entity_name='CourseOffering').values())
    with patch.object(QuerySet,'first',first):
        r=client.post('/api/v1/course-offerings/bulk-mount/',{'offerings':[payload(courses[0],type='ELECTIVE'),{**payload(courses[1]),'course':999999}]},format='json')
    assert r.status_code==400
    existing.refresh_from_db();assert existing.type=='CORE'
    assert list(AuditLog.objects.filter(entity_name='CourseOffering').values())==before
    assert AuditLog.objects.filter(action='POST').exists()

@pytest.mark.parametrize('action',['bulk-mount','bulk-registration'])
def test_bulk_actions_have_unpaginated_schema(action):
    from api.views.academics import CourseOfferingViewSet
    method=getattr(CourseOfferingViewSet,action.replace('-','_'))
    assert method.kwargs.get('pagination_class','missing') is None

@pytest.mark.parametrize('action',['bulk-mount','bulk-registration'])
def test_bulk_actions_reject_more_than_500_items_before_writes(env,action):
    client,student,courses,config=env
    data={'offerings':[payload(courses[0])]*501} if action=='bulk-mount' else {'ids':[999999]*501,'is_registration_open':False}
    r=client.post('/api/v1/course-offerings/'+action+'/',data,format='json')
    assert r.status_code==400
    assert ('offerings' if action=='bulk-mount' else 'ids') in r.data
    assert CourseOffering.objects.count()==0
