"""
UniFlow SIS — Post-migration validation command.

Usage:
    python manage.py validate_migration                    # all checks
    python manage.py validate_migration --collection users # validate one collection
    python manage.py validate_migration --fix              # auto-fix known issues
"""

import os
import re

from django.core.management.base import BaseCommand

import firebase_admin
from firebase_admin import credentials, firestore


# Map Firestore collection names to Django models
COLLECTION_MODEL_MAP = {
    'departments': ('Department', 'legacy_firestore_id'),
    'courses': ('Course', 'legacy_firestore_id'),
    'programmes': ('Programme', 'legacy_firestore_id'),
    'programme_courses': ('ProgrammeCourse', 'legacy_firestore_id'),
    'course_prerequisites': ('CoursePrerequisite', 'legacy_firestore_id'),
    'users': (None, 'legacy_firestore_id'),  # special: StudentProfile + StaffProfile
    'user_auth_map': ('UserAuthMap', 'firebase_uid'),
    'mounted_courses': ('CourseOffering', 'legacy_firestore_id'),
    'registrations': ('CourseRegistration', 'legacy_firestore_id'),
    'academic_results': ('AcademicResult', 'legacy_firestore_id'),
    'gpa_history': ('GpaSnapshot', 'legacy_firestore_id'),
    'fee_items': ('FeeItem', 'legacy_firestore_id'),
    'student_bills': ('StudentBill', 'legacy_firestore_id'),
    'student_bill_items': ('StudentBillItem', 'legacy_firestore_id'),
    'payments': ('PaymentRecord', 'legacy_firestore_id'),
    'holds': ('Hold', 'legacy_firestore_id'),
    'clearance_records': ('ClearanceRecord', 'legacy_firestore_id'),
    'graduation_records': ('GraduationRecord', 'legacy_firestore_id'),
    'nmc_records': ('NmcRecord', 'legacy_firestore_id'),
    'clinical_facilities': ('ClinicalFacility', 'legacy_firestore_id'),
    'clinical_postings': ('ClinicalPosting', 'legacy_firestore_id'),
    'clinical_allocations': ('ClinicalAllocation', 'legacy_firestore_id'),
    'clinical_attendance': ('ClinicalAttendance', 'legacy_firestore_id'),
    'clinical_skill_definitions': ('ClinicalSkillDefinition', 'legacy_firestore_id'),
    'clinical_skill_logs': ('ClinicalSkillLog', 'legacy_firestore_id'),
    'osce_stations': ('OsceStation', 'legacy_firestore_id'),
    'osce_scores': ('OsceScore', 'legacy_firestore_id'),
    'schedules': ('ClassSchedule', 'legacy_firestore_id'),
    'exam_timetable': ('ExamSlot', 'legacy_firestore_id'),
    'attendance': ('AttendanceRecord', 'legacy_firestore_id'),
    'announcements': ('Announcement', 'legacy_firestore_id'),
    'notifications': ('AppNotification', 'legacy_firestore_id'),
    'service_requests': ('ServiceRequest', 'legacy_firestore_id'),
    'request_types': ('RequestTypeConfig', 'legacy_firestore_id'),
    'tutor_assessments': ('TutorAssessment', 'legacy_firestore_id'),
    'audit_logs': ('AuditLog', 'legacy_firestore_id'),
}


class Command(BaseCommand):
    help = 'Validate Firestore-to-PostgreSQL migration data integrity'

    def add_arguments(self, parser):
        parser.add_argument('--collection', type=str, help='Validate a single collection')
        parser.add_argument('--fix', action='store_true', help='Auto-fix known issues')

    def handle(self, *args, **options):
        self._init_firebase()
        self.db = firestore.client()
        self.fix = options.get('fix', False)
        self.errors = 0
        self.warnings = 0
        collection = options.get('collection')

        self.stdout.write(f'\n{"="*60}')
        self.stdout.write('POST-MIGRATION VALIDATION')
        self.stdout.write(f'{"="*60}\n')

        # 1. Count validation
        self.stdout.write(self.style.HTTP_INFO('1. COUNT VALIDATION'))
        self._validate_counts(collection)

        # 2. Referential integrity
        self.stdout.write(self.style.HTTP_INFO('\n2. REFERENTIAL INTEGRITY'))
        self._validate_referential_integrity()

        # 3. Data integrity
        self.stdout.write(self.style.HTTP_INFO('\n3. DATA INTEGRITY'))
        self._validate_data_integrity()

        # 4. Course ID consistency
        self.stdout.write(self.style.HTTP_INFO('\n4. COURSE ID CONSISTENCY'))
        self._validate_course_ids()

        # 5. User mapping
        self.stdout.write(self.style.HTTP_INFO('\n5. USER MAPPING'))
        self._validate_user_mapping()

        # Summary
        self.stdout.write(f'\n{"="*60}')
        if self.errors == 0:
            self.stdout.write(self.style.SUCCESS(
                f'VALIDATION PASSED — {self.warnings} warnings, 0 errors'
            ))
        else:
            self.stdout.write(self.style.ERROR(
                f'VALIDATION FAILED — {self.errors} errors, {self.warnings} warnings'
            ))

    def _init_firebase(self):
        if firebase_admin._apps:
            return
        cred_path = os.environ.get('GOOGLE_APPLICATION_CREDENTIALS')
        if not cred_path:
            local = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'serviceAccountKey.json')
            local = os.path.normpath(local)
            if os.path.exists(local):
                cred_path = local
        if cred_path:
            firebase_admin.initialize_app(credentials.Certificate(cred_path))
        else:
            firebase_admin.initialize_app()

    def _get_model(self, model_name):
        import importlib
        models = importlib.import_module('api.models')
        return getattr(models, model_name)

    def _validate_counts(self, collection=None):
        collections = [collection] if collection else COLLECTION_MODEL_MAP.keys()
        for coll in collections:
            if coll not in COLLECTION_MODEL_MAP:
                self.stdout.write(f'  Unknown collection: {coll}')
                continue
            model_name, _ = COLLECTION_MODEL_MAP[coll]
            try:
                if coll == 'users':
                    # Count both StudentProfile + StaffProfile
                    sp = self._get_model('StudentProfile').objects.count()
                    stf = self._get_model('StaffProfile').objects.count()
                    pg_count = sp + stf
                else:
                    model_cls = self._get_model(model_name)
                    pg_count = model_cls.objects.count()
            except Exception:
                pg_count = 0

            # Get Firestore count
            try:
                fs_docs = list(self.db.collection(coll).stream())
                fs_count = len(fs_docs)
            except Exception:
                fs_count = 0

            status = 'OK' if pg_count >= fs_count else 'MISMATCH'
            style = self.style.SUCCESS if status == 'OK' else self.style.ERROR
            self.stdout.write(style(
                f'  {coll:35s} Firestore: {fs_count:5d}  PG: {pg_count:5d}  {status}'
            ))
            if pg_count < fs_count:
                self.errors += 1

    def _validate_referential_integrity(self):
        from api.models import (
            CourseRegistration, AcademicResult, StudentBill,
            StudentBillItem, ClinicalAllocation, ClinicalAttendance,
            ClinicalSkillLog, OsceScore, AttendanceRecord,
        )
        checks = [
            ('CourseRegistration.student', CourseRegistration.objects.filter(student__isnull=True).count()),
            ('CourseRegistration.offering', CourseRegistration.objects.filter(offering__isnull=True).count()),
            ('AcademicResult.student', AcademicResult.objects.filter(student__isnull=True).count()),
            ('StudentBill.student', StudentBill.objects.filter(student__isnull=True).count()),
            ('StudentBillItem.bill', StudentBillItem.objects.filter(bill__isnull=True).count()),
            ('ClinicalAllocation.posting', ClinicalAllocation.objects.filter(posting__isnull=True).count()),
            ('ClinicalAllocation.student', ClinicalAllocation.objects.filter(student__isnull=True).count()),
            ('ClinicalAttendance.posting', ClinicalAttendance.objects.filter(posting__isnull=True).count()),
            ('ClinicalSkillLog.student', ClinicalSkillLog.objects.filter(student__isnull=True).count()),
            ('OsceScore.student', OsceScore.objects.filter(student__isnull=True).count()),
            ('AttendanceRecord.student', AttendanceRecord.objects.filter(student__isnull=True).count()),
        ]
        for label, count in checks:
            if count > 0:
                self.stdout.write(self.style.ERROR(f'  BROKEN FK: {label} — {count} null references'))
                self.errors += 1
            else:
                self.stdout.write(self.style.SUCCESS(f'  {label} — OK'))

    def _validate_data_integrity(self):
        from api.models import AcademicResult, GpaSnapshot
        # Scores 0-100
        bad_scores = AcademicResult.objects.filter(score__gt=100).count()
        neg_scores = AcademicResult.objects.filter(score__lt=0).count()
        if bad_scores or neg_scores:
            self.stdout.write(self.style.ERROR(
                f'  AcademicResult scores: {bad_scores} > 100, {neg_scores} < 0'
            ))
            self.errors += 1
            if self.fix:
                AcademicResult.objects.filter(score__gt=100).update(score=100)
                AcademicResult.objects.filter(score__lt=0).update(score=0)
                self.stdout.write('    FIXED: clamped to 0-100')
        else:
            self.stdout.write(self.style.SUCCESS('  AcademicResult scores: all 0-100 — OK'))

        # Valid grades
        valid_grades = {'A+', 'A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'E', 'F', 'IC', 'W', 'I', ''}
        all_grades = set(AcademicResult.objects.values_list('grade', flat=True).distinct())
        invalid_grades = all_grades - valid_grades
        if invalid_grades:
            self.stdout.write(self.style.WARNING(f'  Non-standard grades found: {invalid_grades}'))
            self.warnings += 1
        else:
            self.stdout.write(self.style.SUCCESS('  AcademicResult grades: all valid — OK'))

        # GPA 0.0-4.0
        bad_gpa = GpaSnapshot.objects.filter(cgpa__gt=4.0).count()
        neg_gpa = GpaSnapshot.objects.filter(cgpa__lt=0).count()
        if bad_gpa or neg_gpa:
            self.stdout.write(self.style.ERROR(
                f'  GpaSnapshot CGPA: {bad_gpa} > 4.0, {neg_gpa} < 0'
            ))
            self.errors += 1
        else:
            self.stdout.write(self.style.SUCCESS('  GpaSnapshot CGPA: all 0.0-4.0 — OK'))

    def _validate_course_ids(self):
        from api.models import Course, AcademicResult
        # No c_ prefixes in Course codes
        bad_prefix = Course.objects.filter(code__startswith='c_').count()
        if bad_prefix:
            self.stdout.write(self.style.ERROR(f'  Courses with c_ prefix: {bad_prefix}'))
            self.errors += 1
            if self.fix:
                for c in Course.objects.filter(code__startswith='c_'):
                    old = c.code
                    c.code = re.sub(r'^c_', '', c.code)
                    if ' ' not in c.code:
                        c.code = re.sub(r'([A-Za-z]+)(\d+)', r'\1 \2', c.code)
                    c.code = c.code.upper()
                    c.save()
                    self.stdout.write(f'    FIXED: {old} → {c.code}')
        else:
            self.stdout.write(self.style.SUCCESS('  No c_ prefixes in Course codes — OK'))

        # No unspaced codes in results
        unspaced = AcademicResult.objects.exclude(course_code='').exclude(
            course_code__regex=r'^[A-Z]+ \d+$'
        ).values_list('course_code', flat=True).distinct()[:10]
        if unspaced:
            self.stdout.write(self.style.WARNING(
                f'  Non-standard result course_codes: {list(unspaced)}'
            ))
            self.warnings += 1
        else:
            self.stdout.write(self.style.SUCCESS('  AcademicResult course_codes: all normalized — OK'))

    def _validate_user_mapping(self):
        from api.models import UserAuthMap, StudentProfile, StaffProfile
        # Every auth map entry should map to a user doc
        orphan_maps = 0
        for uam in UserAuthMap.objects.all():
            has_student = StudentProfile.objects.filter(legacy_firestore_id=uam.user_doc_id).exists()
            has_staff = StaffProfile.objects.filter(legacy_firestore_id=uam.user_doc_id).exists()
            if not has_student and not has_staff:
                orphan_maps += 1
        if orphan_maps:
            self.stdout.write(self.style.WARNING(
                f'  UserAuthMap entries with no matching profile: {orphan_maps}'
            ))
            self.warnings += 1
        else:
            self.stdout.write(self.style.SUCCESS('  All UserAuthMap entries have matching profiles — OK'))

        # Check student counts
        student_count = StudentProfile.objects.count()
        staff_count = StaffProfile.objects.count()
        self.stdout.write(f'  Students: {student_count}, Staff: {staff_count}')
