from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0015_courseoffering_registration_gate'),
    ]

    operations = [
        migrations.AlterField(
            model_name='academicresult',
            name='score',
            field=models.FloatField(null=True, blank=True),
        ),
        migrations.RunSQL(
            sql="""
                UPDATE api_academicresult
                SET score = NULL, grade = ''
                WHERE exam_score IS NULL
                  AND score = 0
                  AND status NOT IN ('PUBLISHED', 'BOARD_APPROVED', 'ARCHIVED');
            """,
            reverse_sql="""
                UPDATE api_academicresult
                SET score = 0
                WHERE exam_score IS NULL AND score IS NULL;
            """,
        ),
    ]
