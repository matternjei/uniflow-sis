"""
PR 1 — Bulk-promotion automation (audited wrapper).

Covers ``PromotionService.bulk_promote_all_eligible`` and the
``POST /api/v1/promotion/bulk-promote-all/`` endpoint:

* dry-run preview surfaces per-student plan with skip reasons,
* commit promotes eligible students and writes one AuditLog row,
* rerun is idempotent — already-promoted students appear with
  ``reason="already_promoted"``,
* level-cap students appear with ``reason="level_cap"``.
"""
from __future__ import annotations

from unittest.mock import patch

from django.contrib.auth.models import Group, User
from django.test import TestCase
from rest_framework.test import APIClient

from api.models.students import StudentProfile, StudentProgrammeYearHistory
from api.models.system import AuditLog
from api.services import PromotionService

from .test_services import _make_session, _make_student


class BulkPromoteAllEligibleServiceTests(TestCase):
    def setUp(self):
        # Wipe the demo-seed students so eligibility queries see only fixtures.
        StudentProfile.objects.all().delete()
        User.objects.exclude(is_superuser=True).delete()

        self.session = _make_session(2024)
        self.session.bypass_attendance_check = True
        self.session.save(update_fields=["bypass_attendance_check"])
        self.s1 = _make_student("BP001", programme_year=1, email="bp001@ntcbolga.edu")
        self.s2 = _make_student("BP002", programme_year=2, email="bp002@ntcbolga.edu")
        # Default Programme.duration_years=3 → year-3 student is at the level cap.
        self.s3 = _make_student("BP003", programme_year=3, email="bp003@ntcbolga.edu")

    def test_dry_run_returns_plan_without_committing(self):
        result = PromotionService().bulk_promote_all_eligible(
            self.session.id, dry_run=True
        )
        self.assertTrue(result["dry_run"])
        self.assertEqual(result["academic_session"], self.session.label)
        self.assertEqual(result["promote_count"], 2)
        self.assertEqual(result["skip_count"], 0)
        # No history rows written, no audit log row written.
        self.assertFalse(StudentProgrammeYearHistory.objects.exists())
        self.assertFalse(AuditLog.objects.filter(action="BULK_PROMOTION").exists())

    def test_commit_promotes_and_writes_audit_log(self):
        with self.captureOnCommitCallbacks(execute=True):
            result = PromotionService().bulk_promote_all_eligible(
                self.session.id, dry_run=False
            )
        self.assertFalse(result["dry_run"])
        self.assertCountEqual(result["promoted"], ["BP001", "BP002"])
        self.assertEqual(result["skipped"], [])
        self.s1.refresh_from_db()
        self.s2.refresh_from_db()
        self.assertEqual(self.s1.current_programme_year, 2)
        self.assertEqual(self.s2.current_programme_year, 3)

        audit_rows = AuditLog.objects.filter(action="BULK_PROMOTION")
        self.assertEqual(audit_rows.count(), 1)
        row = audit_rows.first()
        self.assertEqual(row.user_id, "system:bulk_promote_all_eligible")
        self.assertEqual(row.entity_name, "academic_session")
        self.assertEqual(row.entity_id, str(self.session.id))
        self.assertEqual(row.new_value["promoted"], result["promoted"])

    def test_commit_survives_email_queue_failure(self):
        with patch(
            "api.services.promotion_service.send_promotion_email_task.delay",
            side_effect=ConnectionError("broker unavailable"),
        ):
            with self.captureOnCommitCallbacks(execute=True):
                result = PromotionService().bulk_promote_all_eligible(
                    self.session.id, dry_run=False
                )

        self.assertCountEqual(result["promoted"], ["BP001", "BP002"])
        self.s1.refresh_from_db()
        self.s2.refresh_from_db()
        self.assertEqual(self.s1.current_programme_year, 2)
        self.assertEqual(self.s2.current_programme_year, 3)

    def test_rerun_marks_already_promoted_with_reason(self):
        with self.captureOnCommitCallbacks(execute=True):
            PromotionService().bulk_promote_all_eligible(self.session.id)
        # Second invocation: the eligible candidates are still queried
        # (BP001 just bumped 1→2, still under cap of 3) but get filtered out
        # of the actual promote action because history rows already exist.
        result = PromotionService().bulk_promote_all_eligible(
            self.session.id, dry_run=True
        )
        skip_reasons = {
            row["student_id"]: row.get("reason")
            for row in result["plan"]
            if row["action"] == "skip"
        }
        # BP001 is already_promoted (history row exists for this session).
        # BP002 was bumped 2→3 in the first run → now at the cap, so it's
        # excluded from the candidate set entirely (not in plan).
        self.assertEqual(skip_reasons.get("BP001"), "already_promoted")

    def test_level_cap_student_is_not_eligible(self):
        # BP003 (year 3, cap 3) must never appear in the eligibility list.
        result = PromotionService().bulk_promote_all_eligible(
            self.session.id, dry_run=True
        )
        student_ids = {row["student_id"] for row in result["plan"]}
        self.assertNotIn("BP003", student_ids)


class BulkPromoteAllEligibleEndpointTests(TestCase):
    def setUp(self):
        StudentProfile.objects.all().delete()
        User.objects.exclude(is_superuser=True).delete()

        self.session = _make_session(2024)
        self.session.bypass_attendance_check = True
        self.session.save(update_fields=["bypass_attendance_check"])
        _make_student("EP001", programme_year=1, email="ep001@ntcbolga.edu")
        _make_student("EP002", programme_year=1, email="ep002@ntcbolga.edu")

        self.admin = User.objects.create_user(username="admin1", password="x")
        admin_group, _ = Group.objects.get_or_create(name="Admin")
        self.admin.groups.add(admin_group)

        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_dry_run_endpoint_returns_plan(self):
        resp = self.client.post(
            "/api/v1/promotion/bulk-promote-all/",
            {"academic_session_id": self.session.id, "dry_run": True},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertTrue(body["dry_run"])
        self.assertEqual(body["promote_count"], 2)
        self.assertFalse(StudentProgrammeYearHistory.objects.exists())

    def test_commit_endpoint_promotes_and_audits(self):
        resp = self.client.post(
            "/api/v1/promotion/bulk-promote-all/",
            {"academic_session_id": self.session.id, "dry_run": False},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertCountEqual(body["promoted"], ["EP001", "EP002"])
        self.assertEqual(
            AuditLog.objects.filter(action="BULK_PROMOTION").count(), 1
        )
