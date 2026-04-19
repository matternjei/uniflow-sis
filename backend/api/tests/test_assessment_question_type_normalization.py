"""
Migration 0031 rewrites any legacy 'FREE_TEXT' question type in
AssessmentConfig.questions to 'TEXT', matching the frontend contract in
types.ts / AssessmentModal / TutorAnalytics / AdminAssessmentConfig.

The bug it fixes: migration 0030 seeded the overall free-text question with
type='FREE_TEXT' while the entire frontend validates only 'TEXT'. That made
the wizard "Next" button permanently disabled on the last step.

Regression guard: the seeded AssessmentConfig must have zero 'FREE_TEXT'
entries after migrations run, and re-running the normaliser is a no-op.
"""
import importlib

from django.test import TestCase

from api.models import AssessmentConfig

_mig = importlib.import_module(
    "api.migrations.0031_normalize_assessment_question_type"
)


class AssessmentQuestionTypeNormalizationTests(TestCase):
    def test_no_free_text_type_survives_migrations(self):
        """After all migrations run, no question should carry the broken type."""
        for config in AssessmentConfig.objects.all():
            types = {q.get("type") for q in (config.questions or []) if isinstance(q, dict)}
            self.assertNotIn(
                "FREE_TEXT", types,
                f"AssessmentConfig(id={config.pk}) still has FREE_TEXT questions",
            )

    def test_normaliser_rewrites_free_text_to_text(self):
        """Inserting a broken row and re-running the normaliser must heal it."""
        broken = AssessmentConfig.objects.create(
            semester="2", is_active=False,
            questions=[
                {"id": "r1", "order": 1, "category": "X",
                 "text": "rate me", "type": "RATING_5_STAR"},
                {"id": "t1", "order": 2, "category": "Overall Feedback",
                 "text": "say more", "type": "FREE_TEXT"},
            ],
            updated_by="test",
        )

        # Run the normaliser. It iterates AssessmentConfig.objects.all(),
        # so passing a fake `apps` that returns the real model is enough.
        class _Apps:
            def get_model(self, app_label, model_name):
                return AssessmentConfig
        _mig.normalise_types(_Apps(), None)

        broken.refresh_from_db()
        types = [q["type"] for q in broken.questions]
        self.assertEqual(types, ["RATING_5_STAR", "TEXT"])

        # Idempotent: re-running does nothing.
        _mig.normalise_types(_Apps(), None)
        broken.refresh_from_db()
        types = [q["type"] for q in broken.questions]
        self.assertEqual(types, ["RATING_5_STAR", "TEXT"])
