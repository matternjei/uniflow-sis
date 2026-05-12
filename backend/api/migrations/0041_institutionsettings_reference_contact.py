from django.db import migrations, models


def update_reference_contact(apps, schema_editor):
    InstitutionSettings = apps.get_model('api', 'InstitutionSettings')
    settings = InstitutionSettings.objects.filter(pk=1).first()
    if not settings:
        return

    changed = False
    if settings.website == 'ntcbolga.edu.gh':
        settings.website = 'ntcbolga.com'
        changed = True
    if settings.email == 'info@ntcbolga.edu.gh':
        settings.email = 'info@ntcbolga.com'
        changed = True
    if changed:
        settings.save(update_fields=['website', 'email', 'updated_at'])


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0040_seed_clinical_skills_feature_flag'),
    ]

    operations = [
        migrations.AlterField(
            model_name='institutionsettings',
            name='website',
            field=models.CharField(default='ntcbolga.com', max_length=150),
        ),
        migrations.AlterField(
            model_name='institutionsettings',
            name='email',
            field=models.EmailField(default='info@ntcbolga.com', max_length=254),
        ),
        migrations.RunPython(update_reference_contact, migrations.RunPython.noop),
    ]
