"""
Normalise legacy 'FREE_TEXT' question types to 'TEXT'.

Migration 0030 seeded the overall free-text question with type='FREE_TEXT',
but the entire frontend contract (types.ts, AssessmentModal, TutorAnalytics,
AdminAssessmentConfig) uses 'TEXT'. The mismatch silently broke:
  1. Student submission — "Next" button disabled on the Overall Feedback step.
  2. Tutor feedback rendering — TutorAnalytics skipped non-'TEXT' answers.
  3. Admin question editor — dropdown had no 'FREE_TEXT' option; edits corrupted.

This migration rewrites any 'FREE_TEXT' entry in AssessmentConfig.questions
(JSONField) to 'TEXT', preserving all other question fields.
"""
from django.db import migrations


def normalise_types(apps, schema_editor):
    AssessmentConfig = apps.get_model("api", "AssessmentConfig")
    for config in AssessmentConfig.objects.all():
        questions = config.questions or []
        changed = False
        for q in questions:
            if isinstance(q, dict) and q.get("type") == "FREE_TEXT":
                q["type"] = "TEXT"
                changed = True
        if changed:
            config.questions = questions
            config.save(update_fields=["questions"])


def reverse(apps, schema_editor):
    # Do not re-introduce the broken type on rollback.
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("api", "0030_seed_assessment_questions"),
    ]
    operations = [
        migrations.RunPython(normalise_types, reverse),
    ]
