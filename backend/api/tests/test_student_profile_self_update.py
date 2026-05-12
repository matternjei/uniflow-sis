import pytest
from django.contrib.auth.models import Group, User
from django.urls import reverse
from rest_framework.test import APIClient

from api.models import StudentProfile


@pytest.fixture
def api_client():
    return APIClient()


def make_student(student_id, firebase_uid):
    user = User.objects.create_user(username=firebase_uid, password='password')
    return StudentProfile.objects.create(
        user=user,
        firebase_uid=firebase_uid,
        student_id=student_id,
        address='Old address',
        phone='0240000000',
        national_id='GHA-OLD',
        sponsor_type='GOVERNMENT',
        next_of_kin_name='Old Kin',
        next_of_kin_phone='0200000000',
        next_of_kin_relation='Parent',
        sex='FEMALE',
        program='RGN',
        department='Nursing',
        level=100,
    )


@pytest.mark.django_db
def test_student_can_patch_only_own_whitelisted_profile_fields(api_client):
    student = make_student('S-PROF-1', 'student-prof-1')
    api_client.force_authenticate(user=student.user)

    response = api_client.patch(
        reverse('student-detail', kwargs={'pk': student.student_id}),
        {
            'address': '',
            'phone': '0551234567',
            'national_id': '',
            'sponsor_type': '',
            'next_of_kin_name': 'New Kin',
            'next_of_kin_phone': '',
            'next_of_kin_relation': 'Sibling',
            'avatar_url': 'https://example.com/avatar.png',
        },
        format='json',
    )

    assert response.status_code == 200
    student.refresh_from_db()
    assert student.address == ''
    assert student.phone == '0551234567'
    assert student.national_id == ''
    assert student.sponsor_type == ''
    assert student.next_of_kin_name == 'New Kin'
    assert student.next_of_kin_phone == ''
    assert student.next_of_kin_relation == 'Sibling'
    assert student.avatar_url == 'https://example.com/avatar.png'


@pytest.mark.django_db
def test_student_cannot_patch_official_or_security_fields(api_client):
    student = make_student('S-PROF-2', 'student-prof-2')
    api_client.force_authenticate(user=student.user)

    response = api_client.patch(
        reverse('student-detail', kwargs={'pk': student.student_id}),
        {
            'student_id': 'S-HACKED',
            'sex': 'MALE',
            'program': 'RM',
            'level': 400,
            'cgpa': 4.0,
            'must_change_password': True,
        },
        format='json',
    )

    assert response.status_code == 400
    assert set(response.data['blocked_fields']) == {
        'student_id',
        'sex',
        'program',
        'level',
        'cgpa',
        'must_change_password',
    }
    student.refresh_from_db()
    assert student.student_id == 'S-PROF-2'
    assert student.sex == 'FEMALE'
    assert student.program == 'RGN'
    assert student.level == 100
    assert student.cgpa == 0.0
    assert student.must_change_password is False


@pytest.mark.django_db
def test_student_cross_profile_patch_returns_403(api_client):
    student = make_student('S-PROF-3', 'student-prof-3')
    other = make_student('S-PROF-4', 'student-prof-4')
    api_client.force_authenticate(user=student.user)

    response = api_client.patch(
        reverse('student-detail', kwargs={'pk': other.student_id}),
        {'address': 'Nope'},
        format='json',
    )

    assert response.status_code == 403
    other.refresh_from_db()
    assert other.address == 'Old address'


@pytest.mark.django_db
def test_admin_keeps_full_student_patch_authority(api_client):
    student = make_student('S-PROF-5', 'student-prof-5')
    admin = User.objects.create_user(username='student-profile-admin', password='password')
    group, _ = Group.objects.get_or_create(name='Admin')
    admin.groups.add(group)
    api_client.force_authenticate(user=admin)

    response = api_client.patch(
        reverse('student-detail', kwargs={'pk': student.student_id}),
        {
            'sex': 'MALE',
            'program': 'RM',
            'level': 200,
        },
        format='json',
    )

    assert response.status_code == 200
    student.refresh_from_db()
    assert student.sex == 'MALE'
    assert student.program == 'RM'
    assert student.level == 200
