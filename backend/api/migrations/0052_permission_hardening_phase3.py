from django.db import migrations


PHASE3_PERMISSIONS = {
    'clinical.manage_postings': 'Manage clinical postings',
    'clinical.record_attendance': 'Record clinical attendance',
    'clinical.manage_facilities': 'Manage clinical facilities',
    'clinical.manage_allocations': 'Manage clinical allocations',
    'clinical.manage_skills': 'Manage clinical skills',
    'clinical.log_skills': 'Log clinical skills',
    'clinical.manage_osce_stations': 'Manage OSCE stations',
    'clinical.score_osce': 'Score OSCE assessments',
    'attendance.record': 'Record attendance',
    'attendance.view_summary': 'View attendance summary',
    'attendance.debarment_check': 'Run attendance debarment checks',
    'attendance.manage_corrections': 'Manage attendance corrections',
    'attendance.approve_corrections': 'Approve attendance corrections',
    'students.manage_holds': 'Manage student holds',
    'students.manage_clearance': 'Manage student clearance',
    'students.manage_nmc': 'Manage NMC records',
    'communications.create_announcements': 'Create announcements',
    'communications.manage_calendar': 'Manage calendar events',
    'communications.view_sms_logs': 'View SMS logs',
    'scheduling.manage_exam_slots': 'Manage exam slots',
    'scheduling.manage_class_schedules': 'Manage class schedules',
    'accommodation.manage_hostels': 'Manage hostels',
    'accommodation.manage_rooms': 'Manage rooms',
    'accommodation.manage_allocations': 'Manage room allocations',
    'early_warning.manage_config': 'Manage early-warning configuration',
    'early_warning.manage_interventions': 'Manage early-warning interventions',
    'results.correct': 'Correct results',
    'results.historical_import': 'Import historical results',
    'results.manage_gpa_snapshots': 'Manage GPA snapshots',
    'results.manage_assessment_config': 'Manage assessment configuration',
    'system.manage_request_types': 'Manage request types',
    'system.view_job_logs': 'View job logs',
    'users.manage_guardians': 'Manage guardians',
}

HOD_ALLOWED = {
    'clinical.manage_postings',
    'clinical.record_attendance',
    'clinical.manage_facilities',
    'clinical.manage_allocations',
    'clinical.manage_skills',
    'clinical.log_skills',
    'clinical.manage_osce_stations',
    'clinical.score_osce',
    'attendance.record',
    'attendance.view_summary',
    'attendance.debarment_check',
    'attendance.manage_corrections',
    'students.manage_holds',
    'students.manage_clearance',
    'students.manage_nmc',
    'communications.create_announcements',
    'communications.view_sms_logs',
    'scheduling.manage_exam_slots',
    'scheduling.manage_class_schedules',
    'early_warning.manage_interventions',
    'results.correct',
    'results.manage_gpa_snapshots',
    'results.manage_assessment_config',
}

TUTOR_ALLOWED = {
    'clinical.record_attendance',
    'clinical.log_skills',
    'clinical.score_osce',
    'attendance.record',
    'attendance.view_summary',
    'attendance.debarment_check',
    'attendance.manage_corrections',
    'communications.create_announcements',
    'early_warning.manage_interventions',
}

RETIRED_LEGACY_PERMISSIONS = {
    'courses.create',
    'courses.edit',
    'courses.delete',
    'courses.mount',
    'fees.create',
    'fees.edit',
    'clinical.create',
    'clinical.manage',
    'attendance.manage',
    'holds.create',
    'holds.release',
    'clearance.manage',
    'clearance.graduate',
    'clearance.nmc',
    'announcements.create',
    'announcements.manage',
    'system.feature_flags',
    'system.academic_config',
    'users.impersonate',
}


def apply_phase3_permissions(apps, schema_editor):
    Group = apps.get_model('auth', 'Group')
    Permission = apps.get_model('auth', 'Permission')
    ContentType = apps.get_model('contenttypes', 'ContentType')

    content_type, _ = ContentType.objects.get_or_create(
        app_label='api',
        model='uniflow_permission',
    )

    permissions = {}
    for codename, name in PHASE3_PERMISSIONS.items():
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
            permissions['attendance.approve_corrections'],
            permissions['accommodation.manage_hostels'],
            permissions['accommodation.manage_rooms'],
            permissions['accommodation.manage_allocations'],
        )

    tutor = Group.objects.filter(name='Tutor').first()
    if tutor:
        tutor.permissions.add(*(permissions[codename] for codename in TUTOR_ALLOWED))
        tutor.permissions.remove(permissions['attendance.approve_corrections'])

    for group in Group.objects.filter(name__in=['Student', 'Principal']):
        group.permissions.remove(*permissions.values())

    retired = list(
        Permission.objects.filter(
            content_type=content_type,
            codename__in=RETIRED_LEGACY_PERMISSIONS,
        )
    )
    for group in Group.objects.all():
        group.permissions.remove(*retired)
    Permission.objects.filter(
        content_type=content_type,
        codename__in=RETIRED_LEGACY_PERMISSIONS,
    ).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0051_permission_hardening_phase2'),
    ]

    operations = [
        migrations.RunPython(apply_phase3_permissions, migrations.RunPython.noop),
    ]
