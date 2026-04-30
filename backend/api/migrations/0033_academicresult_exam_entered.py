from django.db import migrations, models


def backfill_exam_entered(apps, schema_editor):
    AcademicResult = apps.get_model('api', 'AcademicResult')
    final_statuses = {'DEPT_APPROVED', 'PRINCIPAL_APPROVED', 'APPROVED', 'PUBLISHED'}
    for row in AcademicResult.objects.all().only('id', 'status', 'exam_score'):
        should_mark = row.status in final_statuses and row.exam_score is not None
        AcademicResult.objects.filter(pk=row.pk).update(exam_entered=should_mark)


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0032_normalize_active_config_and_exam_components'),
    ]

    operations = [
        migrations.AddField(
            model_name='academicresult',
            name='exam_entered',
            field=models.BooleanField(default=False, help_text='True only after a final exam score has intentionally been entered.'),
        ),
        migrations.RunPython(backfill_exam_entered, migrations.RunPython.noop),
    ]
