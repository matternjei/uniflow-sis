"""FX3 real request regressions; SQLite labels are established by baseline output."""
from contextlib import contextmanager
from importlib import import_module
from unittest.mock import patch

import pytest
from django.apps import apps
from django.contrib.auth.models import Group, Permission, User
from django.contrib.contenttypes.models import ContentType
from django.db import connection
from django.db.models import QuerySet
from django.forms.models import model_to_dict
from django.test import Client, override_settings
from django.urls import reverse
from rest_framework.test import APIClient

from api.models import (AcademicConfig, AcademicResult, AcademicSession, AppNotification, AuditLog,
    ClearanceRecord, ClinicalSkillLog, Course, CourseOffering, CourseRegistration, Department,
    GradeScale, GraduationRecord, Programme, ProgrammeCourse, Semester, StaffProfile,
    StudentProfile, TutorAssessment)
from api.services.result_service import ResultService
from api.services.resit_scope import service_source_offering_ids

pytestmark = pytest.mark.django_db
PERIOD = '2024_2025_1'


@pytest.fixture
def env():
    if not GradeScale.objects.exists():
        import_module('api.migrations.0017_transcript_foundations').seed_grade_scales(apps, None)
    def actor(name, role):
        user = User.objects.create_user(username=name, is_staff=True, is_superuser=role=='Admin')
        group = Group.objects.get_or_create(name=role)[0]; user.groups.add(group)
        ct = ContentType.objects.get_or_create(app_label='api', model='uniflow_permission')[0]
        for code in ['results.enter_ca', 'results.enter_exam', 'results.approve_dept', 'results.return', 'results.approve_principal']:
            if role == 'Tutor' and code != 'results.enter_ca': continue
            group.permissions.add(Permission.objects.get_or_create(content_type=ct, codename=code, defaults={'name':code})[0])
        return user
    admin, hod, tutor = actor('fx3-admin','Admin'), actor('fx3-hod','HOD'), actor('fx3-tutor','Tutor')
    StaffProfile.objects.create(user=hod, firebase_uid=hod.username, role='HOD', department='FX3')
    dep = Department.objects.create(name='FX3', code='FX3')
    programme = Programme.objects.create(name='FX3 Diploma', department=dep, duration_years=3, award_type='DIPLOMA')
    session = AcademicSession.objects.create(start_year=2024, label='2024/2025', bypass_attendance_check=True)
    semester = Semester.objects.create(academic_session=session, sequence=1, semester_number=1)
    students=[]
    for i in range(4):
        u=User.objects.create_user(username=f'FX3-S{i}')
        students.append(StudentProfile.objects.create(user=u, student_id=u.username, firebase_uid=u.username,
            department='FX3', program=str(programme.pk), level=100))
    offerings=[]
    for code in ['FX3A','FX3B']:
        course=Course.objects.create(code=code, title=code, credits=3, department='FX3')
        ProgrammeCourse.objects.create(programme=programme, course=course, level_id=100, semester_number=1)
        offering=CourseOffering.objects.create(course=course, tutor=tutor, year=2024, semester='1', level=100, programme_id=str(programme.pk))
        offerings.append(offering)
        for student in students: CourseRegistration.objects.create(student=student, offering=offering)
    client=APIClient();client.force_authenticate(admin)
    return dict(admin=admin, hod=hod, tutor=tutor, students=students, offerings=offerings, semester=semester, session=session, client=client)


def row(e, student=0, offering=0, **changes):
    o=e['offerings'][offering]
    return AcademicResult.objects.create(**dict(student=e['students'][student], course_code=o.course.code,
        mount_id=str(o.pk), semester_id=PERIOD, status='SUBMITTED', exam_score=80, score=80,
        exam_entered=True, **changes))


def record(e, student=0, offering=0, **changes):
    o=e['offerings'][offering]
    return {**dict(student=e['students'][student].pk, course_code=o.course.code, semester_id=PERIOD,
                   mount_id=str(o.pk), quiz_score=70), **changes}


def post(e, route, data):
    return e['client'].post('/api/v1/results/'+route+'/', data, format='json')


@contextmanager
def trace():
    events=[]; lock=QuerySet.select_for_update
    def outer_block():
        return next((block for block in connection.atomic_blocks if not block._from_testcase),None)
    def locked(qs,*args,**kwargs):
        events.append(('lock',qs.model.__name__,kwargs,connection.in_atomic_block,outer_block()))
        return lock(qs,*args,**kwargs)
    def execute(run,sql,params,many,context):
        events.append(('sql',sql,connection.in_atomic_block,outer_block())); return run(sql,params,many,context)
    with patch.object(QuerySet,'select_for_update',locked), connection.execute_wrapper(execute): yield events


def before_write(events, table='api_academicresult'):
    locks=[i for i,event in enumerate(events) if event[0]=='lock' and event[1]=='StudentProfile']
    writes=[i for i,event in enumerate(events) if event[0]=='sql' and table in event[1]
            and event[1].lstrip().split(' ',1)[0] in ('UPDATE','DELETE','INSERT')]
    assert locks and writes and min(locks)<min(writes), events
    transaction_writes=[i for i,event in enumerate(events) if event[0]=='sql'
        and (event[1].lstrip().split(' ',1)[0] in ('UPDATE','DELETE') or i in writes)]
    assert events[min(locks)][3] and all(events[i][2] for i in transaction_writes)
    prelock_block=events[min(locks)][4]
    assert prelock_block is not None
    assert all(events[i][3] is prelock_block for i in transaction_writes), 'Student prelock and writes must share the outer transaction'


@pytest.mark.parametrize('field,value,maximum', [('semester_id','x'*31,30),('course_code','x'*21,20),
    ('mount_id','9'*101,100),('mount_id','²'*101,100),('submitted_by','u'*151,150),('registration_type','x'*21,20)])
@pytest.mark.parametrize('existing',[False,True])
def test_t1_final_string_limits_continue_batch(env,field,value,maximum,existing):
    e=env
    if existing: row(e)
    before=list(AcademicResult.objects.filter(student=e['students'][0]).values())
    response=post(e,'bulk-upload',{'records':[record(e,**{field:value}),record(e,student=1)]})
    assert response.status_code==200,response.data
    assert response.data['errors']==[f'Row 1: {field} is longer than {maximum} characters.']
    assert list(AcademicResult.objects.filter(student=e['students'][0]).values())==before
    assert AcademicResult.objects.filter(student=e['students'][1]).count()==1


@pytest.mark.parametrize('mount',['legacy-id','²'])
def test_t1_short_mount_uses_existing_course_fallback(env,mount):
    response=post(env,'bulk-upload',{'records':[record(env,mount_id=mount)]})
    assert response.status_code==200 and response.data['errors']==[],response.data
    assert AcademicResult.objects.get(student=env['students'][0]).mount_id==mount


def test_s1_uploaded_non_ascii_digit_mount_publishes(env):
    response=post(env,'bulk-upload',{'records':[record(env,mount_id='²',midsem_score=75,exam_score=80,status='SUBMITTED')]})
    assert response.status_code==200 and response.data['errors']==[],response.data
    result=AcademicResult.objects.get(student=env['students'][0])
    for route in ['dept-approve','principal-approve']:
        response=post(env,route,{'ids':[result.pk]})
        assert response.status_code==200,response.data
    response=post(env,'publish',{'ids':[result.pk]})
    assert response.status_code==200,response.data
    assert response.data=={'published':1,'failed':[]}
    result.refresh_from_db()
    assert result.status=='PUBLISHED' and result.mount_id=='²'


def test_s1_stored_non_ascii_digit_mount_historical_stamp(env):
    from api.views.results import AcademicResultViewSet
    result=row(env)
    AcademicResult.objects.filter(pk=result.pk).update(mount_id='²')
    result.refresh_from_db()
    AcademicResultViewSet()._stamp_historical_result(result)
    result.refresh_from_db()
    assert result.grade_letter=='A' and result.grade_point==4
    assert result.mount_id=='²'


def test_t1_derived_grade_and_status_refusal_unchanged(env):
    response=post(env,'bulk-upload',{'records':[record(env,grade='BAD'*100,exam_score=80),record(env,student=1,status='BAD'*100)]})
    assert response.status_code==200
    assert AcademicResult.objects.get(student=env['students'][0]).grade in ['A','B+','B','C+','C','D+','D','E']
    assert len(response.data['errors'])==1 and 'not writable via bulk_upload' in response.data['errors'][0]


@pytest.mark.parametrize('route,auto', [('dept-approve',False),('dept-return',False),('principal-approve',False),('principal-approve',True)])
def test_t2_status_writers_prelock_students(env,route,auto):
    r=row(env)
    if route=='principal-approve': AcademicResult.objects.filter(pk=r.pk).update(status='DEPT_APPROVED')
    AcademicConfig.objects.create(academic_year='2024/2025',semester='1',auto_publish_on_final_approval=auto)
    data={'ids':[r.pk]}
    if route=='dept-approve':data['edits']=[{'id':r.pk,'quiz_score':60}]
    with trace() as events: response=post(env,route,data)
    assert response.status_code==200,response.data
    before_write(events)
    r.refresh_from_db()
    assert r.status=={'dept-approve':'DEPT_APPROVED','dept-return':'DEPT_RETURNED','principal-approve':'PUBLISHED' if auto else 'PRINCIPAL_APPROVED'}[route]


def test_t2_cross_department_refusal_never_locks_students(env):
    r=row(env); Course.objects.filter(pk=env['offerings'][0].course_id).update(department='OTHER')
    env['client'].force_authenticate(env['hod'])
    with trace() as events: response=post(env,'dept-approve',{'ids':[r.pk]})
    assert response.status_code==403
    assert not any(v[0]=='lock' and v[1]=='StudentProfile' for v in events)


def test_t3b_real_notification_insert_failure_preserves_return_and_rolls_back_notifications(env):
    first=row(env,submitted_by='short-tutor-a'); second=row(env,student=1,submitted_by='short-tutor-b')
    create=AppNotification.objects.create; count=0
    def failing_create(**values):
        nonlocal count
        count+=1
        if count==2: values['user_id']=None
        return create(**values)
    before=AppNotification.objects.count()
    with patch.object(AppNotification.objects,'create',side_effect=failing_create):
        response=post(env,'dept-return',{'ids':[first.pk,second.pk],'reason':'Correct scores'})
    assert response.status_code==200 and count==2
    assert set(AcademicResult.objects.filter(pk__in=[first.pk,second.pk]).values_list('status',flat=True))=={'DEPT_RETURNED'}
    assert AppNotification.objects.count()==before
    assert AuditLog.objects.filter(action='POST',entity_id='/api/v1/results/dept-return/').exists()


@pytest.mark.parametrize('model,field', [(AuditLog,'user_id'),(AppNotification,'user_id'),(AcademicResult,'submitted_by'),
    (AcademicResult,'returned_by'),(ClinicalSkillLog,'signed_off_by'),(ClearanceRecord,'initiated_by'),
    (GraduationRecord,'graduated_by'),(TutorAssessment,'tutor_id')])
def test_t4_username_field_capacity(model,field):
    assert model._meta.get_field(field).max_length==150


def test_t4_long_return_identities_stored_in_full(env):
    user=env['admin'];user.username='h'*150;user.save(update_fields=['username'])
    r=row(env,submitted_by='t'*150)
    response=post(env,'dept-return',{'ids':[r.pk]})
    assert response.status_code==200
    r.refresh_from_db();assert r.returned_by==user.username and r.status=='DEPT_RETURNED'
    assert AppNotification.objects.get(title='Results returned for correction').user_id=='t'*150


@pytest.mark.parametrize('action',['full_reset','full_academic_reset'])
def test_t5_reset_locks_before_first_delete(env,action):
    row(env)
    with override_settings(ENVIRONMENT='test'),trace() as events:
        response=env['client'].post('/api/v1/system/reset/',{'action':action},format='json')
    assert response.status_code==200,response.data
    locks=[i for i,v in enumerate(events) if v[0]=='lock' and v[1]=='StudentProfile']
    deletes=[i for i,v in enumerate(events) if v[0]=='sql' and v[1].lstrip().startswith('DELETE')]
    assert locks and deletes and min(locks)<min(deletes)


def test_integrity_purge_prelocks_real_student_before_result_delete(env):
    orphan=row(env)
    AcademicResult.objects.filter(pk=orphan.pk).update(course_code='FX3-MISSING')
    with trace() as events:
        response=env['client'].post(reverse('system-integrity-purge'),{},format='json')
    assert response.status_code==200,response.data
    before_write(events)
    assert not AcademicResult.objects.filter(pk=orphan.pk).exists()
    assert StudentProfile.objects.filter(pk=orphan.student_id).exists()


def test_mark_viewed_prelocks_before_multi_result_update(env):
    first=row(env)
    second=row(env,offering=1)
    AcademicResult.objects.filter(pk__in=[first.pk,second.pk]).update(status='PUBLISHED')
    env['client'].force_authenticate(env['students'][0].user)
    with trace() as events:
        response=post(env,'mark-viewed',{'student_id':env['students'][0].student_id})
    assert response.status_code==200,response.data
    before_write(events)
    assert response.data['marked']==2
    assert not AcademicResult.objects.filter(pk__in=[first.pk,second.pk],is_viewed=False).exists()


def test_t6_foreign_rows_do_not_prelock_students_and_keep_error_order(env):
    owned=env['offerings'][0]; foreign=env['offerings'][1]
    foreign.tutor=env['hod'];foreign.save()
    env['client'].force_authenticate(env['tutor'])
    missing_pk=max(student.pk for student in env['students'])+1000
    records=[{**record(env,offering=1),'student':missing_pk}]+[record(env,student=i,offering=1) for i in range(3)]+[record(env,student=3)]
    original=ResultService.lock_students
    with patch.object(ResultService,'lock_students',wraps=original) as locked:
        response=post(env,'bulk-upload',{'records':records})
    assert response.status_code==200,response.data
    assert set(locked.call_args.kwargs['pks'])=={env['students'][3].pk}
    assert response.data['errors']==[f'Row 1: Student not found (pk={missing_pk}, id=None)']+[
        f'Row {i+2}: {foreign.course.code} — you are not the assigned tutor for this course offering. Only the assigned tutor may upload results.' for i in range(3)]
    assert response.data['created']==1


def test_t6_reassignment_during_lock_selection_waits_for_next_upload(env):
    foreign=env['offerings'][1];foreign.tutor=env['hod'];foreign.save()
    env['client'].force_authenticate(env['tutor']); original=ResultService.lock_students
    def reassign(**kwargs):
        students=original(**kwargs)
        CourseOffering.objects.filter(pk=foreign.pk).update(tutor=env['tutor'])
        return students
    with patch.object(ResultService,'lock_students',side_effect=reassign):
        response=post(env,'bulk-upload',{'records':[record(env,offering=1)]})
    assert response.status_code==200 and response.data['created']==0,response.data
    assert 'not the assigned tutor' in response.data['errors'][0]


def test_t7_none_range_resit_scope(env):
    r=row(env);o=env['offerings'][0];Course.objects.filter(pk=o.course_id).update(department='SERVICE')
    with patch.object(connection.ops,'integer_field_range',return_value=(None,None)):
        sources,skipped=service_source_offering_ids(env['semester'],'FX3',AcademicResult.objects.filter(pk=r.pk))
    assert sources=={o.pk} and skipped==0


def test_t7_none_range_course_ids_guard(env):
    with patch.object(connection.ops,'integer_field_range',return_value=(None,None)):
        response=env['client'].get('/api/v1/class-schedules/',{'course_ids':'9'*100})
    assert response.status_code==200
    assert (response.data.get('results',[]) if isinstance(response.data,dict) else response.data)==[]


def test_t8_plain_lock_strength_guard(env):
    r=row(env)
    with trace() as events:
        ResultService.lock_students(pks=[r.student_id]); ResultService.lock_students_for_results([r.pk])
    locks=[v for v in events if v[0]=='lock' and v[1]=='StudentProfile']
    assert len(locks)==2 and all(not v[2].get('no_key',False) for v in locks)


def test_account_deletion_prelocks_student_before_user(env):
    r=row(env)
    with trace() as events: response=env['client'].delete(f'/api/v1/students/{r.student_id}/')
    assert response.status_code==200,response.data
    locks=[v[1] for v in events if v[0]=='lock']
    assert locks.index('StudentProfile')<locks.index('User')


def test_single_promotion_locks_only_self(env):
    from api.services.promotion_service import PromotionService
    s=env['students'][0]
    with patch.object(PromotionService,'_student_plan_row',return_value={'action':'skip','reason':'test','student':s}),trace() as events:
        PromotionService().promote_student(s,env['session'].pk)
    lock=next(v for v in events if v[0]=='lock' and v[1]=='StudentProfile')
    assert lock[2].get('of')==('self',)


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize('model',['studentprofile','academicresult'])
@pytest.mark.parametrize('bulk',[False,True])
def test_t9_real_admin_deletion_prelocks_inside_own_transaction(env,model,bulk):
    r=row(env);s=env['students'][0];user_pk=s.user_id
    client=Client();client.force_login(env['admin'])
    pk=s.pk if model=='studentprofile' else r.pk
    with trace() as events:
        if bulk:
            response=client.post(reverse('admin:api_'+model+'_changelist'),{'action':'delete_selected','_selected_action':[pk],'post':'yes'})
        else:response=client.post(reverse('admin:api_'+model+'_delete',args=[pk]),{'post':'yes'})
    assert response.status_code==302
    before_write(events)
    assert not AcademicResult.objects.filter(pk=r.pk).exists()
    assert User.objects.filter(pk=user_pk).exists()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize('mode',['draft-add','published-add','reassign'])
def test_t9_admin_save_prelocks_proposed_and_stored_owner(env,mode):
    o=env['offerings'][0];old=env['students'][1];new=env['students'][0]
    obj=(row(env,student=1) if mode=='reassign' else AcademicResult(student=new,course_code=o.course.code,
        mount_id=str(o.pk),semester_id=PERIOD,exam_score=80,score=80,exam_entered=True))
    obj.student=new;obj.status='PUBLISHED' if mode=='published-add' else 'DRAFT'
    data={key:('' if value is None else value) for key,value in model_to_dict(obj).items()};data['_save']='Save'
    client=Client();client.force_login(env['admin'])
    route=reverse('admin:api_academicresult_change',args=[obj.pk]) if obj.pk else reverse('admin:api_academicresult_add')
    original=ResultService.lock_students
    with patch.object(ResultService,'lock_students',wraps=original) as locked,trace() as events:
        response=client.post(route,data)
    assert response.status_code==302, getattr(response,'context_data',None)
    assert locked.call_count>=1
    assert set(locked.call_args.kwargs['pks'])==({old.pk,new.pk} if mode=='reassign' else {new.pk})
    before_write(events)
