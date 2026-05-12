from django.db import migrations


def seed_clinical_skills_flag(apps, schema_editor):
    SystemFeatureFlag = apps.get_model('api', 'SystemFeatureFlag')
    SystemFeatureFlag.objects.get_or_create(
        key='clinical_skills_logbook',
        defaults={'enabled': False},
    )


def unseed_clinical_skills_flag(apps, schema_editor):
    SystemFeatureFlag = apps.get_model('api', 'SystemFeatureFlag')
    SystemFeatureFlag.objects.filter(key='clinical_skills_logbook').delete()


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0039_courseoffering_unique_semester_type'),
    ]

    operations = [
        migrations.RunPython(seed_clinical_skills_flag, unseed_clinical_skills_flag),
    ]
