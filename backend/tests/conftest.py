"""
Shared pytest fixtures for UniFlow backend tests.

Mocks Firebase auth so tests run without any Firebase credentials.
All tests use the local PostgreSQL database (transactional rollback per test).
"""

import pytest
from unittest.mock import patch, MagicMock
from django.contrib.auth.models import User, Group
from rest_framework.test import APIClient

from api.models import (
    StudentProfile, StaffProfile, Department, Programme, Course,
    CourseOffering, AcademicResult, FeeItem, Hold,
)


# ─── Firebase Auth Mock ─────────────────────────────────────────────────────

@pytest.fixture(autouse=True)
def mock_firebase_auth():
    """Mock firebase_admin.auth.verify_id_token for all tests."""
    with patch('authentication.firebase_auth.verify_id_token') as mock_verify:
        # Default: return admin token. Tests override via parametrize or direct mock.
        mock_verify.return_value = {
            'uid': 'test-admin-uid',
            'email': 'admin@ntcbolga.edu',
            'name': 'Test Admin',
            'role': 'ADMIN',
        }
        yield mock_verify


# ─── Django Users ────────────────────────────────────────────────────────────

@pytest.fixture
def admin_user(db):
    """Create a Django admin user (mimics Firebase-provisioned admin)."""
    user = User.objects.create_user(
        username='test-admin-uid',
        email='admin@ntcbolga.edu',
        first_name='System',
        last_name='Admin',
        is_staff=True,
        is_superuser=True,
    )
    group, _ = Group.objects.get_or_create(name='Admin')
    user.groups.add(group)
    return user


@pytest.fixture
def hod_user(db):
    """Create a Django HOD user."""
    user = User.objects.create_user(
        username='test-hod-uid',
        email='j.oconnell@ntcbolga.edu',
        first_name='James',
        last_name="O'Connell",
    )
    group, _ = Group.objects.get_or_create(name='HOD')
    user.groups.add(group)
    return user


@pytest.fixture
def tutor_user(db):
    """Create a Django tutor user."""
    user = User.objects.create_user(
        username='test-tutor-uid',
        email='s.smith@ntcbolga.edu',
        first_name='Sarah',
        last_name='Smith',
    )
    group, _ = Group.objects.get_or_create(name='Tutor')
    user.groups.add(group)
    return user


@pytest.fixture
def student_django_user(db):
    """Create a bare Django user for a student (no profile yet)."""
    user = User.objects.create_user(
        username='test-student-uid',
        email='alex@ntcbolga.edu',
        first_name='Alex',
        last_name='Student',
    )
    group, _ = Group.objects.get_or_create(name='Student')
    user.groups.add(group)
    return user


# ─── API Clients ─────────────────────────────────────────────────────────────

@pytest.fixture
def admin_client(admin_user, mock_firebase_auth):
    """APIClient authenticated as admin."""
    mock_firebase_auth.return_value = {
        'uid': 'test-admin-uid',
        'email': 'admin@ntcbolga.edu',
        'name': 'System Admin',
        'role': 'ADMIN',
    }
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION='Bearer fake-admin-token')
    return client


@pytest.fixture
def hod_client(hod_user, mock_firebase_auth):
    """APIClient authenticated as HOD."""
    mock_firebase_auth.return_value = {
        'uid': 'test-hod-uid',
        'email': 'j.oconnell@ntcbolga.edu',
        'name': "James O'Connell",
        'role': 'HOD',
    }
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION='Bearer fake-hod-token')
    return client


@pytest.fixture
def tutor_client(tutor_user, mock_firebase_auth):
    """APIClient authenticated as tutor."""
    mock_firebase_auth.return_value = {
        'uid': 'test-tutor-uid',
        'email': 's.smith@ntcbolga.edu',
        'name': 'Sarah Smith',
        'role': 'TUTOR',
    }
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION='Bearer fake-tutor-token')
    return client


@pytest.fixture
def student_client(student_django_user, mock_firebase_auth):
    """APIClient authenticated as student."""
    mock_firebase_auth.return_value = {
        'uid': 'test-student-uid',
        'email': 'alex@ntcbolga.edu',
        'name': 'Alex Student',
        'role': 'STUDENT',
    }
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION='Bearer fake-student-token')
    return client


@pytest.fixture
def anon_client():
    """Unauthenticated APIClient."""
    return APIClient()


# ─── Domain Objects ──────────────────────────────────────────────────────────

@pytest.fixture
def department(db, hod_user):
    return Department.objects.create(
        name='Nursing',
        code='NUR',
        hod=hod_user,
    )


@pytest.fixture
def programme(department):
    return Programme.objects.create(
        name='Diploma in Registered General Nursing',
        award_type='DIPLOMA',
        duration_years=3,
        department=department,
        total_credits_required=120,
    )


@pytest.fixture
def student_profile(student_django_user, department, programme):
    return StudentProfile.objects.create(
        user=student_django_user,
        firebase_uid='test-student-uid',
        student_id='S0001-fixture',
        level=100,
        department=department.name,
        program='Diploma in Registered General Nursing',
    )


@pytest.fixture
def staff_profile(hod_user, department):
    return StaffProfile.objects.create(
        user=hod_user,
        firebase_uid='test-hod-uid',
        role='HOD',
        department=department.name,
    )


@pytest.fixture
def course(db):
    return Course.objects.create(
        code='HAP 111',
        title='Human Anatomy & Physiology I',
        credits=3,
        department='Nursing',
    )


@pytest.fixture
def course2(db):
    return Course.objects.create(
        code='NUR 112',
        title='Fundamentals of Nursing',
        credits=4,
        department='Nursing',
    )


@pytest.fixture
def offering(course, tutor_user):
    return CourseOffering.objects.create(
        course=course,
        tutor=tutor_user,
        semester='1',
        year=2025,
        capacity=60,
        is_registration_open=True,  # gate open for tests
    )


@pytest.fixture
def offering2(course2, tutor_user):
    return CourseOffering.objects.create(
        course=course2,
        tutor=tutor_user,
        semester='1',
        year=2025,
        capacity=60,
        is_registration_open=True,  # gate open for tests
    )
