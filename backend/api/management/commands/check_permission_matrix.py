from django.contrib.auth.models import Group, Permission
from django.contrib.contenttypes.models import ContentType
from django.core.management.base import BaseCommand


ACTIVE_ROLES = ['Admin', 'HOD', 'Tutor', 'Student', 'Principal']
ENFORCED_PERMISSIONS = [
    'users.assign_roles',
    'results.enter_ca',
    'results.enter_exam',
    'results.submit',
    'results.return',
    'results.publish',
    'results.approve_principal',
    'results.approve_dept',
    'fees.record_payment',
    'system.settings',
    'reports.audit_log',
    'reports.view_analytics',
    'students.promote',
    'students.graduate',
    'students.demote',
    'students.update_standing',
    'academics.manage_sessions',
    'academics.manage_config',
    'academics.manage_courses',
    'academics.manage_programmes',
    'academics.manage_mounting',
    'academics.manage_semesters',
    'academics.promotion_rules',
    'fees.manage_catalog',
    'fees.bulk_adjust',
    'fees.manage_bills',
    'fees.bulk_generate',
    'fees.manage_bill_items',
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
    'attendance.approve_corrections',
    'students.manage_holds',
    'students.manage_clearance',
    'registrations.manage_clearances',
    'students.manage_nmc',
    'communications.create_announcements',
    'communications.manage_calendar',
    'communications.view_sms_logs',
    'scheduling.manage_exam_slots',
    'scheduling.manage_class_schedules',
    'accommodation.manage_hostels',
    'accommodation.manage_rooms',
    'accommodation.manage_allocations',
    'early_warning.manage_config',
    'early_warning.manage_interventions',
    'results.correct',
    'results.historical_import',
    'results.manage_gpa_snapshots',
    'results.manage_assessment_config',
    'system.manage_request_types',
    'system.view_job_logs',
    'users.manage_guardians',
]
ENDPOINT_ROLE_LAYER = {
    'users.assign_roles': {'Admin'},
    'results.enter_ca': {'Admin', 'HOD', 'Tutor'},
    'results.enter_exam': {'Admin', 'HOD'},
    'results.submit': {'Admin', 'HOD', 'Tutor'},
    'results.return': {'Admin', 'HOD'},
    'results.publish': {'Admin'},
    'results.approve_principal': {'Admin', 'Principal'},
    'results.approve_dept': {'Admin', 'HOD'},
    'fees.record_payment': {'Admin', 'HOD', 'Registrar'},
    'system.settings': {'Admin'},
    'reports.audit_log': {'Admin'},
    'reports.view_analytics': {'Admin', 'HOD', 'Tutor', 'Principal'},
    'students.promote': {'Admin', 'HOD'},
    'students.graduate': {'Admin', 'HOD'},
    'students.demote': {'Admin'},
    'students.update_standing': {'Admin', 'HOD'},
    'academics.manage_sessions': {'Admin'},
    'academics.manage_config': {'Admin'},
    'academics.manage_courses': {'Admin', 'HOD'},
    'academics.manage_programmes': {'Admin', 'HOD'},
    'academics.manage_mounting': {'Admin', 'HOD'},
    'academics.manage_semesters': {'Admin', 'HOD'},
    'academics.promotion_rules': {'Admin'},
    'fees.manage_catalog': {'Admin', 'HOD'},
    'fees.bulk_adjust': {'Admin'},
    'fees.manage_bills': {'Admin', 'HOD', 'Registrar'},
    'fees.bulk_generate': {'Admin'},
    'fees.manage_bill_items': {'Admin', 'HOD', 'Registrar'},
    'clinical.manage_postings': {'Admin', 'HOD'},
    'clinical.record_attendance': {'Admin', 'HOD', 'Tutor'},
    'clinical.manage_facilities': {'Admin', 'HOD'},
    'clinical.manage_allocations': {'Admin', 'HOD'},
    'clinical.manage_skills': {'Admin', 'HOD'},
    'clinical.log_skills': {'Admin', 'HOD', 'Tutor'},
    'clinical.manage_osce_stations': {'Admin', 'HOD'},
    'clinical.score_osce': {'Admin', 'HOD', 'Tutor'},
    'attendance.record': {'Admin', 'HOD', 'Tutor'},
    'attendance.view_summary': {'Admin', 'HOD', 'Tutor'},
    'attendance.debarment_check': {'Admin', 'HOD', 'Tutor'},
    'attendance.manage_corrections': {'Admin', 'HOD', 'Tutor'},
    'attendance.approve_corrections': {'Admin'},
    'students.manage_holds': {'Admin', 'HOD'},
    'students.manage_clearance': {'Admin', 'HOD'},
    'registrations.manage_clearances': {'Admin', 'HOD'},
    'students.manage_nmc': {'Admin', 'HOD'},
    'communications.create_announcements': {'Admin', 'HOD', 'Tutor'},
    'communications.manage_calendar': {'Admin'},
    'communications.view_sms_logs': {'Admin', 'HOD'},
    'scheduling.manage_exam_slots': {'Admin', 'HOD'},
    'scheduling.manage_class_schedules': {'Admin', 'HOD'},
    'accommodation.manage_hostels': {'Admin'},
    'accommodation.manage_rooms': {'Admin'},
    'accommodation.manage_allocations': {'Admin'},
    'early_warning.manage_config': {'Admin'},
    'early_warning.manage_interventions': {'Admin', 'HOD', 'Tutor'},
    'results.correct': {'Admin', 'HOD'},
    'results.historical_import': {'Admin'},
    'results.manage_gpa_snapshots': {'Admin', 'HOD'},
    'results.manage_assessment_config': {'Admin', 'HOD'},
    'system.manage_request_types': {'Admin'},
    'system.view_job_logs': {'Admin'},
    'users.manage_guardians': {'Admin'},
}


class Command(BaseCommand):
    help = 'Dry-run active-role permission matrix for privilege hardening.'

    def handle(self, *args, **options):
        content_type = ContentType.objects.filter(
            app_label='api',
            model='uniflow_permission',
        ).first()
        if not content_type:
            self.stdout.write(self.style.ERROR('UniFlow permission content type not found.'))
            return

        permissions = {
            permission.codename
            for permission in Permission.objects.filter(
                content_type=content_type,
                codename__in=ENFORCED_PERMISSIONS,
            )
        }
        role_permissions = {}
        for role in ACTIVE_ROLES:
            group = Group.objects.filter(name=role).first()
            role_permissions[role] = set()
            if group:
                role_permissions[role] = set(
                    group.permissions.filter(content_type=content_type)
                    .values_list('codename', flat=True)
                )

        header = ['Codename', *ACTIVE_ROLES]
        widths = [max(len('Codename'), max(len(c) for c in ENFORCED_PERMISSIONS))]
        widths.extend(max(len(role), 3) for role in ACTIVE_ROLES)
        self.stdout.write(' | '.join(value.ljust(width) for value, width in zip(header, widths)))
        self.stdout.write('-+-'.join('-' * width for width in widths))

        unexpected_lockouts = []
        for codename in ENFORCED_PERMISSIONS:
            row = [codename]
            for role in ACTIVE_ROLES:
                has_codename = role == 'Admin' or codename in role_permissions[role]
                role_allowed = role in ENDPOINT_ROLE_LAYER[codename]
                marker = 'YES' if has_codename else 'NO'
                if role_allowed and not has_codename:
                    marker = 'LOCK'
                    unexpected_lockouts.append(f'{role}: {codename}')
                row.append(marker)
            self.stdout.write(' | '.join(value.ljust(width) for value, width in zip(row, widths)))

        missing_permissions = sorted(set(ENFORCED_PERMISSIONS) - permissions)
        if missing_permissions:
            self.stdout.write(self.style.WARNING(f'Missing permission rows: {", ".join(missing_permissions)}'))

        if unexpected_lockouts:
            self.stdout.write(self.style.WARNING('Unexpected lockouts: ' + ', '.join(unexpected_lockouts)))
        else:
            self.stdout.write(self.style.SUCCESS('Unexpected lockouts: none'))
        self.stdout.write('Expected restriction: audit logs require Admin role plus reports.audit_log.')
