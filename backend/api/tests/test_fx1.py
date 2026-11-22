from datetime import date
import pytest
from django.contrib.auth.models import User, Group
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient
from api.models import (Department,Programme,ProgrammeCourse,AcademicSession,Semester,AcademicConfig,
    Course,CourseOffering,CourseRegistration,StudentProfile,StaffProfile,Hold,AcademicResult,AuditLog,GpaSnapshot)
from api.services.automation_service import AutomationService
from .test_debarment_automation import _make_posting,_record_absences

pytestmark=pytest.mark.django_db

def actor(name,role,department=None):
    u=User.objects.create_user(username=name);u.groups.add(Group.objects.get_or_create(name=role)[0])
    if department is not None:StaffProfile.objects.create(user=u,firebase_uid=name,role=role.upper(),department=department)
    c=APIClient();c.force_authenticate(u);return u,c

@pytest.fixture
def env():
    admin,c=actor('FX-admin','Admin')
    dep=Department.objects.create(name='Nursing',code='FXN')
    programme=Programme.objects.create(name='FX Nursing',department=dep,award_type='DIPLOMA',duration_years=3)
    session=AcademicSession.objects.create(start_year=2026,label='2026/2027')
    sem=Semester.objects.create(academic_session=session,sequence=1,semester_number=1,semester_type='REGULAR',label='S1')
    course=Course.objects.create(code='FX101',title='FX Course',credits=3,department=dep.name)
    ProgrammeCourse.objects.create(programme=programme,course=course,level_id=100,semester_number=1,is_compulsory=True)
    AcademicConfig.objects.create(academic_year='2026/2027',semester='1',is_open=True,absence_debarment_threshold=1)
    return c,programme,sem,course

def student(sid,p):
    u=User.objects.create_user(username=sid)
    return StudentProfile.objects.create(user=u,student_id=sid,firebase_uid=sid,program=str(p.pk),department=p.department.name,level=100,current_programme_year=1)

@pytest.mark.parametrize('endpoint',['preview','bulk-mount'])
@pytest.mark.parametrize('case',['own','other','blank','missing','admin','dual','mixed','unknown'])
def test_programme_scope(env,endpoint,case):
    admin,p,sem,course=env
    u,c=actor('FX-hod','HOD',None if case=='missing' else ('' if case=='blank' else ('nUrSiNg' if case=='mixed' else 'Nursing')))
    if case=='admin':c=admin
    if case=='dual':u.groups.add(Group.objects.get_or_create(name='Admin')[0])
    if case in ('other','admin','dual'):
        p.department=Department.objects.create(name='Other',code='FXO');p.save()
    pid=999999 if case=='unknown' else p.pk
    r=c.post('/api/v1/mounting/'+endpoint+'/',{'programme_id':pid,'semester_id':sem.pk,'level':100},format='json')
    expected=403 if case=='other' else (400 if case in ('blank','missing','unknown') else 200)
    assert r.status_code==expected,r.data
    if case=='other':assert str(r.data['detail'])=='This programme belongs to another department.'
    if case in ('blank','missing'):assert 'HOD account has no department assigned.' in str(r.data)
    if expected!=200 or endpoint=='preview':assert not CourseOffering.objects.exists()

@pytest.mark.parametrize('role',['Admin','HOD'])
@pytest.mark.parametrize('dry',[True,False])
def test_clone_semester_admin_only(env,role,dry):
    _,p,src,_=env;_,c=actor('FX-cloner',role,'Nursing')
    s=AcademicSession.objects.create(start_year=2027,label='2027/2028')
    target=Semester.objects.create(academic_session=s,sequence=1,semester_number=1,semester_type='REGULAR',label='S1')
    r=c.post('/api/v1/mounting/clone-semester/',{'source_semester_id':src.pk,'target_semester_id':target.pk,'dry_run':dry},format='json')
    assert r.status_code==(200 if role=='Admin' else 403),r.data
    if role=='HOD':assert not AcademicConfig.objects.filter(academic_year='2027/2028').exists()

@pytest.mark.parametrize('hod',[False,True])
def test_exam_register_unique_scoped_exam_holds(env,hod):
    c,p,sem,course=env
    offering=CourseOffering.objects.create(course=course,year=2026,semester='1',level=100,programme_id=str(p.pk))
    rows=[student('FX-'+str(i),p) for i in range(6)]
    for s in rows:CourseRegistration.objects.create(student=s,offering=offering)
    for s,actions,active in [(rows[1],['EXAM'],True),(rows[1],['EXAM_ENTRY'],True),(rows[2],['ALL'],True),(rows[3],['EXAM'],False),(rows[4],['REGISTRATION'],True)]:
        Hold.objects.create(student=s,type='ACADEMIC',reason='PRIVATE',blocked_actions=actions,is_active=active)
    _record_absences(_make_posting(),rows[0],1);AutomationService().apply_debarment_holds()
    assert Hold.objects.filter(student=rows[0],blocked_actions=['EXAM_ENTRY']).exists()
    dep=Department.objects.create(name='Foreign',code='FXF');foreign_p=Programme.objects.create(name='Foreign',department=dep,award_type='DIPLOMA')
    foreign=student('FX-FOREIGN',foreign_p)
    fc=Course.objects.create(code='FX201',title='Foreign',credits=3,department='Foreign')
    ProgrammeCourse.objects.create(programme=foreign_p,course=fc,level_id=100,semester_number=1,is_compulsory=True)
    fo=CourseOffering.objects.create(course=fc,year=2026,semester='1',level=100,programme_id=str(foreign_p.pk))
    CourseRegistration.objects.create(student=foreign,offering=fo)
    Hold.objects.create(student=foreign,type='ACADEMIC',reason='PRIVATE-FOREIGN',blocked_actions=['EXAM'])
    if hod:_,c=actor('FX-exam-hod','HOD','Nursing')
    r=c.get('/api/v1/registrations/exam-register/?academic_year=2026/2027&semester=1')
    assert r.status_code==200,r.data
    assert {x['student_pk'] for x in r.data['students']}=={s.pk for s in rows[3:]}
    assert r.data['summary']['held_off']==(3 if hod else 4)
    assert len(r.data['held_off'])==r.data['summary']['held_off']
    assert 'reason' not in str(r.data['held_off']).lower()
    assert 'PRIVATE' not in str(r.data['held_off'])
    assert r.data['courses']==[{'code':'FX101','title':'FX Course'}]
    if hod:assert 'FX-FOREIGN' not in str(r.data)

MODES=['CURRENT_STUDENT','ALUMNI_WITH_SCORES','ALUMNI_SERVICE_ONLY']
def csv(mode,ids,p):
    if mode=='ALUMNI_SERVICE_ONLY':return 'Student ID,Student Name,Email,Programme Code\n'+'\n'.join(f'{sid},Test Person,test@example.com,FXN' for sid in ids)
    header='Student ID,Student Name,Email,Programme Code,Level,Current Programme Year,Academic Year,Semester,Course Code,Course Title,Credit Hours,Total Score,Registration Type (REGULAR/RESIT/TRAIL),Attempt Number'
    return header+'\n'+'\n'.join(f'{sid},Test Person,test@example.com,FXN,100,1,2026/2027,1,FX101,FX Course,3,72,REGULAR,1' for sid in ids)
def post(c,action,mode,ids,p):
    return c.post('/api/v1/results/historical-import'+action+'/',{'mode':mode,'file':SimpleUploadedFile('fx.csv',csv(mode,ids,p).encode(),content_type='text/csv')},format='multipart')

@pytest.mark.parametrize('mode',MODES)
def test_import_reuses_case_insensitive_profile(env,mode):
    c,p,*_=env;s=student('nmc/21/001',p);before=StudentProfile.objects.count()
    v=post(c,'-validate',mode,['NMC/21/001'],p);assert v.status_code==200 and v.data['valid_rows']==1,v.data
    r=post(c,'',mode,['NMC/21/001'],p);assert r.status_code==200,r.data
    assert StudentProfile.objects.count()==before
    assert r.data['students_created']==0
    if mode!='ALUMNI_SERVICE_ONLY':assert AcademicResult.objects.filter(student=s).count()==1

@pytest.mark.parametrize('mode',MODES)
def test_import_ambiguous_id_rejects_only_that_row(env,mode):
    c,p,*_=env;a=student('nmc/21/001',p);b=student('NMC/21/001',p)
    before=StudentProfile.objects.count()
    v=post(c,'-validate',mode,['NMC/21/001','FX-CLEAN'],p)
    assert v.status_code==200 and v.data['valid_rows']==1,v.data
    assert v.data['errors'][0]['message']=='Student ID matches more than one student; fix the records first.'
    assert StudentProfile.objects.count()==before
    r=post(c,'',mode,['NMC/21/001','FX-CLEAN'],p);assert r.status_code==200,r.data
    assert r.data['errors']==v.data['errors']
    assert not AcademicResult.objects.filter(student__in=[a,b]).exists()
    assert StudentProfile.objects.filter(student_id='FX-CLEAN').exists()

@pytest.mark.parametrize('mode',MODES)
def test_validate_new_valid_id_writes_nothing(env,mode):
    c,p,*_=env;before=(User.objects.count(),StudentProfile.objects.count(),AcademicResult.objects.count(),CourseOffering.objects.count())
    r=post(c,'-validate',mode,['FX-NEW'],p);assert r.status_code==200 and r.data['valid_rows']==1,r.data
    assert before==(User.objects.count(),StudentProfile.objects.count(),AcademicResult.objects.count(),CourseOffering.objects.count())

def test_browser_snapshot_payload_is_not_a_student_fk(env):
    c,p,*_=env;s=student('FX-GPA',p)
    r=c.post('/api/v1/gpa-snapshots/save-snapshot/',{'student_id':s.student_id,'cgpa':3.0,'credits_attempted':3},format='json')
    assert r.status_code==404,r.data
    assert not GpaSnapshot.objects.exists()
