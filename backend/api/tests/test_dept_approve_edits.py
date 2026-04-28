"""
Tests for the atomic dept-approve endpoint with inline score edits.

Motivation: the frontend previously did a save-then-approve split
(updateResult + deptApproveResults). If the second call dropped, edits lived
in the DB in SUBMITTED state forever. `dept_approve` now accepts an optional
`edits[]` payload and applies edits + status flip in a single transaction.
"""
import json
from unittest import mock

from django.test import TestCase, override_settings
from django.contrib.auth.models import User, Group
from rest_framework.test import APIClient

from api.models import StudentProfile, AcademicResult, StaffProfile, Course


@override_settings(
    DATABASES={
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': ':memory:',
        }
    },
)
class TestDeptApproveWithEdits(TestCase):

    def setUp(self):
        self.hod = User.objects.create_user(username='hod_edits', password='x', is_staff=True)
        self.hod.groups.add(Group.objects.get_or_create(name='HOD')[0])
        StaffProfile.objects.create(user=self.hod, firebase_uid='hod_edits', role='HOD', department='Nursing')
        Course.objects.create(code='NUR_EDIT', title='Nursing Edits Test', credits=3, department='Nursing')

        student_user = User.objects.create_user(username='s_edits', password='x')
        self.student = StudentProfile.objects.create(
            user=student_user, firebase_uid='s_edits',
            student_id='NTC_EDIT', level=100, status='Active',
        )

        self.row = AcademicResult.objects.create(
            student=self.student, course_code='NUR_EDIT',
            semester_id='2025_2026_1',
            quiz_score=10.0, midsem_score=15.0, exam_score=30.0,
            quiz_max=100.0, midsem_max=100.0, exam_max=100.0,
            status='SUBMITTED',
        )

        self.client = APIClient()
        self.client.force_authenticate(user=self.hod)

    def test_no_edits_legacy_path_still_works(self):
        """Body with only `ids` must flip status just like before."""
        response = self.client.post(
            '/api/v1/results/dept-approve/',
            data=json.dumps({'ids': [self.row.id]}),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['approved'], 1)
        self.row.refresh_from_db()
        self.assertEqual(self.row.status, 'DEPT_APPROVED')

    def test_edits_applied_and_status_flipped_in_one_call(self):
        """Edits apply, weighted score recomputes, status flips — all atomic."""
        response = self.client.post(
            '/api/v1/results/dept-approve/',
            data=json.dumps({
                'ids': [self.row.id],
                'edits': [{
                    'id': self.row.id,
                    'quiz_score': 12, 'midsem_score': 18, 'exam_score': 48,
                }],
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body['approved'], 1)
        self.assertEqual(body['edited'], 1)

        self.row.refresh_from_db()
        self.assertEqual(self.row.status, 'DEPT_APPROVED')
        self.assertEqual(self.row.quiz_score, 12)
        self.assertEqual(self.row.midsem_score, 18)
        self.assertEqual(self.row.exam_score, 48)
        # Weighted total: 12*0.15 + 18*0.25 + 48*0.60 = 1.8 + 4.5 + 28.8 = 35.1
        self.assertAlmostEqual(float(self.row.score), 35.1, places=1)

    def test_rollback_when_status_update_fails(self):
        """If the final status update raises, edits must roll back."""
        original_score = self.row.score

        # Force the final QuerySet.update call to raise after edits are staged
        from django.db.models import QuerySet
        orig_update = QuerySet.update
        call_count = {'n': 0}

        def selective_raise(self_qs, **kwargs):
            call_count['n'] += 1
            # The edit-path uses .update() for no rows, but the status flip
            # is the one that targets status=SUBMITTED. Raise only on the
            # status-flip call (the one that sets status='DEPT_APPROVED').
            if kwargs.get('status') == 'DEPT_APPROVED':
                raise RuntimeError('simulated DB failure')
            return orig_update(self_qs, **kwargs)

        with mock.patch.object(QuerySet, 'update', selective_raise):
            try:
                self.client.post(
                    '/api/v1/results/dept-approve/',
                    data=json.dumps({
                        'ids': [self.row.id],
                        'edits': [{
                            'id': self.row.id, 'quiz_score': 99, 'exam_score': 90,
                        }],
                    }),
                    content_type='application/json',
                )
            except RuntimeError:
                # DRF may or may not catch this depending on middleware;
                # either way the transaction should abort.
                pass

        self.row.refresh_from_db()
        # Edits rolled back: status still SUBMITTED, scores unchanged.
        self.assertEqual(self.row.status, 'SUBMITTED')
        self.assertEqual(self.row.quiz_score, 10.0)
        self.assertEqual(self.row.exam_score, 30.0)
        self.assertEqual(self.row.score, original_score)

    def test_edits_outside_ids_ignored(self):
        """An edit whose id is not in `ids` must be silently skipped."""
        # Create a second SUBMITTED row that is NOT in the approval list.
        other = AcademicResult.objects.create(
            student=self.student, course_code='NUR_OTHER',
            semester_id='2025_2026_1',
            quiz_score=1.0, midsem_score=2.0, exam_score=3.0,
            status='SUBMITTED',
        )
        response = self.client.post(
            '/api/v1/results/dept-approve/',
            data=json.dumps({
                'ids': [self.row.id],
                'edits': [
                    {'id': other.id, 'quiz_score': 99},  # must be ignored
                    {'id': self.row.id, 'exam_score': 50},
                ],
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['edited'], 1)

        other.refresh_from_db()
        self.assertEqual(other.quiz_score, 1.0)  # untouched
        self.assertEqual(other.status, 'SUBMITTED')

    def test_partial_edit_does_not_overwrite_unmentioned_fields(self):
        """Regression for Codex-flagged bug: the frontend used to send
        `exam_score: 0` for rows where the HOD hadn't filled the exam yet,
        silently flipping null → 0 on approval. Backend contract: an edit
        payload must only touch fields it explicitly names.
        """
        Course.objects.create(code='NUR_PARTIAL', title='Nursing Partial', credits=3, department='Nursing')
        row = AcademicResult.objects.create(
            student=self.student, course_code='NUR_PARTIAL',
            semester_id='2025_2026_1',
            quiz_score=15.0, midsem_score=20.0, exam_score=None,
            quiz_max=100.0, midsem_max=100.0, exam_max=100.0,
            status='SUBMITTED',
        )
        original_score = row.score

        response = self.client.post(
            '/api/v1/results/dept-approve/',
            data=json.dumps({
                'ids': [row.id],
                # HOD only touched quiz_score; exam_score must stay None.
                'edits': [{'id': row.id, 'quiz_score': 17}],
            }),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 200)

        row.refresh_from_db()
        self.assertEqual(row.status, 'DEPT_APPROVED')
        self.assertEqual(row.quiz_score, 17)
        self.assertIsNone(row.exam_score)  # preserved — not coerced to 0
        # score unchanged because exam_score was None (no recompute triggered)
        self.assertEqual(row.score, original_score)
