from django.db import migrations, models


def seed_principal_group(apps, schema_editor):
    ContentType = apps.get_model('contenttypes', 'ContentType')
    Permission = apps.get_model('auth', 'Permission')
    Group = apps.get_model('auth', 'Group')

    ct, _ = ContentType.objects.get_or_create(
        app_label='api',
        model='uniflow_permission',
        defaults={'app_label': 'api', 'model': 'uniflow_permission'},
    )
    codenames = [
        'students.view',
        'students.view_directory',
        'results.view',
        'results.approve_principal',
        'courses.view',
        'registrations.view',
        'fees.view',
        'clearance.view',
        'announcements.view',
        'announcements.create',
        'reports.view_analytics',
        'reports.export',
        'requests.view_own',
    ]
    perm_ids = []
    for codename in codenames:
        perm = Permission.objects.filter(content_type=ct, codename=codename).first()
        if perm:
            perm_ids.append(perm.id)
    group, _ = Group.objects.get_or_create(name='Principal')
    if perm_ids:
        group.permissions.set(perm_ids)


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0041_institutionsettings_reference_contact'),
        ('contenttypes', '0002_remove_content_type_name'),
        ('auth', '0012_alter_user_first_name_max_length'),
    ]

    operations = [
        migrations.AlterField(
            model_name='staffprofile',
            name='role',
            field=models.CharField(
                choices=[
                    ('TUTOR', 'Tutor'),
                    ('HOD', 'Head of Department'),
                    ('PRINCIPAL', 'Principal'),
                    ('ADMIN', 'Administrator'),
                ],
                max_length=20,
            ),
        ),
        migrations.RunPython(seed_principal_group, migrations.RunPython.noop),
    ]
