import json

from django.contrib.auth.models import Group, User
from django.db import connection
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from api.models.academics import (
    AcademicConfig,
    Course,
    CourseOffering,
    CourseRegistration,
    Department,
    Programme,
    ProgrammeCourse,
)
from api.models.students import StudentProfile
from api.models.system import StaffProfile
from api.services import RegistrationCompletenessService


def group(name: str) -> Group:
    return Group.objects.get_or_create(name=name)[0]


@override_settings(DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}})
class RegistrationCompletenessTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user('admin_reg', password='x', is_staff=True)
        self.admin.groups.add(group('Admin'))
        self.student_user = User.objects.create_user('student_reg', password='x')

        self.department = Department.objects.create(name='Nursing', code='NUR')
        self.programme = Programme.objects.create(
            name='Diploma Nursing',
            award_type='DIPLOMA',
            department=self.department,
            duration_years=3,
        )
        self.course_a = Course.objects.create(code='REQ101', title='Required One', credits=3, department='Nursing')
        self.course_b = Course.objects.create(code='REQ102', title='Required Two', credits=3, department='Nursing')
        ProgrammeCourse.objects.create(programme=self.programme, course=self.course_a, level_id=100, semester_number=1)
        ProgrammeCourse.objects.create(programme=self.programme, course=self.course_b, level_id=100, semester_number=1)
        self.offering_a = CourseOffering.objects.create(
            course=self.course_a,
            semester='1',
            year=2025,
            level=100,
            programme_id=str(self.programme.id),
            is_registration_open=True,
        )
        self.offering_b = CourseOffering.objects.create(
            course=self.course_b,
            semester='1',
            year=2025,
            level=100,
            programme_id=str(self.programme.id),
            is_registration_open=True,
        )
        AcademicConfig.objects.create(
            academic_year='2025/2026',
            semester='1',
            is_open=True,
            fee_gate_open=True,
        )
        self.student = StudentProfile.objects.create(
            user=self.student_user,
            firebase_uid='student_reg',
            student_id='REG001',
            level=100,
            status='Active',
            department='Nursing',
            program=str(self.programme.id),
        )
        self.student_client = APIClient()
        self.student_client.force_authenticate(self.student_user)
        self.admin_client = APIClient()
        self.admin_client.force_authenticate(self.admin)

    def test_student_direct_regular_registration_is_blocked(self):
        response = self.student_client.post(
            '/api/v1/registrations/',
            data={
                'student': self.student.pk,
                'offering': self.offering_a.pk,
                'registration_type': 'REGULAR',
            },
            format='json',
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn('finalization', response.json()['detail'].lower())
        self.assertEqual(CourseRegistration.objects.count(), 0)

    def test_finalize_rejects_partial_registration_atomically(self):
        response = self.student_client.post(
            '/api/v1/registrations/finalize/',
            data={'student': self.student.pk, 'offerings': [self.offering_a.pk]},
            format='json',
        )
        self.assertEqual(response.status_code, 400)
        body = response.json()
        self.assertEqual([row['code'] for row in body['missing_courses']], ['REQ102'])
        self.assertEqual(CourseRegistration.objects.count(), 0)

    def test_finalize_accepts_all_required_courses(self):
        response = self.student_client.post(
            '/api/v1/registrations/finalize/',
            data={'student': self.student.pk, 'offerings': [self.offering_a.pk, self.offering_b.pk]},
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['registration']['complete'])
        self.assertEqual(CourseRegistration.objects.filter(student=self.student).count(), 2)

    def test_finalize_ignores_required_courses_without_active_offerings(self):
        course_c = Course.objects.create(code='REQ103', title='Required Three', credits=3, department='Nursing')
        ProgrammeCourse.objects.create(
            programme=self.programme,
            course=course_c,
            level_id=100,
            semester_number=1,
        )

        response = self.student_client.post(
            '/api/v1/registrations/finalize/',
            data={'student': self.student.pk, 'offerings': [self.offering_a.pk, self.offering_b.pk]},
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body['registration']['complete'])
        self.assertEqual([row['code'] for row in body['registration']['setup_gaps']], ['REQ103'])
        self.assertEqual(CourseRegistration.objects.filter(student=self.student).count(), 2)

    def test_semester_close_is_blocked_when_registration_incomplete(self):
        cfg = AcademicConfig.objects.get(academic_year='2025/2026', semester='1')
        response = self.admin_client.patch(
            f'/api/v1/academic-config/{cfg.pk}/',
            data={'is_open': False},
            format='json',
        )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()['registration_audit']['summary']['incomplete'], 1)
        cfg.refresh_from_db()
        self.assertTrue(cfg.is_open)

    def test_result_upload_rejects_incomplete_or_unregistered_student(self):
        CourseRegistration.objects.create(student=self.student, offering=self.offering_a)
        response = self.admin_client.post(
            '/api/v1/results/bulk-upload/',
            data=json.dumps({
                'records': [{
                    'student_id': 'REG001',
                    'course_code': 'REQ101',
                    'semester_id': '2025_2026_1',
                    'mount_id': str(self.offering_a.pk),
                    'quiz_score': 10,
                    'midsem_score': 20,
                    'status': 'SUBMITTED',
                }],
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['created'], 0)
        self.assertIn('incomplete required registration', response.json()['errors'][0])

    def test_hod_completeness_is_department_scoped(self):
        other_dept = Department.objects.create(name='Midwifery', code='MID')
        other_programme = Programme.objects.create(
            name='BSc Midwifery',
            award_type='BSC',
            department=other_dept,
            duration_years=4,
        )
        other_user = User.objects.create_user('other_student', password='x')
        StudentProfile.objects.create(
            user=other_user,
            firebase_uid='other_student',
            student_id='MID001',
            level=100,
            status='Active',
            department='Midwifery',
            program=str(other_programme.id),
        )
        hod = User.objects.create_user('hod_nursing', password='x', is_staff=True)
        hod.groups.add(group('HOD'))
        StaffProfile.objects.create(user=hod, firebase_uid='hod_nursing', role='HOD', department='Nursing')
        client = APIClient()
        client.force_authenticate(hod)

        response = client.get('/api/v1/registrations/completeness/?academic_year=2025/2026&semester=1')
        self.assertEqual(response.status_code, 200)
        body = response.json()
        seen = [row['student_id'] for row in body['complete'] + body['incomplete']]
        self.assertEqual(seen, ['REG001'])

    def test_hod_registration_writes_are_department_scoped(self):
        hod = User.objects.create_user('hod_reg_nursing', password='x', is_staff=True)
        hod.groups.add(group('HOD'))
        StaffProfile.objects.create(user=hod, firebase_uid='hod_reg_nursing', role='HOD', department='Nursing')
        client = APIClient()
        client.force_authenticate(hod)

        create_resp = client.post(
            '/api/v1/registrations/',
            data={
                'student': self.student.pk,
                'offering': self.offering_a.pk,
                'registration_type': 'REGULAR',
            },
            format='json',
        )
        self.assertEqual(create_resp.status_code, 201, create_resp.content)

        reg = CourseRegistration.objects.get(student=self.student, offering=self.offering_a)
        delete_resp = client.delete(f'/api/v1/registrations/{reg.pk}/')
        self.assertEqual(delete_resp.status_code, 204, delete_resp.content)

        finalize_resp = client.post(
            '/api/v1/registrations/finalize/',
            data={'student': self.student.pk, 'offerings': [self.offering_a.pk, self.offering_b.pk]},
            format='json',
        )
        self.assertEqual(finalize_resp.status_code, 200, finalize_resp.content)
        self.assertEqual(CourseRegistration.objects.filter(student=self.student).count(), 2)

    def test_hod_cross_department_registration_write_fails_before_mutation(self):
        other_dept = Department.objects.create(name='Midwifery', code='MID')
        other_programme = Programme.objects.create(
            name='BSc Midwifery',
            award_type='BSC',
            department=other_dept,
            duration_years=4,
        )
        other_course = Course.objects.create(code='MID101', title='Midwifery One', credits=3, department='Midwifery')
        other_offering = CourseOffering.objects.create(
            course=other_course,
            semester='1',
            year=2025,
            level=100,
            programme_id=str(other_programme.id),
            is_registration_open=True,
        )
        other_course_2 = Course.objects.create(code='MID102', title='Midwifery Two', credits=3, department='Midwifery')
        other_offering_2 = CourseOffering.objects.create(
            course=other_course_2,
            semester='1',
            year=2025,
            level=100,
            programme_id=str(other_programme.id),
            is_registration_open=True,
        )
        other_user = User.objects.create_user('mid_student_reg', password='x')
        other_student = StudentProfile.objects.create(
            user=other_user,
            firebase_uid='mid_student_reg',
            student_id='MIDREG001',
            level=100,
            status='Active',
            department='Midwifery',
            program=str(other_programme.id),
        )
        existing = CourseRegistration.objects.create(student=other_student, offering=other_offering)

        hod = User.objects.create_user('hod_cross_nursing', password='x', is_staff=True)
        hod.groups.add(group('HOD'))
        StaffProfile.objects.create(user=hod, firebase_uid='hod_cross_nursing', role='HOD', department='Nursing')
        client = APIClient()
        client.force_authenticate(hod)

        create_resp = client.post(
            '/api/v1/registrations/',
            data={
                'student': other_student.pk,
                'offering': other_offering_2.pk,
                'registration_type': 'REGULAR',
            },
            format='json',
        )
        self.assertEqual(create_resp.status_code, 403)

        delete_resp = client.delete(f'/api/v1/registrations/{existing.pk}/')
        self.assertEqual(delete_resp.status_code, 403)

        finalize_resp = client.post(
            '/api/v1/registrations/finalize/',
            data={'student': other_student.pk, 'offerings': [other_offering.pk]},
            format='json',
        )
        self.assertEqual(finalize_resp.status_code, 403)
        self.assertTrue(CourseRegistration.objects.filter(pk=existing.pk).exists())

    def test_completeness_department_filter_accepts_programme_unit_name(self):
        bsc_user = User.objects.create_user('bsc_student', password='x')
        bsc_programme = Programme.objects.create(
            name='BSc Nursing',
            award_type='BSC',
            department=self.department,
            duration_years=4,
        )
        StudentProfile.objects.create(
            user=bsc_user,
            firebase_uid='bsc_student',
            student_id='BSC001',
            level=100,
            status='Active',
            department='Nursing',
            program=str(bsc_programme.id),
        )

        response = self.admin_client.get(
            '/api/v1/registrations/completeness/?academic_year=2025/2026'
            '&semester=1&department=BSc%20Nursing'
        )

        self.assertEqual(response.status_code, 200)
        body = response.json()
        seen = [row['student_id'] for row in body['complete'] + body['incomplete']]
        self.assertEqual(seen, ['BSC001'])

    def test_bulk_complete_student_ids_matches_student_status_loop(self):
        CourseRegistration.objects.create(student=self.student, offering=self.offering_a)
        CourseRegistration.objects.create(student=self.student, offering=self.offering_b)

        incomplete_user = User.objects.create_user('student_incomplete', password='x')
        incomplete_student = StudentProfile.objects.create(
            user=incomplete_user,
            firebase_uid='student_incomplete',
            student_id='REG002',
            level=100,
            status='Active',
            department='Nursing',
            program=str(self.programme.id),
        )
        CourseRegistration.objects.create(student=incomplete_student, offering=self.offering_a)

        unmounted_course = Course.objects.create(
            code='REQ103',
            title='Unmounted Required',
            credits=3,
            department='Nursing',
        )
        ProgrammeCourse.objects.create(
            programme=self.programme,
            course=unmounted_course,
            level_id=100,
            semester_number=1,
        )
        setup_gap_user = User.objects.create_user('student_setup_gap', password='x')
        setup_gap_student = StudentProfile.objects.create(
            user=setup_gap_user,
            firebase_uid='student_setup_gap',
            student_id='REG003',
            level=100,
            status='Active',
            department='Nursing',
            program=str(self.programme.id),
        )
        CourseRegistration.objects.create(student=setup_gap_student, offering=self.offering_a)
        CourseRegistration.objects.create(student=setup_gap_student, offering=self.offering_b)

        unresolved_user = User.objects.create_user('student_unresolved', password='x')
        unresolved_student = StudentProfile.objects.create(
            user=unresolved_user,
            firebase_uid='student_unresolved',
            student_id='REG004',
            level=100,
            status='Active',
            department='Nursing',
            program='Missing Programme',
        )

        students = [self.student, incomplete_student, setup_gap_student, unresolved_student]
        service = RegistrationCompletenessService()
        expected = {
            student.pk
            for student in students
            if service.student_status(student, '2025/2026', '1').get('complete')
        }

        actual = service.bulk_complete_student_ids(
            semester='1',
            offering=self.offering_a,
            student_ids=[student.pk for student in students],
        )

        self.assertEqual(actual, expected)
        self.assertEqual(actual, {self.student.pk, setup_gap_student.pk})

    def test_results_entry_registration_list_filters_with_bulk_completeness(self):
        CourseRegistration.objects.create(student=self.student, offering=self.offering_a)
        CourseRegistration.objects.create(student=self.student, offering=self.offering_b)

        incomplete_user = User.objects.create_user('student_results_entry_incomplete', password='x')
        incomplete_student = StudentProfile.objects.create(
            user=incomplete_user,
            firebase_uid='student_results_entry_incomplete',
            student_id='REG005',
            level=100,
            status='Active',
            department='Nursing',
            program=str(self.programme.id),
        )
        CourseRegistration.objects.create(student=incomplete_student, offering=self.offering_a)

        response = self.admin_client.get(
            f'/api/v1/registrations/?offering={self.offering_a.pk}&for_results_entry=1'
        )

        self.assertEqual(response.status_code, 200)
        body = response.json()
        rows = body.get('results', body) if isinstance(body, dict) else body
        self.assertEqual([row['student_id_number'] for row in rows], ['REG001'])

    def test_bulk_complete_student_ids_uses_constant_query_count_for_large_cohort(self):
        student_ids = []
        for index in range(50):
            user = User.objects.create_user(f'bulk_complete_{index}', password='x')
            student = StudentProfile.objects.create(
                user=user,
                firebase_uid=f'bulk_complete_{index}',
                student_id=f'BULK{index:03d}',
                level=100,
                status='Active',
                department='Nursing',
                program=str(self.programme.id),
            )
            CourseRegistration.objects.create(student=student, offering=self.offering_a)
            CourseRegistration.objects.create(student=student, offering=self.offering_b)
            student_ids.append(student.pk)

        service = RegistrationCompletenessService()
        with CaptureQueriesContext(connection) as queries:
            complete_ids = service.bulk_complete_student_ids(
                semester='1',
                offering=self.offering_a,
                student_ids=student_ids,
            )

        self.assertEqual(complete_ids, set(student_ids))
        self.assertLessEqual(len(queries), 15)
