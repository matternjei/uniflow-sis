from django.contrib.auth.models import Group, User
from django.db import IntegrityError, transaction
from django.test import TestCase
from rest_framework.test import APIClient

from api.models.academics import AcademicConfig


class AcademicConfigSingleActiveModelTests(TestCase):
    def setUp(self):
        AcademicConfig.objects.all().delete()

    def test_opening_one_config_closes_existing_open_config(self):
        first = AcademicConfig.objects.create(
            academic_year="2024/2025",
            semester="1",
            is_open=True,
            fee_gate_open=True,
        )
        second = AcademicConfig.objects.create(
            academic_year="2024/2025",
            semester="2",
            is_open=True,
            fee_gate_open=True,
        )

        first.refresh_from_db()
        second.refresh_from_db()
        self.assertFalse(first.is_open)
        self.assertTrue(second.is_open)
        self.assertEqual(AcademicConfig.objects.filter(is_open=True).count(), 1)

    def test_reopening_already_active_config_is_idempotent(self):
        cfg = AcademicConfig.objects.create(
            academic_year="2025/2026",
            semester="1",
            is_open=True,
            fee_gate_open=True,
        )

        cfg.is_open = True
        cfg.save()
        cfg.refresh_from_db()

        self.assertTrue(cfg.is_open)
        self.assertEqual(AcademicConfig.objects.filter(is_open=True).count(), 1)

    def test_database_constraint_blocks_conflicting_bulk_open(self):
        AcademicConfig.objects.create(
            academic_year="2024/2025",
            semester="1",
            is_open=True,
        )
        closed = AcademicConfig.objects.create(
            academic_year="2024/2025",
            semester="2",
            is_open=False,
        )

        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                AcademicConfig.objects.filter(pk=closed.pk).update(is_open=True)

        self.assertEqual(AcademicConfig.objects.filter(is_open=True).count(), 1)


class AcademicConfigCurrentEndpointTests(TestCase):
    def setUp(self):
        AcademicConfig.objects.all().delete()
        self.admin = User.objects.create_user(username="admin-config", password="x")
        group, _ = Group.objects.get_or_create(name="Admin")
        self.admin.groups.add(group)
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_current_returns_404_when_none_open(self):
        AcademicConfig.objects.create(
            academic_year="2024/2025",
            semester="1",
            is_open=False,
        )

        response = self.client.get("/api/v1/academic-config/current/")

        self.assertEqual(response.status_code, 404)

    def test_current_returns_single_open_config(self):
        AcademicConfig.objects.create(
            academic_year="2024/2025",
            semester="1",
            is_open=False,
        )
        active = AcademicConfig.objects.create(
            academic_year="2025/2026",
            semester="1",
            is_open=True,
        )

        response = self.client.get("/api/v1/academic-config/current/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["id"], active.id)

    def test_api_opening_new_config_closes_existing_open_config(self):
        first = AcademicConfig.objects.create(
            academic_year="2024/2025",
            semester="1",
            is_open=True,
            fee_gate_open=True,
        )

        response = self.client.post(
            "/api/v1/academic-config/",
            {
                "academic_year": "2024/2025",
                "semester": "2",
                "is_open": True,
                "fee_gate_open": True,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        first.refresh_from_db()
        self.assertFalse(first.is_open)
        self.assertEqual(
            list(
                AcademicConfig.objects.filter(is_open=True)
                .values_list("academic_year", "semester")
            ),
            [("2024/2025", "2")],
        )
