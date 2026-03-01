"""
Migration 0002 — Add Firestore parity fields.

Adds fields to AcademicResult and StudentProfile that exist in the Firestore
schema but were missing from the initial Django model, preventing silent data
loss when toggling between Firebase and Django modes.

AcademicResult additions:
  submitted_at      — when the tutor submitted the result
  submitted_by      — Firebase UID of the submitting tutor
  return_reason     — free-text reason when a tier returns a result
  returned_at       — timestamp of the return action
  returned_by       — Firebase UID of the user who returned it
  returned_by_tier  — which approval tier returned it (DEPT | EXAMS | BOARD)

StudentProfile additions:
  avatar_url           — profile photo URL (Firestore: avatarUrl)
  must_change_password — admin-set flag (Firestore: mustChangePassword)
"""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0001_initial'),
    ]

    operations = [
        # ── AcademicResult: approval-workflow parity fields ──────────────────
        migrations.AddField(
            model_name='academicresult',
            name='submitted_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='academicresult',
            name='submitted_by',
            field=models.CharField(blank=True, max_length=128),
        ),
        migrations.AddField(
            model_name='academicresult',
            name='return_reason',
            field=models.TextField(blank=True),
        ),
        migrations.AddField(
            model_name='academicresult',
            name='returned_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='academicresult',
            name='returned_by',
            field=models.CharField(blank=True, max_length=128),
        ),
        migrations.AddField(
            model_name='academicresult',
            name='returned_by_tier',
            field=models.CharField(blank=True, max_length=10),
        ),

        # ── StudentProfile: Firestore Student interface parity ───────────────
        migrations.AddField(
            model_name='studentprofile',
            name='avatar_url',
            field=models.URLField(blank=True, max_length=500),
        ),
        migrations.AddField(
            model_name='studentprofile',
            name='must_change_password',
            field=models.BooleanField(default=False),
        ),
    ]
