from django.db import migrations, models


def normalize_open_configs(apps, schema_editor):
    AcademicConfig = apps.get_model('api', 'AcademicConfig')
    open_configs = list(
        AcademicConfig.objects
        .filter(is_open=True)
        .order_by('-academic_year', '-semester', '-id')
    )
    if len(open_configs) <= 1:
        return
    keep = open_configs[0]
    AcademicConfig.objects.filter(is_open=True).exclude(pk=keep.pk).update(is_open=False)


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0037_staffprofile_sex'),
    ]

    operations = [
        migrations.RunPython(normalize_open_configs, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name='academicconfig',
            constraint=models.UniqueConstraint(
                condition=models.Q(is_open=True),
                fields=('is_open',),
                name='unique_open_academic_config',
            ),
        ),
    ]
