"""
UniFlow SIS — Firestore → PostgreSQL ETL migration command.

Usage:
    python manage.py migrate_firestore                    # migrate all collections
    python manage.py migrate_firestore --collection users # migrate one collection
    python manage.py migrate_firestore --dry-run          # preview without writing
    python manage.py migrate_firestore --batch-size 200   # custom batch size

Requires GOOGLE_APPLICATION_CREDENTIALS env var or serviceAccountKey.json in backend/.
"""

import os
import re
import datetime
from collections import defaultdict

from django.core.management.base import BaseCommand
from django.db import transaction
from django.contrib.auth.models import User as DjangoUser

import firebase_admin
from firebase_admin import credentials, firestore


# ── Collection → model mapping ───────────────────────────────────────────────

COLLECTION_ORDER = [
    # 1. Foundation
    'departments',
    'courses',
    'programmes',
    'programme_courses',
    'course_prerequisites',
    # 2. Users
    'users',
    'user_auth_map',
    # 3. Academic
    'mounted_courses',
    'registrations',
    'academic_results',
    'results',
    'gpa_history',
    # 4. Financial
    'fee_items',
    'student_bills',
    'student_bill_items',
    'payments',
    # 5. Holds & Clearance
    'holds',
    'clearance_records',
    'graduation_records',
    'nmc_records',
    # 6. Clinical
    'clinical_facilities',
    'clinical_postings',
    'clinical_allocations',
    'clinical_attendance',
    'clinical_skill_definitions',
    'clinical_skill_logs',
    'osce_stations',
    'osce_scores',
    # 7. Schedule & Exams
    'schedules',
    'exam_timetable',
    'attendance',
    # 8. Communication
    'announcements',
    'notifications',
    'service_requests',
    'request_types',
    # 9. Assessments & Config
    'tutor_assessments',
    'assessment_components',
    'system_settings',
    'feature_flags',
    # 10. Audit (large, last)
    'audit_logs',
]


class Command(BaseCommand):
    help = 'Migrate data from Firestore to PostgreSQL'

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.id_map = defaultdict(dict)  # {collection: {firestore_id: pg_pk}}
        self.stats = defaultdict(lambda: {'migrated': 0, 'skipped': 0, 'errors': 0})

    def add_arguments(self, parser):
        parser.add_argument('--collection', type=str, help='Migrate a single collection')
        parser.add_argument('--dry-run', action='store_true', help='Preview without writing')
        parser.add_argument('--batch-size', type=int, default=500, help='Batch size')
        parser.add_argument('--bulk', action='store_true', help='Use bulk_create for first-time migration (faster)')
        parser.add_argument('--resume', action='store_true', help='Skip collections where PG count >= Firestore count')

    def handle(self, *args, **options):
        self._init_firebase()
        self.db = firestore.client()

        collection_name = options.get('collection')
        dry_run = options.get('dry_run', False)
        batch_size = options.get('batch_size', 500)
        self.bulk_mode = options.get('bulk', False)
        resume = options.get('resume', False)

        if dry_run:
            self.stdout.write(self.style.WARNING('DRY RUN — no data will be written'))
        if self.bulk_mode:
            self.stdout.write(self.style.WARNING('BULK MODE — using bulk_create'))

        collections = [collection_name] if collection_name else COLLECTION_ORDER

        for coll in collections:
            handler = getattr(self, f'_migrate_{coll.replace("-", "_")}', None)
            if not handler:
                self.stdout.write(self.style.WARNING(f'  No handler for {coll} — skipping'))
                continue

            self.stdout.write(f'\n{"="*60}')
            self.stdout.write(f'Migrating: {coll}')
            self.stdout.write(f'{"="*60}')

            # Special handlers that don't stream a collection
            if coll in ('system_settings', 'feature_flags'):
                if not dry_run:
                    handler()
                else:
                    self.stdout.write(f'  (special collection — would read individual docs)')
                continue

            docs = list(self.db.collection(coll).stream())
            total = len(docs)
            self.stdout.write(f'  Found {total} documents')

            if resume and not dry_run:
                pg_count = self._get_pg_count(coll)
                if pg_count >= total:
                    self.stdout.write(self.style.WARNING(
                        f'  RESUME: PG has {pg_count} rows >= {total} Firestore docs — skipping'
                    ))
                    self.stats[coll]['migrated'] = pg_count
                    continue

            if dry_run:
                self.stats[coll]['migrated'] = total
                continue

            for i in range(0, total, batch_size):
                batch = docs[i:i + batch_size]
                try:
                    with transaction.atomic():
                        for idx, doc in enumerate(batch, start=i + 1):
                            try:
                                before_skip = self.stats[coll]['skipped']
                                handler(doc)
                                if self.stats[coll]['skipped'] == before_skip:
                                    self.stats[coll]['migrated'] += 1
                            except Exception as e:
                                self.stats[coll]['errors'] += 1
                                self.stderr.write(f'  ERROR {coll}/{doc.id}: {e}')
                            # Progress counter every 50 docs
                            if idx % 50 == 0 or idx == total:
                                pct = int(idx * 100 / total)
                                self.stdout.write(f'  Migrating {coll}: {idx}/{total} ({pct}%)...')
                except Exception as e:
                    self.stderr.write(f'  BATCH ERROR: {e}')

            s = self.stats[coll]
            self.stdout.write(self.style.SUCCESS(
                f'  Done: {s["migrated"]} migrated, {s["skipped"]} skipped, {s["errors"]} errors'
            ))

        # Summary
        self.stdout.write(f'\n{"="*60}')
        self.stdout.write('MIGRATION SUMMARY')
        self.stdout.write(f'{"="*60}')
        total_m, total_e = 0, 0
        for coll, s in self.stats.items():
            total_m += s['migrated']
            total_e += s['errors']
            self.stdout.write(f'  {coll:30s}  {s["migrated"]:5d} ok  {s["errors"]:3d} err')
        self.stdout.write(f'  {"TOTAL":30s}  {total_m:5d} ok  {total_e:3d} err')

    def _init_firebase(self):
        if firebase_admin._apps:
            return
        cred_path = os.environ.get('GOOGLE_APPLICATION_CREDENTIALS')
        if not cred_path:
            # Try local file
            local = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'serviceAccountKey.json')
            local = os.path.normpath(local)
            if os.path.exists(local):
                cred_path = local
        if cred_path:
            firebase_admin.initialize_app(credentials.Certificate(cred_path))
        else:
            firebase_admin.initialize_app()

    # ── Helper methods ───────────────────────────────────────────────────────

    def _ts(self, val):
        """Convert Firestore timestamp or ISO string to Python datetime."""
        if val is None:
            return None
        if hasattr(val, 'timestamp'):  # Firestore DatetimeWithNanoseconds
            return val
        if isinstance(val, str):
            try:
                return datetime.datetime.fromisoformat(val.replace('Z', '+00:00'))
            except (ValueError, AttributeError):
                return None
        return None

    def _float(self, val, default=0.0):
        try:
            return float(val) if val is not None else default
        except (ValueError, TypeError):
            return default

    def _int(self, val, default=0):
        try:
            return int(val) if val is not None else default
        except (ValueError, TypeError):
            return default

    def _str(self, val, default=''):
        return str(val) if val else default

    def _normalize_course_code(self, raw):
        """Convert any course ID format to canonical 'HAP 111' (spaced uppercase)."""
        if not raw:
            return ''
        code = str(raw).strip()
        # Strip 'c_' prefix from Firestore doc IDs
        if code.startswith('c_'):
            code = code[2:]
        # Extract course code from mount ID format: 2025_2026_1_HAP111
        if code.count('_') >= 3:
            code = code.rsplit('_', 1)[-1]
        # Insert space between letters and digits: HAP111 → HAP 111
        if ' ' not in code:
            code = re.sub(r'([A-Za-z]+)(\d+)', r'\1 \2', code)
        return code.upper()

    def _course_code_to_id(self, code):
        """Reverse of normalize: 'HAP 111' → 'HAP111'."""
        return code.replace(' ', '') if code else ''

    def _parse_mount_id(self, mount_id):
        """Parse '2025_2026_1_HAP111' → ('2025/2026', '1', 'HAP 111')."""
        if not mount_id:
            return None, None, None
        parts = mount_id.split('_')
        if len(parts) >= 4:
            year = f'{parts[0]}/{parts[1]}'
            semester = parts[2]
            course_code = self._normalize_course_code('_'.join(parts[3:]))
            return year, semester, course_code
        return None, None, None

    def _parse_date(self, val):
        """Parse date string or Firestore timestamp to Python date."""
        if val is None:
            return None
        if hasattr(val, 'date'):
            return val.date() if callable(getattr(val, 'date')) else val.date
        if isinstance(val, str):
            try:
                return datetime.datetime.strptime(val, '%Y-%m-%d').date()
            except ValueError:
                try:
                    return datetime.datetime.fromisoformat(val.replace('Z', '+00:00')).date()
                except (ValueError, AttributeError):
                    return None
        return None

    def _resolve_student(self, student_id):
        """Centralized student resolution with id_map + DB fallback."""
        from api.models import StudentProfile
        if not student_id:
            return None
        # Check id_map first
        pk = self.id_map['students'].get(student_id)
        if pk:
            try:
                return StudentProfile.objects.get(pk=pk)
            except StudentProfile.DoesNotExist:
                pass
        # DB fallback
        return (
            StudentProfile.objects.filter(legacy_firestore_id=student_id).first()
            or StudentProfile.objects.filter(student_id=student_id).first()
        )

    def _resolve_offering(self, mount_id):
        """Centralized offering resolution with id_map + DB fallback."""
        from api.models import CourseOffering
        if not mount_id:
            return None
        # Check id_map first
        pk = self.id_map['mounted_courses'].get(mount_id)
        if pk:
            try:
                return CourseOffering.objects.get(pk=pk)
            except CourseOffering.DoesNotExist:
                pass
        # DB fallback by legacy_firestore_id
        return CourseOffering.objects.filter(legacy_firestore_id=mount_id).first()

    def _get_pg_count(self, collection_name):
        """Get PostgreSQL row count for a collection (for --resume)."""
        MODEL_MAP = {
            'departments': 'Department', 'courses': 'Course', 'programmes': 'Programme',
            'programme_courses': 'ProgrammeCourse', 'course_prerequisites': 'CoursePrerequisite',
            'users': 'StudentProfile', 'user_auth_map': 'UserAuthMap',
            'mounted_courses': 'CourseOffering', 'registrations': 'CourseRegistration',
            'academic_results': 'AcademicResult', 'results': 'AcademicResult',
            'gpa_history': 'GpaSnapshot', 'fee_items': 'FeeItem',
            'student_bills': 'StudentBill', 'student_bill_items': 'StudentBillItem',
            'payments': 'PaymentRecord', 'holds': 'Hold',
            'clearance_records': 'ClearanceRecord', 'graduation_records': 'GraduationRecord',
            'nmc_records': 'NmcRecord', 'clinical_facilities': 'ClinicalFacility',
            'clinical_postings': 'ClinicalPosting', 'clinical_allocations': 'ClinicalAllocation',
            'clinical_attendance': 'ClinicalAttendance',
            'clinical_skill_definitions': 'ClinicalSkillDefinition',
            'clinical_skill_logs': 'ClinicalSkillLog',
            'osce_stations': 'OsceStation', 'osce_scores': 'OsceScore',
            'schedules': 'ClassSchedule', 'exam_timetable': 'ExamSlot',
            'attendance': 'AttendanceRecord', 'announcements': 'Announcement',
            'notifications': 'AppNotification', 'service_requests': 'ServiceRequest',
            'request_types': 'RequestTypeConfig', 'tutor_assessments': 'TutorAssessment',
            'assessment_components': 'AssessmentComponent',
            'audit_logs': 'AuditLog',
        }
        model_name = MODEL_MAP.get(collection_name)
        if not model_name:
            return 0
        try:
            import importlib
            models = importlib.import_module('api.models')
            model_cls = getattr(models, model_name)
            return model_cls.objects.count()
        except Exception:
            return 0

    def _get_or_create_django_user(self, firebase_uid, email='', name=''):
        parts = name.split(' ', 1) if name else ['', '']
        first = parts[0]
        last = parts[1] if len(parts) > 1 else ''
        user, created = DjangoUser.objects.get_or_create(
            username=firebase_uid,
            defaults={
                'email': email,
                'first_name': first,
                'last_name': last,
            },
        )
        # Always sync names if provided and currently empty (fixes users
        # auto-provisioned by FirebaseAuthentication before ETL ran)
        changed = False
        if first and not user.first_name:
            user.first_name = first
            user.last_name = last
            changed = True
        if email and not user.email:
            user.email = email
            changed = True
        user.set_unusable_password()
        user.save()
        return user

    # ── Collection handlers ──────────────────────────────────────────────────

    def _migrate_departments(self, doc):
        from api.models import Department
        d = doc.to_dict()
        obj, _ = Department.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'name': self._str(d.get('name')),
                'code': self._str(d.get('code', doc.id)),
            },
        )
        self.id_map['departments'][doc.id] = obj.pk

    def _migrate_courses(self, doc):
        from api.models import Course
        d = doc.to_dict()
        raw_code = self._str(d.get('code', doc.id))
        normalized_code = self._normalize_course_code(raw_code)
        obj, _ = Course.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'code': normalized_code,
                'title': self._str(d.get('title')),
                'credits': self._int(d.get('credits'), 3),
                'department': self._str(d.get('department')),
                'description': self._str(d.get('description')),
            },
        )
        self.id_map['courses'][doc.id] = obj.pk
        # Also map the normalized code (without space) for lookups
        self.id_map['course_code_to_pk'][normalized_code] = obj.pk
        self.id_map['course_code_to_pk'][self._course_code_to_id(normalized_code)] = obj.pk

    def _migrate_programmes(self, doc):
        from api.models import Programme, Department
        d = doc.to_dict()
        dept_id = d.get('departmentId', '')
        dept = None
        if dept_id and dept_id in self.id_map['departments']:
            dept = Department.objects.get(pk=self.id_map['departments'][dept_id])
        elif dept_id:
            dept = Department.objects.filter(legacy_firestore_id=dept_id).first()
        if not dept:
            dept = Department.objects.first()
        obj, _ = Programme.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'name': self._str(d.get('name')),
                'award_type': self._str(d.get('awardType', 'DIPLOMA')),
                'duration_years': self._int(d.get('durationYears'), 3),
                'department': dept,
                'total_credits_required': self._int(d.get('totalCreditsRequired'), 120),
                'min_cgpa_for_graduation': self._float(d.get('minCGPAForGraduation'), 1.5),
            },
        )
        self.id_map['programmes'][doc.id] = obj.pk

    def _migrate_programme_courses(self, doc):
        from api.models import ProgrammeCourse, Programme, Course
        d = doc.to_dict()
        prog_id = d.get('programmeId', '')
        course_id = d.get('courseId', '')
        prog = Programme.objects.filter(legacy_firestore_id=prog_id).first()
        course = Course.objects.filter(legacy_firestore_id=course_id).first()
        if not prog or not course:
            self.stats['programme_courses']['skipped'] += 1
            return
        ProgrammeCourse.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'programme': prog,
                'course': course,
                'level_id': self._int(d.get('levelId'), 100),
                'semester_number': self._int(d.get('semesterNumber'), 1),
                'is_compulsory': d.get('isCompulsory', True),
            },
        )

    def _migrate_course_prerequisites(self, doc):
        from api.models import CoursePrerequisite, Course
        d = doc.to_dict()
        course = Course.objects.filter(legacy_firestore_id=d.get('courseId', '')).first()
        prereq = Course.objects.filter(legacy_firestore_id=d.get('prerequisiteCourseId', '')).first()
        if not course or not prereq:
            self.stats['course_prerequisites']['skipped'] += 1
            return
        CoursePrerequisite.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'course': course,
                'prerequisite_course': prereq,
                'min_grade': self._str(d.get('minGrade')),
            },
        )

    def _migrate_users(self, doc):
        from api.models import StudentProfile, StaffProfile
        d = doc.to_dict()
        role = self._str(d.get('role', 'STUDENT')).upper()
        email = self._str(d.get('email'))
        name = self._str(d.get('name'))
        firebase_uid = self._str(d.get('authUid', doc.id))
        dj_user = self._get_or_create_django_user(firebase_uid, email, name)

        # Bug #2 fix: build user_doc_to_django map for all users (used for tutor FK)
        self.id_map['user_doc_to_django'][doc.id] = dj_user.pk

        if role == 'STUDENT':
            obj, _ = StudentProfile.objects.update_or_create(
                legacy_firestore_id=doc.id,
                defaults={
                    'user': dj_user,
                    'firebase_uid': firebase_uid,
                    'student_id': self._str(d.get('studentId', doc.id)),
                    'level': self._int(d.get('level'), 100),
                    'gpa': self._float(d.get('gpa')),
                    'cgpa': self._float(d.get('cgpa')),
                    'credits_earned': self._int(d.get('creditsEarned')),
                    'status': self._str(d.get('status', 'Active')),
                    'academic_standing': self._str(d.get('academicStanding', 'GOOD_STANDING')),
                    'attendance_days_missed': self._int(d.get('attendanceDaysMissed')),
                    'failed_courses_count': self._int(d.get('failedCoursesCount')),
                    'is_deferred': bool(d.get('isDeferred')),
                    'repeat_count': self._int(d.get('repeatCount')),
                    'department': self._str(d.get('department')),
                    'program': self._str(d.get('program')),
                    'admission_year': self._int(d.get('admissionYear')) or None,
                    'date_of_birth': self._parse_date(d.get('dateOfBirth')),
                    'sex': self._str(d.get('sex')),
                    'address': self._str(d.get('address')),
                    'admission_number': self._str(d.get('admissionNumber')),
                    'national_id': self._str(d.get('nationalId')),
                    'nmc_index_number': self._str(d.get('nmcIndexNumber')),
                    'sponsor_type': self._str(d.get('sponsorType')),
                    'next_of_kin_name': self._str(d.get('nextOfKinName')),
                    'next_of_kin_phone': self._str(d.get('nextOfKinPhone')),
                    'next_of_kin_relation': self._str(d.get('nextOfKinRelation')),
                    'avatar_url': self._str(d.get('avatarUrl')),
                    'must_change_password': bool(d.get('mustChangePassword')),
                },
            )
            self.id_map['students'][doc.id] = obj.pk
        else:
            dj_user.is_staff = True
            dj_user.save()
            obj, _ = StaffProfile.objects.update_or_create(
                legacy_firestore_id=doc.id,
                defaults={
                    'user': dj_user,
                    'firebase_uid': firebase_uid,
                    'role': role,
                    'department': self._str(d.get('department')),
                    'program': self._str(d.get('program')),
                    'avatar_url': self._str(d.get('avatarUrl')),
                    'must_change_password': bool(d.get('mustChangePassword')),
                },
            )
            # Sync role → Django auth Group
            from django.contrib.auth.models import Group
            role_to_group = {'ADMIN': 'Admin', 'HOD': 'HOD', 'PRINCIPAL': 'Principal', 'TUTOR': 'Tutor'}
            group_name = role_to_group.get(role)
            if group_name:
                grp, _ = Group.objects.get_or_create(name=group_name)
                dj_user.groups.set([grp])
            self.id_map['staff'][doc.id] = obj.pk

    def _migrate_user_auth_map(self, doc):
        from api.models import UserAuthMap
        d = doc.to_dict()
        UserAuthMap.objects.update_or_create(
            firebase_uid=doc.id,
            defaults={
                'user_doc_id': self._str(d.get('userId', d.get('userDocId', ''))),
                'role': self._str(d.get('role')),
                'email': self._str(d.get('email')),
                'legacy_firestore_id': doc.id,
            },
        )

    def _migrate_mounted_courses(self, doc):
        from api.models import CourseOffering, Course
        d = doc.to_dict()
        course_id = self._str(d.get('courseId', ''))
        course = Course.objects.filter(legacy_firestore_id=course_id).first()
        if not course:
            # Bug #1 fix: normalize course code for lookup
            raw_code = self._str(d.get('courseCode', d.get('course', {}).get('code', '')))
            normalized = self._normalize_course_code(raw_code or course_id)
            course = Course.objects.filter(code=normalized).first()
            if not course:
                # Try extracting from mount ID itself
                _, _, mount_code = self._parse_mount_id(doc.id)
                if mount_code:
                    course = Course.objects.filter(code=mount_code).first()
        if not course:
            self.stats['mounted_courses']['skipped'] += 1
            return
        # Bug #2 fix: use user_doc_to_django map for tutor FK (tutorId is a Firestore doc ID)
        tutor = None
        tutor_id = d.get('tutorId')
        if tutor_id:
            dj_pk = self.id_map['user_doc_to_django'].get(tutor_id)
            if dj_pk:
                tutor = DjangoUser.objects.filter(pk=dj_pk).first()
            if not tutor:
                tutor = DjangoUser.objects.filter(username=tutor_id).first()
        year_str = self._str(d.get('academicYear', d.get('year', '')))
        try:
            year = int(year_str.split('/')[0]) if '/' in str(year_str) else int(year_str)
        except (ValueError, IndexError):
            year = 2024
        obj, _ = CourseOffering.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'course': course,
                'tutor': tutor,
                'semester': self._str(d.get('semester', '1')),
                'year': year,
                'enrolled': self._int(d.get('enrolled')),
                'capacity': self._int(d.get('capacity'), 60),
                'type': self._str(d.get('type', 'CORE')),
                'programme_id': self._str(d.get('programmeId')),
            },
        )
        self.id_map['mounted_courses'][doc.id] = obj.pk

    def _migrate_registrations(self, doc):
        from api.models import CourseRegistration, CourseOffering, Course
        d = doc.to_dict()
        student = self._resolve_student(d.get('studentId', ''))
        if not student:
            self.stderr.write(f'  SKIP registrations/{doc.id}: student {d.get("studentId")} not found')
            self.stats['registrations']['skipped'] += 1
            return
        mount_id = d.get('mountId', d.get('courseOfferingId', ''))
        offering = self._resolve_offering(mount_id)
        if not offering:
            # Bug #3 & #4 fix: use _parse_mount_id and _normalize_course_code
            year_str, semester, course_code = self._parse_mount_id(mount_id)
            if course_code and year_str:
                try:
                    year_int = int(year_str.split('/')[0])
                except (ValueError, IndexError):
                    year_int = None
                # Match on course + year + semester to avoid cross-year collisions
                if year_int:
                    offering = CourseOffering.objects.filter(
                        course__code=course_code, year=year_int, semester=semester or '1',
                    ).first()
                if not offering:
                    offering = CourseOffering.objects.filter(
                        course__code=course_code, year=year_int,
                    ).first()
            if not offering and course_code:
                # Auto-create a historical offering for this registration
                course = Course.objects.filter(code=course_code).first()
                if course and year_str:
                    try:
                        year = int(year_str.split('/')[0])
                    except (ValueError, IndexError):
                        year = 2024
                    offering = CourseOffering.objects.create(
                        course=course,
                        semester=semester or '1',
                        year=year,
                        legacy_firestore_id=mount_id,
                    )
                    self.id_map['mounted_courses'][mount_id] = offering.pk
                    self.stdout.write(f'  AUTO-CREATED offering for {mount_id}')
            if not offering:
                self.stderr.write(f'  SKIP registrations/{doc.id}: offering {mount_id} not found')
                self.stats['registrations']['skipped'] += 1
                return
        CourseRegistration.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'student': student,
                'offering': offering,
                'registration_type': self._str(d.get('registrationType', 'REGULAR')),
            },
        )

    def _migrate_academic_results(self, doc):
        self._migrate_result_doc(doc, 'academic_results')

    def _migrate_results(self, doc):
        from api.models import AcademicResult
        # Skip if already migrated from academic_results
        if AcademicResult.objects.filter(legacy_firestore_id=doc.id).exists():
            self.stats['results']['skipped'] += 1
            return
        self._migrate_result_doc(doc, 'results')

    def _migrate_result_doc(self, doc, collection_name):
        from api.models import AcademicResult
        d = doc.to_dict()
        student = self._resolve_student(d.get('studentId', ''))
        if not student:
            self.stats[collection_name]['skipped'] += 1
            return
        # Bug #6 fix: map approval-workflow timestamps
        submitted_at = self._ts(d.get('submittedAt'))
        returned_at = self._ts(d.get('returnedAt'))
        submitted_by = self._str(d.get('submittedBy'))
        returned_by = self._str(d.get('returnedBy'))
        AcademicResult.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'student': student,
                'course_code': self._normalize_course_code(d.get('courseCode', '')),
                'quiz_score': self._float(d.get('quizScore')) if d.get('quizScore') is not None else None,
                'midsem_score': self._float(d.get('midsemScore')) if d.get('midsemScore') is not None else None,
                'exam_score': self._float(d.get('examScore')) if d.get('examScore') is not None else None,
                'quiz_max': self._float(d.get('quizMax')) if d.get('quizMax') is not None else None,
                'midsem_max': self._float(d.get('midsemMax')) if d.get('midsemMax') is not None else None,
                'exam_max': self._float(d.get('examMax')) if d.get('examMax') is not None else None,
                'score': self._float(d.get('score')),
                'grade': self._str(d.get('grade')),
                'status': self._str(d.get('status', 'DRAFT')),
                'registration_type': self._str(d.get('registrationType', 'REGULAR')),
                'semester_id': self._str(d.get('semesterId')),
                'mount_id': self._str(d.get('mountId')),
                'is_ca_published': bool(d.get('isCAPublished')),
                'is_viewed': bool(d.get('isViewed')),
                'submitted_at': submitted_at,
                'submitted_by': submitted_by,
                'return_reason': self._str(d.get('returnReason')),
                'returned_at': returned_at,
                'returned_by': returned_by,
                'returned_by_tier': self._str(d.get('returnedByTier')),
            },
        )

    def _migrate_gpa_history(self, doc):
        from api.models import GpaSnapshot, StudentProfile
        d = doc.to_dict()
        student = StudentProfile.objects.filter(
            student_id=self._str(d.get('studentId', ''))
        ).first()
        if not student:
            self.stats['gpa_history']['skipped'] += 1
            return
        GpaSnapshot.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'student': student,
                'semester_id': self._str(d.get('semesterId')),
                'academic_year': self._str(d.get('academicYear')),
                'semester': self._str(d.get('semester')),
                'semester_gpa': self._float(d.get('semesterGpa')),
                'cgpa': self._float(d.get('cgpa')),
                'credits_attempted': self._int(d.get('creditsAttempted')),
            },
        )

    def _migrate_fee_items(self, doc):
        from api.models import FeeItem
        d = doc.to_dict()
        obj, _ = FeeItem.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'name': self._str(d.get('name')),
                'amount': self._float(d.get('amount')),
                'semester_id': self._str(d.get('semesterId')),
                'description': self._str(d.get('description')),
                'is_active': d.get('isActive', True),
            },
        )
        self.id_map['fee_items'][doc.id] = obj.pk

    def _migrate_student_bills(self, doc):
        from api.models import StudentBill, StudentProfile
        d = doc.to_dict()
        student = StudentProfile.objects.filter(
            student_id=self._str(d.get('studentId', ''))
        ).first()
        if not student:
            self.stats['student_bills']['skipped'] += 1
            return
        obj, _ = StudentBill.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'student': student,
                'semester_id': self._str(d.get('semesterId')),
                'total_amount': self._float(d.get('totalAmount')),
                'paid_amount': self._float(d.get('paidAmount')),
                'outstanding_amount': self._float(d.get('outstandingAmount')),
                'status': self._str(d.get('status', 'UNPAID')),
            },
        )
        self.id_map['student_bills'][doc.id] = obj.pk

    def _migrate_student_bill_items(self, doc):
        from api.models import StudentBillItem, StudentBill, StudentProfile, FeeItem
        d = doc.to_dict()
        bill = StudentBill.objects.filter(legacy_firestore_id=d.get('billId', '')).first()
        student = StudentProfile.objects.filter(student_id=self._str(d.get('studentId', ''))).first()
        fee_item = FeeItem.objects.filter(legacy_firestore_id=d.get('feeItemId', '')).first()
        if not bill or not student or not fee_item:
            self.stats['student_bill_items']['skipped'] += 1
            return
        StudentBillItem.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'bill': bill, 'student': student, 'fee_item': fee_item,
                'semester_id': self._str(d.get('semesterId')),
                'fee_name': self._str(d.get('feeName')),
                'amount': self._float(d.get('amount')),
            },
        )

    def _migrate_payments(self, doc):
        from api.models import PaymentRecord, StudentProfile, StudentBill
        d = doc.to_dict()
        student = StudentProfile.objects.filter(
            student_id=self._str(d.get('studentId', d.get('studentEmail', '')))
        ).first()
        if not student:
            # Try by email
            student = StudentProfile.objects.filter(user__email=self._str(d.get('studentEmail', ''))).first()
        if not student:
            self.stats['payments']['skipped'] += 1
            return
        bill = StudentBill.objects.filter(legacy_firestore_id=self._str(d.get('studentBillId', ''))).first()
        PaymentRecord.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'student': student,
                'student_bill': bill,
                'amount': self._float(d.get('amount')),
                'reference': self._str(d.get('reference', doc.id)),
                'description': self._str(d.get('description')),
                'channel': self._str(d.get('channel', 'PAYSTACK')),
                'semester_id': self._str(d.get('semesterId')),
            },
        )

    def _migrate_holds(self, doc):
        from api.models import Hold, StudentProfile
        d = doc.to_dict()
        student = StudentProfile.objects.filter(
            student_id=self._str(d.get('studentId', ''))
        ).first()
        if not student:
            self.stats['holds']['skipped'] += 1
            return
        Hold.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'student': student,
                'student_name': self._str(d.get('studentName')),
                'type': self._str(d.get('type', 'OTHER')),
                'reason': self._str(d.get('reason')),
                'blocked_actions': d.get('blockedActions', []),
                'placed_by_name': self._str(d.get('placedByName')),
                'is_active': d.get('isActive', True),
                'lifted_by_name': self._str(d.get('liftedByName')),
            },
        )

    def _migrate_clearance_records(self, doc):
        from api.models import ClearanceRecord, ClearanceItem, StudentProfile
        d = doc.to_dict()
        student = StudentProfile.objects.filter(
            student_id=self._str(d.get('studentId', ''))
        ).first()
        if not student:
            self.stats['clearance_records']['skipped'] += 1
            return
        record, _ = ClearanceRecord.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'student': student,
                'student_name': self._str(d.get('studentName')),
                'is_fully_cleared': bool(d.get('isFullyCleared')),
                'initiated_by': self._str(d.get('initiatedBy')),
            },
        )
        # Migrate items
        for item in d.get('items', []):
            ClearanceItem.objects.update_or_create(
                clearance=record, office=self._str(item.get('office')),
                defaults={
                    'status': self._str(item.get('status', 'PENDING')),
                    'cleared_by': self._str(item.get('clearedBy')),
                    'cleared_by_name': self._str(item.get('clearedByName')),
                    'notes': self._str(item.get('notes')),
                },
            )

    def _migrate_graduation_records(self, doc):
        from api.models import GraduationRecord, StudentProfile
        d = doc.to_dict()
        student = StudentProfile.objects.filter(
            student_id=self._str(d.get('studentId', ''))
        ).first()
        if not student:
            self.stats['graduation_records']['skipped'] += 1
            return
        GraduationRecord.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'student': student,
                'student_name': self._str(d.get('studentName')),
                'cgpa': self._float(d.get('cgpa')),
                'award': self._str(d.get('award', 'Pass')),
                'program_name': self._str(d.get('programName')),
                'graduation_year': self._int(d.get('graduationYear'), 2025),
                'graduation_semester': self._str(d.get('graduationSemester')),
                'graduated_by': self._str(d.get('graduatedBy')),
                'credits_earned': self._int(d.get('creditsEarned')) or None,
            },
        )

    def _migrate_nmc_records(self, doc):
        from api.models import NmcRecord, StudentProfile
        d = doc.to_dict()
        student = StudentProfile.objects.filter(
            student_id=self._str(d.get('studentId', ''))
        ).first()
        if not student:
            self.stats['nmc_records']['skipped'] += 1
            return
        NmcRecord.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'student': student,
                'student_name': self._str(d.get('studentName')),
                'programme': self._str(d.get('programme')),
                'nmc_index_number': self._str(d.get('nmcIndexNumber')),
                'exam_status': self._str(d.get('examStatus', 'NOT_REGISTERED')),
                'exam_year': self._str(d.get('examYear')),
                'license_number': self._str(d.get('licenseNumber')),
                'notes': self._str(d.get('notes')),
                'recorded_by': self._str(d.get('recordedBy')),
            },
        )

    def _migrate_clinical_facilities(self, doc):
        from api.models import ClinicalFacility
        d = doc.to_dict()
        obj, _ = ClinicalFacility.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'name': self._str(d.get('name')),
                'type': self._str(d.get('type', 'HOSPITAL')),
                'location': self._str(d.get('location')),
                'address': self._str(d.get('address')),
                'contact_name': self._str(d.get('contactName')),
                'contact_phone': self._str(d.get('contactPhone')),
                'contact_email': self._str(d.get('contactEmail')),
                'wards': d.get('wards', []),
                'is_active': d.get('isActive', True),
            },
        )

    def _migrate_clinical_postings(self, doc):
        from api.models import ClinicalPosting
        d = doc.to_dict()
        obj, _ = ClinicalPosting.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'cohort_label': self._str(d.get('cohortLabel')),
                'hospital_name': self._str(d.get('hospitalName')),
                'ward_name': self._str(d.get('wardName')),
                'ward_location': self._str(d.get('wardLocation')),
                'supervisor_name': self._str(d.get('supervisorName')),
                'start_date': self._str(d.get('startDate', '2024-01-01')),
                'end_date': self._str(d.get('endDate', '2024-06-30')),
                'status': self._str(d.get('status', 'UPCOMING')),
                'programme_id': self._str(d.get('programmeId')),
                'notes': self._str(d.get('notes')),
            },
        )
        self.id_map['clinical_postings'][doc.id] = obj.pk

    def _migrate_clinical_allocations(self, doc):
        from api.models import ClinicalAllocation, ClinicalPosting, StudentProfile
        d = doc.to_dict()
        posting = ClinicalPosting.objects.filter(legacy_firestore_id=d.get('postingId', '')).first()
        student = StudentProfile.objects.filter(student_id=self._str(d.get('studentId', ''))).first()
        if not posting or not student:
            self.stats['clinical_allocations']['skipped'] += 1
            return
        ClinicalAllocation.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'posting': posting, 'student': student,
                'student_name': self._str(d.get('studentName')),
                'status': self._str(d.get('status', 'PENDING')),
                'notes': self._str(d.get('notes')),
            },
        )

    def _migrate_clinical_attendance(self, doc):
        from api.models import ClinicalAttendance, ClinicalPosting, StudentProfile
        d = doc.to_dict()
        posting = ClinicalPosting.objects.filter(legacy_firestore_id=d.get('postingId', '')).first()
        student = StudentProfile.objects.filter(student_id=self._str(d.get('studentId', ''))).first()
        if not posting or not student:
            self.stats['clinical_attendance']['skipped'] += 1
            return
        ClinicalAttendance.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'posting': posting, 'student': student,
                'date': self._str(d.get('date', '2024-01-01')),
                'status': self._str(d.get('status', 'PRESENT')),
                'notes': self._str(d.get('notes')),
            },
        )

    def _migrate_clinical_skill_definitions(self, doc):
        from api.models import ClinicalSkillDefinition
        d = doc.to_dict()
        obj, _ = ClinicalSkillDefinition.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'name': self._str(d.get('name')),
                'category': self._str(d.get('category')),
                'description': self._str(d.get('description')),
                'min_performances': self._int(d.get('minPerformances'), 1),
                'is_active': d.get('isActive', True),
            },
        )

    def _migrate_clinical_skill_logs(self, doc):
        from api.models import ClinicalSkillLog, ClinicalSkillDefinition, ClinicalPosting, StudentProfile
        d = doc.to_dict()
        student = StudentProfile.objects.filter(student_id=self._str(d.get('studentId', ''))).first()
        skill = ClinicalSkillDefinition.objects.filter(legacy_firestore_id=d.get('skillId', '')).first()
        posting = ClinicalPosting.objects.filter(legacy_firestore_id=d.get('postingId', '')).first()
        if not student or not skill or not posting:
            self.stats['clinical_skill_logs']['skipped'] += 1
            return
        ClinicalSkillLog.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'student': student, 'skill': skill, 'posting': posting,
                'date': self._str(d.get('date', '2024-01-01')),
                'supervisor_name': self._str(d.get('supervisorName')),
                'notes': self._str(d.get('notes')),
                'is_signed_off': bool(d.get('isSignedOff')),
                'signed_off_by': self._str(d.get('signedOffBy')),
            },
        )

    def _migrate_osce_stations(self, doc):
        from api.models import OsceStation
        d = doc.to_dict()
        OsceStation.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'name': self._str(d.get('name')),
                'description': self._str(d.get('description')),
                'max_score': self._int(d.get('maxScore'), 100),
                'mount_id': self._str(d.get('mountId')),
                'semester_id': self._str(d.get('semesterId')),
                'is_active': d.get('isActive', True),
            },
        )

    def _migrate_osce_scores(self, doc):
        from api.models import OsceScore, OsceStation, StudentProfile
        d = doc.to_dict()
        student = StudentProfile.objects.filter(student_id=self._str(d.get('studentId', ''))).first()
        station = OsceStation.objects.filter(legacy_firestore_id=d.get('stationId', '')).first()
        if not student or not station:
            self.stats['osce_scores']['skipped'] += 1
            return
        OsceScore.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'student': student, 'station': station,
                'score': self._float(d.get('score')),
                'max_score': self._int(d.get('maxScore'), 100),
                'examiner_name': self._str(d.get('examinerName')),
                'mount_id': self._str(d.get('mountId')),
                'semester_id': self._str(d.get('semesterId')),
            },
        )

    def _migrate_schedules(self, doc):
        from api.models import ClassSchedule, Course
        d = doc.to_dict()
        course_code = self._normalize_course_code(d.get('courseCode', ''))
        course = Course.objects.filter(code=course_code).first()
        if not course:
            self.stats['schedules']['skipped'] += 1
            return
        ClassSchedule.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'course': course,
                'course_code': course_code,
                'course_title': self._str(d.get('courseTitle')),
                'day_of_week': self._str(d.get('dayOfWeek')),
                'start_time': self._str(d.get('startTime', '09:00')),
                'end_time': self._str(d.get('endTime', '11:00')),
                'venue': self._str(d.get('venue')),
            },
        )

    def _migrate_exam_timetable(self, doc):
        from api.models import ExamSlot
        d = doc.to_dict()
        ExamSlot.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'course_code': self._str(d.get('courseCode')),
                'course_title': self._str(d.get('courseTitle')),
                'mount_id': self._str(d.get('mountId')),
                'date': self._str(d.get('date', '2024-01-01')),
                'start_time': self._str(d.get('startTime', '09:00')),
                'end_time': self._str(d.get('endTime', '12:00')),
                'venue': self._str(d.get('venue')),
                'level': self._int(d.get('level')) or None,
                'semester_id': self._str(d.get('semesterId')),
                'invigilators': d.get('invigilators', []),
                'notes': self._str(d.get('notes')),
            },
        )

    def _migrate_attendance(self, doc):
        from api.models import AttendanceRecord, StudentProfile, CourseOffering
        d = doc.to_dict()
        # Attendance docs often have composite IDs like courseId_date_studentId
        student_id = self._str(d.get('studentId', ''))
        student = StudentProfile.objects.filter(student_id=student_id).first()
        if not student:
            self.stats['attendance']['skipped'] += 1
            return
        mount_id = self._str(d.get('mountId', d.get('courseOfferingId', '')))
        offering = CourseOffering.objects.filter(legacy_firestore_id=mount_id).first()
        if not offering:
            self.stats['attendance']['skipped'] += 1
            return
        AttendanceRecord.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'student': student,
                'offering': offering,
                'date': self._str(d.get('date', '2024-01-01')),
                'status': self._str(d.get('status', 'PRESENT')),
            },
        )

    def _migrate_announcements(self, doc):
        from api.models import Announcement
        d = doc.to_dict()
        Announcement.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'title': self._str(d.get('title')),
                'content': self._str(d.get('content')),
                'author_name': self._str(d.get('authorName')),
                'author_role': self._str(d.get('authorRole')),
                'priority': self._str(d.get('priority', 'NORMAL')),
                'audience': self._str(d.get('audience', 'ALL')),
                'department': self._str(d.get('department')),
                'target_department_id': self._str(d.get('targetDepartmentId')),
                'department_id': self._str(d.get('departmentId')),
                'attachment_url': self._str(d.get('attachmentUrl')),
            },
        )

    def _migrate_notifications(self, doc):
        from api.models import AppNotification
        d = doc.to_dict()
        AppNotification.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'user_id': self._str(d.get('userId')),
                'title': self._str(d.get('title')),
                'message': self._str(d.get('message')),
                'type': self._str(d.get('type', 'SYSTEM')),
                'is_read': bool(d.get('isRead')),
                'link_to': self._str(d.get('linkTo')),
            },
        )

    def _migrate_service_requests(self, doc):
        from api.models import ServiceRequest, StudentProfile
        d = doc.to_dict()
        student = StudentProfile.objects.filter(
            student_id=self._str(d.get('studentId', ''))
        ).first()
        if not student:
            self.stats['service_requests']['skipped'] += 1
            return
        request_type = self._str(d.get('type', 'INTERNATIONAL_TRANSCRIPT'))
        if request_type == 'TRANSCRIPT':
            request_type = 'INTERNATIONAL_TRANSCRIPT'
        ServiceRequest.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'student': student,
                'type': request_type,
                'status': self._str(d.get('status', 'PENDING')),
                'notes': self._str(d.get('notes')),
                'rejection_reason': self._str(d.get('rejectionReason')),
                'document_url': self._str(d.get('documentUrl')),
                'is_alumni_request': bool(d.get('isAlumniRequest')),
            },
        )

    def _migrate_request_types(self, doc):
        from api.models import RequestTypeConfig
        d = doc.to_dict()
        name = self._str(d.get('name', doc.id))
        if name == 'TRANSCRIPT':
            name = 'INTERNATIONAL_TRANSCRIPT'
        RequestTypeConfig.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'name': name,
                'label': 'International Transcript' if name == 'INTERNATIONAL_TRANSCRIPT' else self._str(d.get('label')),
                'description': self._str(d.get('description')),
                'fee': self._float(d.get('fee')) if d.get('fee') else None,
                'is_active': d.get('isActive', True),
            },
        )

    def _migrate_tutor_assessments(self, doc):
        from api.models import TutorAssessment, StudentProfile
        d = doc.to_dict()
        student = StudentProfile.objects.filter(
            student_id=self._str(d.get('studentId', ''))
        ).first()
        if not student:
            self.stats['tutor_assessments']['skipped'] += 1
            return
        TutorAssessment.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'student': student,
                'course_id': self._str(d.get('courseId')),
                'tutor_id': self._str(d.get('tutorId')),
                'semester': self._str(d.get('semester')),
                'year': self._int(d.get('year'), 2024),
                'responses': d.get('responses', {}),
                'question_comments': d.get('questionComments', {}),
                'comments': self._str(d.get('comments')),
            },
        )

    def _migrate_assessment_components(self, doc):
        from api.models import AssessmentComponent
        d = doc.to_dict()
        # Each doc ID is a mount ID, containing a nested components[] array
        mount_id = doc.id
        components = d.get('components', [])
        if not components:
            # If no nested array, treat the doc itself as a single component
            AssessmentComponent.objects.update_or_create(
                legacy_firestore_id=doc.id,
                defaults={
                    'mount_id': mount_id,
                    'component_id': self._str(d.get('componentId', 'default')),
                    'label': self._str(d.get('label', d.get('name', ''))),
                    'weight': self._float(d.get('weight')),
                    'max_score': self._float(d.get('maxScore', d.get('max_score', 100))),
                    'is_exam_only': bool(d.get('isExamOnly')),
                    'order': self._int(d.get('order')),
                },
            )
            return
        for comp in components:
            comp_id = self._str(comp.get('id', comp.get('componentId', '')))
            AssessmentComponent.objects.update_or_create(
                mount_id=mount_id,
                component_id=comp_id,
                defaults={
                    'label': self._str(comp.get('label', comp.get('name', ''))),
                    'weight': self._float(comp.get('weight')),
                    'max_score': self._float(comp.get('maxScore', comp.get('max_score', 100))),
                    'is_exam_only': bool(comp.get('isExamOnly')),
                    'order': self._int(comp.get('order')),
                    'legacy_firestore_id': f'{doc.id}_{comp_id}',
                },
            )

    def _migrate_system_settings(self):
        """Special handler: reads individual docs from system_settings collection."""
        from api.models import AcademicConfig, AssessmentConfig
        db = self.db
        # academic_config
        try:
            doc = db.collection('system_settings').document('academic_config').get()
            if doc.exists:
                d = doc.to_dict()
                AcademicConfig.objects.update_or_create(
                    legacy_firestore_id='academic_config',
                    defaults={
                        'academic_year': self._str(d.get('academicYear', d.get('academic_year', ''))),
                        'semester': self._str(d.get('semester', '1')),
                        'is_open': d.get('isOpen', d.get('is_open', True)),
                        'registration_close_date': self._parse_date(d.get('registrationCloseDate')),
                        'fee_deadline': self._parse_date(d.get('feeDeadline')),
                    },
                )
                self.stats['system_settings']['migrated'] += 1
                self.stdout.write(self.style.SUCCESS('  Migrated academic_config'))
        except Exception as e:
            self.stats['system_settings']['errors'] += 1
            self.stderr.write(f'  ERROR system_settings/academic_config: {e}')

        # assessment_config
        try:
            doc = db.collection('system_settings').document('assessment_config').get()
            if doc.exists:
                d = doc.to_dict()
                AssessmentConfig.objects.update_or_create(
                    legacy_firestore_id='assessment_config',
                    defaults={
                        'is_active': d.get('isActive', d.get('is_active', False)),
                        'semester': self._str(d.get('semester', '1')),
                        'questions': d.get('questions', []),
                        'updated_by': self._str(d.get('updatedBy')),
                    },
                )
                self.stats['system_settings']['migrated'] += 1
                self.stdout.write(self.style.SUCCESS('  Migrated assessment_config'))
        except Exception as e:
            self.stats['system_settings']['errors'] += 1
            self.stderr.write(f'  ERROR system_settings/assessment_config: {e}')

    def _migrate_feature_flags(self):
        """Special handler: reads system_settings/feature_flags doc (key-value pairs)."""
        from api.models import SystemFeatureFlag
        db = self.db
        try:
            doc = db.collection('system_settings').document('feature_flags').get()
            if doc.exists:
                d = doc.to_dict()
                for key, val in d.items():
                    if key.startswith('_'):  # skip internal Firestore fields
                        continue
                    enabled = bool(val) if not isinstance(val, dict) else val.get('enabled', True)
                    SystemFeatureFlag.objects.update_or_create(
                        key=key,
                        defaults={
                            'enabled': enabled,
                            'legacy_firestore_id': f'feature_flags_{key}',
                        },
                    )
                    self.stats['feature_flags']['migrated'] += 1
                self.stdout.write(self.style.SUCCESS(f'  Migrated {self.stats["feature_flags"]["migrated"]} feature flags'))
            else:
                self.stdout.write(self.style.WARNING('  No feature_flags doc found'))
        except Exception as e:
            self.stats['feature_flags']['errors'] += 1
            self.stderr.write(f'  ERROR feature_flags: {e}')

    def _migrate_audit_logs(self, doc):
        from api.models import AuditLog
        d = doc.to_dict()
        AuditLog.objects.update_or_create(
            legacy_firestore_id=doc.id,
            defaults={
                'user_id': self._str(d.get('userId')),
                'action': self._str(d.get('action')),
                'entity_name': self._str(d.get('entityName')),
                'entity_id': self._str(d.get('entityId')),
                'old_value': d.get('oldValue'),
                'new_value': d.get('newValue'),
                'details': self._str(d.get('details')),
            },
        )
