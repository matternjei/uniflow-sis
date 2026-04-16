"""
Phase 3 tests: demotion endpoint
Covers the two cases not tested in test_transcript_view.py:
  - Demoting a student already at year 1 returns 400
  - Successful demotion writes an AuditLog entry
"""

import pytest
from django.urls import reverse
from rest_framework.test import APIClient
from django.contrib.auth.models import User, Group
from api.models import (
    AcademicSession, AcademicConfig, StudentProfile, AuditLog,
)


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def admin_client(api_client):
    admin = User.objects.create_superuser(
        username="admin_demote_extra", password="password", email="admin_d@test.com"
    )
    group, _ = Group.objects.get_or_create(name='Admin')
    admin.groups.add(group)
    api_client.force_authenticate(user=admin)
    return api_client, admin


@pytest.fixture
def student_at_year_1():
    user = User.objects.create_user(username="stu_yr1_test", password="password")
    return StudentProfile.objects.create(
        user=user,
        student_id="STU_DEMOTE1",
        firebase_uid="stu_yr1_test",
        current_programme_year=1,
    )


@pytest.fixture
def student_at_year_2():
    user = User.objects.create_user(username="stu_yr2_test", password="password")
    return StudentProfile.objects.create(
        user=user,
        student_id="STU_DEMOTE2",
        firebase_uid="stu_yr2_test",
        current_programme_year=2,
    )


@pytest.fixture
def active_session():
    session = AcademicSession.objects.create(start_year=2024, label="2024/2025")
    AcademicConfig.objects.create(academic_year="2024/2025", semester="1", is_open=True)
    return session


@pytest.mark.django_db
def test_demote_below_year_1_returns_400(admin_client, student_at_year_1, active_session):
    """Demoting a student who is already at year 1 (target_year = 0) must return 400."""
    api_client, _ = admin_client
    url = reverse('student-demote', kwargs={'student_id': student_at_year_1.student_id})

    # No body supplied → default target = current_year - 1 = 0 → 400
    response = api_client.post(url)

    assert response.status_code == 400
    assert 'Cannot demote below year 1' in response.data['detail']


@pytest.mark.django_db
def test_demote_writes_audit_log(admin_client, student_at_year_2, active_session):
    """Successful demotion must create an AuditLog entry with action STUDENT_DEMOTED."""
    api_client, admin_user = admin_client
    url = reverse('student-demote', kwargs={'student_id': student_at_year_2.student_id})

    audit_count_before = AuditLog.objects.count()
    response = api_client.post(url)

    assert response.status_code == 200
    assert AuditLog.objects.count() == audit_count_before + 1

    log = AuditLog.objects.filter(action='STUDENT_DEMOTED').last()
    assert log is not None
    assert log.entity_id == student_at_year_2.student_id
    assert log.user_id == admin_user.username
