from django.db import migrations


PHASE2_PERMISSIONS = {
    'students.promote': 'Promote students',
    'students.graduate': 'Graduate students',
    'students.demote': 'Demote students',
    'students.update_standing': 'Update academic standing',
    'academics.manage_sessions': 'Manage academic sessions',
    'academics.manage_config': 'Manage academic configuration',
    'academics.manage_courses': 'Manage courses and offerings',
    'academics.manage_programmes': 'Manage programmes and curriculum',
    'academics.manage_mounting': 'Manage course mounting',
    'academics.manage_semesters': 'Manage semesters',
    'academics.promotion_rules': 'Manage promotion rules',
    'fees.manage_catalog': 'Manage fee catalog',
    'fees.bulk_adjust': 'Bulk adjust fee items',
    'fees.manage_bills': 'Manage student bills',
    'fees.bulk_generate': 'Bulk generate bills',
    'fees.manage_bill_items': 'Manage bill items',
}

HOD_ALLOWED = {
    'students.promote',
    'students.graduate',
    'students.update_standing',
    'academics.manage_courses',
    'academics.manage_programmes',
    'academics.manage_mounting',
    'academics.manage_semesters',
    'fees.manage_catalog',
    'fees.manage_bills',
    'fees.manage_bill_items',
}


def apply_phase2_permissions(apps, schema_editor):
    Group = apps.get_model('auth', 'Group')
    Permission = apps.get_model('auth', 'Permission')
    ContentType = apps.get_model('contenttypes', 'ContentType')

    content_type, _ = ContentType.objects.get_or_create(
        app_label='api',
        model='uniflow_permission',
    )
    permissions = {}
    for codename, name in PHASE2_PERMISSIONS.items():
        permission, _ = Permission.objects.update_or_create(
            content_type=content_type,
            codename=codename,
            defaults={'name': name},
        )
        permissions[codename] = permission

    admin = Group.objects.filter(name='Admin').first()
    if admin:
        admin.permissions.add(*permissions.values())

    hod = Group.objects.filter(name='HOD').first()
    if hod:
        hod.permissions.add(*(permissions[codename] for codename in HOD_ALLOWED))
        hod.permissions.remove(
            permissions['students.demote'],
            permissions['academics.manage_sessions'],
            permissions['academics.manage_config'],
            permissions['academics.promotion_rules'],
            permissions['fees.bulk_adjust'],
            permissions['fees.bulk_generate'],
        )

    forbidden_groups = Group.objects.filter(name__in=['Tutor', 'Student', 'Principal'])
    for group in forbidden_groups:
        group.permissions.remove(*permissions.values())


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0050_user_permission_denies_phase1'),
    ]

    operations = [
        migrations.RunPython(apply_phase2_permissions, migrations.RunPython.noop),
    ]
