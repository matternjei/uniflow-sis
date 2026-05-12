from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0038_academicconfig_single_open'),
    ]

    operations = [
        migrations.AlterUniqueTogether(
            name='courseoffering',
            unique_together={('course', 'semester', 'year', 'level', 'semester_type')},
        ),
    ]
