"""
Data migration: Seed fine-grained permissions and default role templates.

Permissions are grouped by module (e.g. 'students', 'results', 'fees').
Each default Group gets a curated set of permissions as a baseline template.
Admins can then grant/revoke individual permissions per user as overrides.
"""

from django.db import migrations

# ── Permission definitions grouped by module ─────────────────────────────────
# Format: (codename, human-readable name)

PERMISSION_TREE = {
    'students': [
        ('students.view',             'View students'),
        ('students.edit',             'Edit student profiles'),
        ('students.create',           'Create students'),
        ('students.delete',           'Delete students'),
        ('students.bulk_import',      'Bulk import students'),
        ('students.promote',          'Promote students'),
        ('students.view_directory',   'Access Student Directory'),
    ],
    'results': [
        ('results.view',              'View academic results'),
        ('results.enter_ca',          'Enter CA scores (quiz, midsem)'),
        ('results.enter_exam',        'Enter exam scores'),
        ('results.submit',            'Submit results for approval'),
        ('results.approve_dept',      'Approve results (department level)'),
        ('results.approve_principal', 'Approve results (principal level)'),
        ('results.publish',           'Publish results'),
        ('results.return',            'Return results for correction'),
    ],
    'courses': [
        ('courses.view',              'View courses'),
        ('courses.create',            'Create courses'),
        ('courses.edit',              'Edit courses'),
        ('courses.delete',            'Delete courses'),
        ('courses.mount',             'Mount course offerings'),
    ],
    'registrations': [
        ('registrations.view',        'View course registrations'),
        ('registrations.create',      'Register for courses'),
        ('registrations.manage',      'Manage all registrations'),
    ],
    'fees': [
        ('fees.view',                 'View fee items and bills'),
        ('fees.create',               'Create fee items'),
        ('fees.edit',                 'Edit fee items'),
        ('fees.manage_bills',         'Manage student bills'),
        ('fees.record_payment',       'Record payments'),
    ],
    'clinical': [
        ('clinical.view',             'View clinical postings'),
        ('clinical.create',           'Create clinical postings'),
        ('clinical.manage',           'Manage clinical allocations'),
        ('clinical.record_attendance','Record clinical attendance'),
        ('clinical.log_skills',       'Log clinical skills'),
        ('clinical.score_osce',       'Score OSCE assessments'),
    ],
    'attendance': [
        ('attendance.view',           'View attendance records'),
        ('attendance.record',         'Record attendance'),
        ('attendance.manage',         'Manage all attendance'),
    ],
    'holds': [
        ('holds.view',                'View holds'),
        ('holds.create',              'Create holds'),
        ('holds.release',             'Release holds'),
    ],
    'clearance': [
        ('clearance.view',            'View clearance records'),
        ('clearance.manage',          'Manage clearance'),
        ('clearance.graduate',        'Manage graduation records'),
        ('clearance.nmc',             'Manage NMC records'),
    ],
    'users': [
        ('users.view',                'View user accounts'),
        ('users.create',              'Create user accounts'),
        ('users.edit',                'Edit user accounts'),
        ('users.delete',              'Delete user accounts'),
        ('users.reset_password',      'Reset user passwords'),
        ('users.impersonate',         'Impersonate users'),
        ('users.assign_roles',        'Assign roles and permissions'),
    ],
    'departments': [
        ('departments.view',          'View departments'),
        ('departments.manage',        'Manage departments'),
    ],
    'announcements': [
        ('announcements.view',        'View announcements'),
        ('announcements.create',      'Create announcements'),
        ('announcements.manage',      'Manage all announcements'),
    ],
    'reports': [
        ('reports.view_analytics',    'View analytics dashboards'),
        ('reports.export',            'Export data'),
        ('reports.audit_log',         'View audit logs'),
    ],
    'system': [
        ('system.feature_flags',      'Manage feature flags'),
        ('system.settings',           'Manage system settings'),
        ('system.academic_config',    'Manage academic configuration'),
    ],
    'requests': [
        ('requests.view_own',         'View own service requests'),
        ('requests.create',           'Create service requests'),
        ('requests.manage',           'Manage all service requests'),
    ],
}

# ── Default role templates ────────────────────────────────────────────────────

ROLE_TEMPLATES = {
    'Student': [
        'students.view',
        'results.view',
        'courses.view',
        'registrations.view', 'registrations.create',
        'fees.view',
        'clinical.view',
        'attendance.view',
        'holds.view',
        'announcements.view',
        'requests.view_own', 'requests.create',
    ],
    'Tutor': [
        'students.view', 'students.view_directory',
        'results.view', 'results.enter_ca', 'results.submit',
        'courses.view',
        'registrations.view',
        'clinical.view', 'clinical.record_attendance', 'clinical.log_skills', 'clinical.score_osce',
        'attendance.view', 'attendance.record',
        'announcements.view', 'announcements.create',
        'reports.view_analytics',
    ],
    'HOD': [
        'students.view', 'students.edit', 'students.view_directory', 'students.promote',
        'results.view', 'results.enter_ca', 'results.enter_exam', 'results.submit',
        'results.approve_dept', 'results.return',
        'courses.view', 'courses.create', 'courses.edit', 'courses.mount',
        'registrations.view', 'registrations.manage',
        'fees.view',
        'clinical.view', 'clinical.create', 'clinical.manage',
        'clinical.record_attendance', 'clinical.log_skills', 'clinical.score_osce',
        'attendance.view', 'attendance.record', 'attendance.manage',
        'holds.view', 'holds.create', 'holds.release',
        'clearance.view',
        'users.view', 'users.create', 'users.edit', 'users.reset_password',
        'departments.view',
        'announcements.view', 'announcements.create', 'announcements.manage',
        'reports.view_analytics', 'reports.export',
        'requests.view_own', 'requests.create', 'requests.manage',
    ],
    'Registrar': [
        'students.view', 'students.edit', 'students.view_directory',
        'results.view',
        'courses.view',
        'registrations.view', 'registrations.manage',
        'fees.view', 'fees.create', 'fees.edit', 'fees.manage_bills', 'fees.record_payment',
        'holds.view', 'holds.create', 'holds.release',
        'clearance.view', 'clearance.manage', 'clearance.graduate', 'clearance.nmc',
        'users.view',
        'departments.view',
        'announcements.view', 'announcements.create',
        'reports.view_analytics', 'reports.export',
        'requests.view_own', 'requests.create', 'requests.manage',
    ],
    'Principal': [
        'students.view', 'students.view_directory',
        'results.view', 'results.approve_principal',
        'courses.view',
        'registrations.view',
        'fees.view',
        'clearance.view',
        'announcements.view', 'announcements.create',
        'reports.view_analytics', 'reports.export',
        'requests.view_own',
    ],
    'Admin': [
        # Admin gets ALL permissions
    ],
}


def seed_permissions(apps, schema_editor):
    """Create all permissions and assign them to default groups."""
    ContentType = apps.get_model('contenttypes', 'ContentType')
    Permission = apps.get_model('auth', 'Permission')
    Group = apps.get_model('auth', 'Group')

    # Use a single content type for all custom permissions
    ct, _ = ContentType.objects.get_or_create(
        app_label='api',
        model='uniflow_permission',
        defaults={'app_label': 'api', 'model': 'uniflow_permission'},
    )

    # Create all permissions
    all_perm_ids = []
    codename_to_perm = {}
    for module, perms in PERMISSION_TREE.items():
        for codename, name in perms:
            perm, _ = Permission.objects.get_or_create(
                codename=codename,
                content_type=ct,
                defaults={'name': name},
            )
            all_perm_ids.append(perm.id)
            codename_to_perm[codename] = perm

    # Create groups with permissions
    for group_name, perm_codenames in ROLE_TEMPLATES.items():
        group, _ = Group.objects.get_or_create(name=group_name)
        if group_name == 'Admin':
            # Admin gets all permissions
            group.permissions.set(all_perm_ids)
        else:
            perm_ids = [codename_to_perm[c].id for c in perm_codenames if c in codename_to_perm]
            group.permissions.set(perm_ids)


def unseed_permissions(apps, schema_editor):
    """Remove seeded permissions (reverse migration)."""
    ContentType = apps.get_model('contenttypes', 'ContentType')
    Permission = apps.get_model('auth', 'Permission')

    try:
        ct = ContentType.objects.get(app_label='api', model='uniflow_permission')
        Permission.objects.filter(content_type=ct).delete()
        ct.delete()
    except ContentType.DoesNotExist:
        pass


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0008_seed_test_accounts'),
        ('contenttypes', '0002_remove_content_type_name'),
        ('auth', '0012_alter_user_first_name_max_length'),
    ]

    operations = [
        migrations.RunPython(seed_permissions, unseed_permissions),
    ]
