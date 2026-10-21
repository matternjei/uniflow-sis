"""WP1b serialized CSV contract; SQLite-only acceptance safeguards against WP1."""
import json

from django.contrib.auth.models import Group, User
from django.test import TestCase
from rest_framework.test import APIClient

from api.models import (
    AcademicResult, AssessmentComponent, Course, CourseOffering,
    CourseRegistration, Department, Programme, StaffProfile, StudentProfile,
)
from api.views.permissions import user_has_uniflow_permission


# Asserted byte-for-field against the real CSV and grid handler serialization in
# csvUpload.test.ts test 1. No exam_score key is sent by the CA-only caller.
CSV_TUTOR_RECORD = json.loads(r'''{
  "id": "saved", "student_id": "WP1", "student_name": "WP1",
  "course_code": "WP101", "mount_id": "42", "status": "DRAFT",
  "quiz_score": 15, "midsem_score": 25, "score": 82, "grade": "A",
  "registration_type": "REGULAR", "semester_id": "2025_2026_1",
  "is_c_a_published": false, "quiz_max": 15, "midsem_max": 25,
  "exam_max": 100
}''')


class TestBulkUploadCSVPayload(TestCase):
    def setUp(self):
        def user(name, role=None):
            result = User.objects.create_user(username=name, is_staff=bool(role))
            if role:
                result.groups.add(Group.objects.get(name=role))
            return result

        self.tutor = user('csv_tutor', 'Tutor')
        self.hod = user('csv_hod', 'HOD')
        StaffProfile.objects.create(user=self.hod, firebase_uid='csv_hod', role='HOD', department='Nursing')
        dept = Department.objects.create(name='Nursing', code='CSV')
        programme = Programme.objects.create(name='CSV Diploma', award_type='DIPLOMA', department=dept)
        self.student = StudentProfile.objects.create(
            user=user('csv_student'), firebase_uid='csv_student', student_id='WP1',
            level=100, status='Active', department='Nursing', program=str(programme.pk),
        )
        course = Course.objects.create(code='WP101', title='CSV', department='Nursing')
        self.mount = CourseOffering.objects.create(id=42, course=course, semester='1', year=2025, level=100, tutor=self.tutor)
        CourseRegistration.objects.create(student=self.student, offering=self.mount)
        self.result = AcademicResult.objects.create(
            student=self.student, course_code='WP101', semester_id='2025_2026_1',
            mount_id='42', registration_type='REGULAR', status='DRAFT',
            quiz_score=10, midsem_score=20, quiz_max=15, midsem_max=25,
            exam_score=70, exam_entered=True,
        )
        self.client = APIClient()
        self.assertFalse(user_has_uniflow_permission(self.tutor, 'results.enter_exam'))
        self.assertFalse(AssessmentComponent.objects.filter(mount_id='42').exists())

    def post(self, user, records, **extra):
        self.client.force_authenticate(user)
        return self.client.post('/api/v1/results/bulk-upload/', {'records': records, **extra}, format='json')

    def snapshot(self):
        return list(AcademicResult.objects.order_by('pk').values())

    def accepted(self, response):
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data, {'created': 0, 'updated': 1, 'errors': []})
        self.assertEqual(AcademicResult.objects.count(), 1)
        self.result.refresh_from_db()
        self.assertEqual(
            (self.result.student_id, self.result.mount_id, self.result.semester_id,
             self.result.registration_type, self.result.status,
             self.result.quiz_score, self.result.midsem_score,
             self.result.quiz_max, self.result.midsem_max, self.result.exam_max),
            (self.student.pk, '42', '2025_2026_1', 'REGULAR', 'DRAFT', 15, 25, 15, 25, 100),
        )

    def test_9a_safeguard_serialized_tutor_payload(self):
        self.accepted(self.post(self.tutor, [CSV_TUTOR_RECORD]))
        self.assertEqual(self.result.exam_score, 70)
        self.assertTrue(self.result.exam_entered)

    def test_9b_safeguard_changed_exam_rolls_back_entire_batch(self):
        before = self.snapshot()
        response = self.post(self.tutor, [CSV_TUTOR_RECORD, {**CSV_TUTOR_RECORD, 'exam_score': 71}])
        self.assertEqual(response.status_code, 403, response.data)
        self.assertEqual(response.data['detail'], 'Missing required permission: results.enter_exam')
        self.assertEqual(self.snapshot(), before)

    def test_9c_safeguard_wp1_unchanged_exam_echo(self):
        self.accepted(self.post(self.tutor, [{**CSV_TUTOR_RECORD, 'exam_score': 70}]))
        self.assertEqual(self.result.exam_score, 70)
        self.assertTrue(self.result.exam_entered)

    def test_9d_safeguard_assigned_hod_echo_change_and_entered_flag(self):
        self.mount.tutor = self.hod
        self.mount.save()
        self.result.exam_entered = False
        self.result.save()
        self.accepted(self.post(self.hod, [{**CSV_TUTOR_RECORD, 'exam_score': 70}], entry_context='ASSIGNED_TUTOR'))
        self.assertFalse(self.result.exam_entered)
        before = self.snapshot()
        response = self.post(self.hod, [{**CSV_TUTOR_RECORD, 'exam_score': 71}], entry_context='ASSIGNED_TUTOR')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data['created'], response.data['updated']), (0, 0))
        self.assertEqual(len(response.data['errors']), 1)
        self.assertIn('end-of-semester exam scores are not accepted in Assigned Tutor Mode.', response.data['errors'][0])
        self.assertEqual(self.snapshot(), before)
