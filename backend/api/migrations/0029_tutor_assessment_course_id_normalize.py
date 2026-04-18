"""
Normalize TutorAssessment.course_id to str(CourseOffering.id).

Context: frontend pages submit course_id in two shapes — the CourseOffering
numeric PK (AssessmentGate) and a legacy Firestore-style mount id
(TutorEvaluation). The new server-side gate matches on str(offering.id),
so any legacy row would look unsubmitted. This one-shot rewrite resolves
legacy rows via (1) CourseOffering.legacy_firestore_id exact match, or
(2) course_code + semester match against CourseOffering. Unresolvable
rows are left untouched and logged.
"""
from django.db import migrations, transaction


def normalize_course_ids(apps, schema_editor):
    TutorAssessment = apps.get_model('api', 'TutorAssessment')
    CourseOffering = apps.get_model('api', 'CourseOffering')

    unresolved = []
    with transaction.atomic():
        for row in TutorAssessment.objects.all().only('id', 'course_id', 'semester'):
            raw = str(row.course_id or '').strip()
            if not raw:
                unresolved.append(row.id)
                continue

            # Already a numeric PK pointing at a real offering? Leave it.
            if raw.isdigit():
                if CourseOffering.objects.filter(pk=int(raw)).exists():
                    continue
                # Numeric but orphaned — try legacy lookup below.

            offering = None

            # 1) legacy_firestore_id match
            offering = CourseOffering.objects.filter(legacy_firestore_id=raw).first()

            # 2) course_code + semester match (one semester section per mount)
            if offering is None and row.semester:
                offering = (
                    CourseOffering.objects
                    .filter(course__code=raw, semester=row.semester)
                    .first()
                )

            if offering is None:
                unresolved.append(row.id)
                continue

            canonical = str(offering.id)
            if row.course_id != canonical:
                row.course_id = canonical
                row.save(update_fields=['course_id'])

    if unresolved:
        # Surface to the migrate command's stderr so ops can audit.
        import sys
        sys.stderr.write(
            f'[0029] {len(unresolved)} TutorAssessment rows could not be '
            f'normalized (ids: {unresolved[:20]}{"…" if len(unresolved) > 20 else ""}). '
            'Review manually.\n'
        )


def noop_reverse(apps, schema_editor):
    # Rewrite is lossy (we overwrite the original string). A reverse
    # migration would have to restore arbitrary legacy strings which we
    # don't have stored anywhere.
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0028_finance_amount_constraints'),
    ]

    operations = [
        migrations.RunPython(normalize_course_ids, noop_reverse),
    ]
