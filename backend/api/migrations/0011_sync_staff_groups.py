"""Assign Django auth Groups to existing StaffProfile users based on their role."""

from django.db import migrations

ROLE_TO_GROUP = {
    'ADMIN': 'Admin',
    'HOD': 'HOD',
    'TUTOR': 'Tutor',
}


def sync_groups(apps, schema_editor):
    StaffProfile = apps.get_model('api', 'StaffProfile')
    Group = apps.get_model('auth', 'Group')

    for profile in StaffProfile.objects.select_related('user').all():
        group_name = ROLE_TO_GROUP.get(profile.role)
        if not group_name:
            continue
        group, _ = Group.objects.get_or_create(name=group_name)
        profile.user.groups.set([group])


def unsync_groups(apps, schema_editor):
    StaffProfile = apps.get_model('api', 'StaffProfile')
    for profile in StaffProfile.objects.select_related('user').all():
        profile.user.groups.clear()


class Migration(migrations.Migration):
    dependencies = [
        ('api', '0010_academicconfig_absence_debarment_threshold'),
    ]
    operations = [
        migrations.RunPython(sync_groups, unsync_groups),
    ]
