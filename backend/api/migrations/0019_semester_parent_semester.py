from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0018_courseoffering_semester_type'),
    ]

    operations = [
        migrations.AddField(
            model_name='semester',
            name='parent_semester',
            field=models.ForeignKey(
                blank=True,
                help_text='For RESIT semesters: the REGULAR semester this resit is based on.',
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='resit_semesters',
                to='api.semester',
            ),
        ),
    ]
