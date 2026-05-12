from decimal import Decimal

import pytest
from django.contrib.auth.models import Group, User
from django.urls import reverse
from rest_framework.test import APIClient

from api.models import (
    AcademicResult,
    AuditLog,
    Course,
    StaffProfile,
    StudentProfile,
    UserAuthMap,
)


@pytest.fixture
def api_client():
    return APIClient()


def make_admin():
    user = User.objects.create_user(username='integrity-admin', password='password')
    group, _ = Group.objects.get_or_create(name='Admin')
    user.groups.add(group)
    return user


def make_student(student_id='S-INT-1', firebase_uid='student-int-1'):
    user = User.objects.create_user(
        username=firebase_uid,
        password='password',
        email=f'{firebase_uid}@example.com',
    )
    return StudentProfile.objects.create(
        user=user,
        firebase_uid=firebase_uid,
        student_id=student_id,
        sex='FEMALE',
    )


@pytest.mark.django_db
def test_system_integrity_scan_requires_admin(api_client):
    api_client.force_authenticate(user=User.objects.create_user(username='not-admin'))

    response = api_client.get(reverse('system-integrity-scan'))

    assert response.status_code == 403


@pytest.mark.django_db
def test_system_integrity_scan_reports_real_counts(api_client):
    student = make_student()
    Course.objects.create(code='NUR-OK', title='Valid Course', credits=3)
    AcademicResult.objects.create(
        student=student,
        course_code='NUR-OK',
        status='PUBLISHED',
        score=80,
        exam_score=80,
        grade_letter='A',
        grade_point=Decimal('4.00'),
    )
    AcademicResult.objects.create(
        student=student,
        course_code='MISSING-101',
        status='PUBLISHED',
        score=50,
        exam_score=50,
        grade_letter='D',
        grade_point=Decimal('1.00'),
    )
    UserAuthMap.objects.create(firebase_uid='ghost-auth-map', role='STUDENT')
    User.objects.create_user(username='dup-email-a', email='dup@example.com')
    User.objects.create_user(username='dup-email-b', email='dup@example.com')
    staff_user = User.objects.create_user(username='staff-conflict', email='staff-conflict@example.com')
    StaffProfile.objects.create(
        user=staff_user,
        firebase_uid=student.firebase_uid,
        role='TUTOR',
        department='Nursing',
        sex='MALE',
    )

    api_client.force_authenticate(user=make_admin())
    response = api_client.get(reverse('system-integrity-scan'))

    assert response.status_code == 200
    data = response.data
    assert data['counts']['orphaned_results'] == 1
    assert data['orphaned_results'] == [f'{student.student_id}:MISSING-101:NO_SEMESTER']
    assert data['duplicate_emails'] == ['dup@example.com']
    assert student.firebase_uid in data['identity_conflicts']
    assert 'ghost-auth-map' in data['missing_profile_mappings']
    assert student.firebase_uid in data['missing_auth_mappings']


@pytest.mark.django_db
def test_system_integrity_purge_deletes_only_safe_ghost_records_and_audits(api_client):
    student = make_student()
    Course.objects.create(code='NUR-OK', title='Valid Course', credits=3)
    valid_result = AcademicResult.objects.create(
        student=student,
        course_code='NUR-OK',
        status='PUBLISHED',
        score=80,
        exam_score=80,
        grade_letter='A',
        grade_point=Decimal('4.00'),
    )
    orphaned_result = AcademicResult.objects.create(
        student=student,
        course_code='MISSING-101',
        status='PUBLISHED',
        score=50,
        exam_score=50,
        grade_letter='D',
        grade_point=Decimal('1.00'),
    )
    UserAuthMap.objects.create(firebase_uid='ghost-auth-map', role='STUDENT')

    api_client.force_authenticate(user=make_admin())
    response = api_client.post(reverse('system-integrity-purge'), data={})

    assert response.status_code == 200
    assert response.data['deleted_count'] == 2
    assert AcademicResult.objects.filter(pk=valid_result.pk).exists()
    assert not AcademicResult.objects.filter(pk=orphaned_result.pk).exists()
    assert not UserAuthMap.objects.filter(firebase_uid='ghost-auth-map').exists()
    assert AuditLog.objects.filter(action='SYSTEM_INTEGRITY_PURGE').exists()
