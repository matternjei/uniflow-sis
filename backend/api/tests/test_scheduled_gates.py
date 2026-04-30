"""
PR 4 — Scheduled registration gates.

Covers ``AutomationService.enforce_scheduled_gates`` and the
``enforce_scheduled_gates_task`` Celery task. CELERY_TASK_ALWAYS_EAGER is
on in tests so the task runs synchronously inside ``.delay()``.

* gate opens when ``registration_open_at`` is in the past,
* gate closes when ``registration_close_at`` is in the past,
* close wins over open if both have fired,
* ``auto_gate_enabled=False`` keeps the manual-only behaviour intact,
* idempotent — re-running with no schedule change writes no audit row,
* AuditLog entry written on every actual transition.
"""
from __future__ import annotations

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from api.models.academics import AcademicConfig
from api.models.system import AuditLog
from api.services.automation_service import (
    AutomationService,
    enforce_scheduled_gates_task,
)


class EnforceScheduledGatesTests(TestCase):
    def setUp(self):
        AcademicConfig.objects.all().delete()
        AuditLog.objects.filter(action='AUTO_GATE_TRANSITION').delete()
        self.now = timezone.now()

    def _cfg(self, **kwargs) -> AcademicConfig:
        defaults = dict(
            academic_year='2024/2025',
            semester='1',
            is_open=False,
            fee_gate_open=False,
            auto_gate_enabled=True,
        )
        defaults.update(kwargs)
        return AcademicConfig.objects.create(**defaults)

    def test_open_at_past_opens_gate(self):
        cfg = self._cfg(registration_open_at=self.now - timedelta(minutes=5))
        result = AutomationService().enforce_scheduled_gates(now=self.now)
        cfg.refresh_from_db()
        self.assertTrue(cfg.is_open)
        self.assertTrue(cfg.fee_gate_open)
        self.assertEqual(result['opened'], [cfg.id])
        self.assertEqual(result['closed'], [])
        self.assertEqual(
            AuditLog.objects.filter(action='AUTO_GATE_TRANSITION').count(), 1
        )

    def test_close_at_past_closes_gate(self):
        cfg = self._cfg(
            is_open=True, fee_gate_open=True,
            registration_close_at=self.now - timedelta(minutes=1),
        )
        AutomationService().enforce_scheduled_gates(now=self.now)
        cfg.refresh_from_db()
        self.assertFalse(cfg.is_open)
        self.assertFalse(cfg.fee_gate_open)

    def test_close_wins_over_open_when_both_past(self):
        cfg = self._cfg(
            is_open=False, fee_gate_open=False,
            registration_open_at=self.now - timedelta(hours=2),
            registration_close_at=self.now - timedelta(minutes=10),
        )
        AutomationService().enforce_scheduled_gates(now=self.now)
        cfg.refresh_from_db()
        self.assertFalse(cfg.is_open)

    def test_disabled_flag_skips_config(self):
        cfg = self._cfg(
            auto_gate_enabled=False,
            registration_open_at=self.now - timedelta(hours=1),
        )
        AutomationService().enforce_scheduled_gates(now=self.now)
        cfg.refresh_from_db()
        self.assertFalse(cfg.is_open)
        self.assertFalse(
            AuditLog.objects.filter(action='AUTO_GATE_TRANSITION').exists()
        )

    def test_idempotent_no_audit_when_state_unchanged(self):
        cfg = self._cfg(
            is_open=True, fee_gate_open=True,
            registration_open_at=self.now - timedelta(hours=1),
        )
        AutomationService().enforce_scheduled_gates(now=self.now)
        AutomationService().enforce_scheduled_gates(now=self.now)
        # No transition fired → no audit row.
        self.assertEqual(
            AuditLog.objects.filter(
                action='AUTO_GATE_TRANSITION', entity_id=str(cfg.id),
            ).count(),
            0,
        )

    def test_celery_task_runs_eagerly(self):
        cfg = self._cfg(registration_open_at=self.now - timedelta(minutes=5))
        result = enforce_scheduled_gates_task.delay().get()
        cfg.refresh_from_db()
        self.assertTrue(cfg.is_open)
        self.assertEqual(result['change_count'], 1)
