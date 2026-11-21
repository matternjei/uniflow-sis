"""PG1 characterization: real PostgreSQL locks; no product substitutes.

Run only against Django's disposable test database. SQLite skips the class.
The JSON report is evidence, not a production success assertion for deadlocks.
"""
import json
import os
import threading
import time
from pathlib import Path
from unittest import skipUnless
from unittest.mock import patch

from django.contrib.auth.models import Group, Permission, User
from django.contrib.contenttypes.models import ContentType
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase
from rest_framework.test import APIClient

from api.models import (
    AcademicResult, AcademicSession, AuditLog, Course, CourseOffering, CourseRegistration,
    Department, GpaSnapshot, GradeScale, Programme, ProgrammeCourse, Semester, StaffProfile,
    StudentProfile, StudentProgrammeYearHistory, ClearanceRecord, GraduationRecord,
)
from api.services.gpa_service import GPAService


WAIT = 30
OBSERVE = 8  # Below lock_timeout, with a separate bounded Python wait.
PERIOD = '2024_2025_1'
REPORT = Path(os.environ.get('PG1_REPORT_PATH', 'test-results/pg1-report.json'))


def sqlstate(exc):
    seen = set()
    while exc is not None and id(exc) not in seen:
        seen.add(id(exc))
        code = getattr(exc, 'sqlstate', None) or getattr(exc, 'pgcode', None)
        if code:
            return code
        exc = getattr(exc, '__cause__', None) or getattr(exc, '__context__', None)
    return None


def configure(db):
    db.ensure_connection()
    with db.cursor() as cursor:
        cursor.execute("SET lock_timeout = '10s'")
        cursor.execute("SET statement_timeout = '30s'")
        cursor.execute('SELECT pg_backend_pid()')
        return cursor.fetchone()[0]


class Worker:
    """A connection belongs to its thread; all gates and joins are bounded."""

    def __init__(self, name, action, hold_table=None, hold_student_write=False):
        self.name, self.action, self.hold_table = name, action, hold_table
        self.hold_student_write = hold_student_write
        self.ready, self.held, self.release, self.done = (threading.Event() for _ in range(4))
        self.pid = None
        self.error = None
        self.trace = []
        self.result = {'name': name, 'sqlstates': [], 'queries': 0, 'explicit_student_locks': 0}
        self.thread = threading.Thread(target=self.run, name='pg1-' + name, daemon=True)

    def mark(self, event):
        self.trace.append({'event': event, 'at': time.monotonic()})

    def capture(self, exc, phase):
        code = sqlstate(exc)
        if code:
            self.result['sqlstates'].append({'phase': phase, 'code': code})

    def execute(self, execute, sql, params, many, context):
        self.result['queries'] += 1
        locking = 'FOR UPDATE' in sql.upper()
        student_lock = locking and 'FROM "api_studentprofile"' in sql
        if student_lock:
            self.result['explicit_student_locks'] += 1
        self.mark('sql-start') if locking else None
        try:
            value = execute(sql, params, many, context)
        except BaseException as exc:
            self.capture(exc, 'execute')
            raise
        if locking:
            self.mark('lock-complete')
        hold_lock = locking and self.hold_table and f'FROM "{self.hold_table}"' in sql
        hold_write = self.hold_student_write and sql.lstrip().startswith('UPDATE "api_studentprofile"')
        if (hold_lock or hold_write) and not self.held.is_set():
            self.mark('held')
            self.held.set()
            if not self.release.wait(WAIT):
                raise AssertionError(self.name + ': holder release not received')
            self.mark('released')
        return value

    def run(self):
        close_old_connections()
        db = connections['default']
        original_commit = db.commit

        def commit():
            self.mark('commit-start')
            try:
                value = original_commit()
            except BaseException as exc:
                self.capture(exc, 'commit')
                raise
            self.mark('commit-ok')
            return value

        started = time.monotonic()
        try:
            self.pid = configure(db)
            db.commit = commit
            self.ready.set()
            with db.execute_wrapper(self.execute):
                self.result['response'] = self.action()
            self.mark('finished')
        except BaseException as exc:
            self.error = exc
            self.capture(exc, 'worker')
            self.result['exception'] = {'type': type(exc).__name__, 'message': str(exc)}
            if sqlstate(exc):
                is_http = not (self.name.startswith('control-') or self.name in ('c2b-publish', 'c7-publish'))
                self.result.setdefault('response', {'status': None, 'would_return_status': 500 if is_http else None,
                    'data': None, 'escaped_exception': True,
                    'note': 'No response returned; test client propagated the database exception.'})
        finally:
            self.result.update(pid=self.pid, seconds=time.monotonic() - started, trace=self.trace)
            db.commit = original_commit
            db.close()
            self.done.set()


@skipUnless(connection.vendor == 'postgresql', 'PG1 requires PostgreSQL row locks')
class TestPostgresConcurrency(TransactionTestCase):
    # TransactionTestCase flushes data between cases; permissions are explicit
    # role fixtures, not a dependency on migration seeds surviving the flush.
    def setUp(self):
        self.main_pid = configure(connection)
        self.workers = []
        self.observations = []
        self.addCleanup(self.stop_workers)
        self.admin = self.actor('admin', 'Admin')
        self.hod = self.actor('hod', 'HOD')
        self.tutor = self.actor('tutor', 'Tutor')
        StaffProfile.objects.create(user=self.hod, firebase_uid=self.hod.username, role='HOD', department='PG1')
        # Only normal role grants needed by these requests; Tutor never gets
        # exam entry. Explicit fixtures survive TransactionTestCase flushes.
        content_type, _ = ContentType.objects.get_or_create(app_label='api', model='uniflow_permission')
        for role, codenames in {'HOD': ['results.enter_ca', 'results.enter_exam'], 'Tutor': ['results.enter_ca']}.items():
            group = Group.objects.get(name=role)
            group.permissions.clear()
            for codename in codenames:
                permission, _ = Permission.objects.get_or_create(content_type=content_type, codename=codename, defaults={'name': codename})
                group.permissions.add(permission)
        if not GradeScale.objects.filter(grading_type='STANDARD').exists():
            from importlib import import_module
            from django.apps import apps
            import_module('api.migrations.0017_transcript_foundations').seed_grade_scales(apps, None)
        self.department = Department.objects.create(code='PG1', name='PG1')
        self.programme = Programme.objects.create(name='PG1 Diploma', department=self.department, award_type='DIPLOMA', duration_years=3)
        session = AcademicSession.objects.create(start_year=2024, label='2024/2025')
        for number in (1, 2):
            Semester.objects.create(academic_session=session, sequence=number, semester_number=number, semester_type='REGULAR')
        self.offerings = []
        self.extra = self.offering('PG1-EXTRA', 2)
        self.offerings.append(self.offering('PG1-MAIN', 1))
        self.students, self.rows = self.cohort(2, self.offerings)
        with connection.cursor() as cursor:
            cursor.execute("""SELECT conname, condeferrable, condeferred FROM pg_constraint
                WHERE conrelid = 'api_academicresult'::regclass AND contype = 'f'
                ORDER BY conname""")
            self.constraints = cursor.fetchall()

    def actor(self, name, role):
        user = User.objects.create_user(username='pg1-' + name, is_staff=True)
        user.groups.add(Group.objects.get_or_create(name=role)[0])
        return user

    def offering(self, code, semester):
        course = Course.objects.create(code=code, title=code, credits=3, department='PG1')
        ProgrammeCourse.objects.create(programme=self.programme, course=course, level_id=100, semester_number=semester, is_compulsory=True)
        return CourseOffering.objects.create(course=course, tutor=self.tutor, year=2024, semester=str(semester), level=100, programme_id=str(self.programme.pk))

    def cohort(self, size, offerings):
        students, rows = [], []
        start = StudentProfile.objects.count()
        for number in range(start, start + size):
            uid = f'PG1-STUDENT-{number}'
            student = StudentProfile.objects.create(user=User.objects.create_user(username=uid), student_id=uid,
                firebase_uid=uid, program=str(self.programme.pk), department='PG1', level=100, current_programme_year=1, admission_year=2024)
            students.append(student)
            for offering in offerings:
                CourseRegistration.objects.create(student=student, offering=offering)
                rows.append(AcademicResult.objects.create(student=student, course_code=offering.course.code,
                    mount_id=str(offering.pk), semester_id=offering.standard_semester_id,
                    quiz_score=80, midsem_score=80, exam_score=80, quiz_max=100, midsem_max=100, exam_max=100,
                    exam_entered=True, status='PRINCIPAL_APPROVED'))
            CourseRegistration.objects.create(student=student, offering=self.extra)
        return students, rows

    def request(self, actor, route, payload, format='json'):
        # A new APIClient/user instance per thread avoids authentication caches
        # and requests crossing connections. Database locks remain real.
        client = APIClient()
        client.force_authenticate(User.objects.get(pk=actor.pk))
        response = client.post('/api/v1/results/' + route + '/', payload, format=format)
        return {'status': response.status_code, 'data': response.data}

    def publish(self, rows):
        return self.request(self.admin, 'publish', {'ids': [row.pk for row in rows]})

    def record(self, student, offering, **fields):
        return dict(student=student.pk, course_code=offering.course.code, mount_id=str(offering.pk),
            semester_id=offering.standard_semester_id, **fields)

    def upload(self, actor, records):
        return self.request(actor, 'bulk-upload', {'records': records})

    def start(self, name, action, table=None, hold_student_write=False):
        worker = Worker(name, action, table, hold_student_write)
        self.workers.append(worker)
        worker.thread.start()
        self.assertTrue(worker.ready.wait(WAIT), name + ': connection not ready')
        return worker

    def held(self, worker):
        self.assertTrue(worker.held.wait(WAIT), f'{worker.name}: no completed lock hook; {worker.result}')
        self.assertFalse(worker.done.is_set())

    def blocked(self, contender, holder):
        deadline = time.monotonic() + OBSERVE
        while time.monotonic() < deadline:
            with connection.cursor() as cursor:
                cursor.execute('SELECT pg_blocking_pids(%s)', [contender.pid])
                blockers = cursor.fetchone()[0]
            if holder.pid in blockers:
                self.assertFalse(holder.done.is_set(), 'holder already exited')
                self.assertFalse(contender.done.is_set(), 'contender already exited')
                self.observations.append({'contender': contender.pid, 'holder': holder.pid,
                    'blockers': blockers, 'at': time.monotonic()})
                return
            if contender.done.is_set():
                self.fail(f'{contender.name} completed without proven overlap: {contender.result}')
            # Observation polling, never a sleep used to establish ordering.
            contender.done.wait(0.02)
        self.fail(f'No database blocker edge {contender.name} -> {holder.name}')

    def finish(self, *workers):
        for worker in workers:
            worker.release.set()
        for worker in workers:
            worker.thread.join(WAIT)
            self.assertFalse(worker.thread.is_alive(), worker.name + ': thread did not terminate')

    def stop_workers(self):
        for worker in self.workers:
            worker.release.set()
        for worker in self.workers:
            worker.thread.join(WAIT)
            if worker.thread.is_alive() and worker.pid:
                with connection.cursor() as cursor:
                    cursor.execute('SELECT pg_cancel_backend(%s)', [worker.pid])
                worker.thread.join(WAIT)
            self.assertFalse(worker.thread.is_alive(), 'worker leaked past cleanup')
        with connection.cursor() as cursor:
            cursor.execute('RESET lock_timeout')
            cursor.execute('RESET statement_timeout')

    def success(self, worker, *, published=None, updated=None, created=None):
        self.assertIsNone(worker.error, worker.result)
        response = worker.result['response']
        self.assertEqual(response['status'], 200, response)
        data = response['data']
        if published is not None:
            self.assertEqual(data['published'], published, data)
            self.assertEqual(data['failed'], [], data)
        if updated is not None:
            self.assertEqual(data['updated'], updated, data)
        if created is not None:
            self.assertEqual(data['created'], created, data)
        self.assertEqual(data.get('errors', []), [], data)

    def gpa(self, students):
        for student in students:
            snapshot = GpaSnapshot.objects.get(student=student, semester_id=PERIOD)
            self.assertEqual((snapshot.semester_gpa, snapshot.cgpa), (4, 4))
            student.refresh_from_db()
            self.assertEqual((student.gpa, student.cgpa), (4, 4))
            active = AcademicResult.objects.filter(student=student, semester_id=PERIOD, status='PUBLISHED', is_active_for_gpa=True)
            self.assertEqual(active.count(), len(self.offerings))
            self.assertEqual(snapshot.credits_attempted, 3 * len(self.offerings))

    def sequential_reference(self):
        students, rows = self.cohort(1, self.offerings)
        response = self.publish(rows)
        self.assertEqual(response['status'], 200, response)
        self.assertEqual(response['data'], {'published': len(rows), 'failed': []})
        self.gpa(students)
        snapshot = GpaSnapshot.objects.get(student=students[0], semester_id=PERIOD)
        return (snapshot.semester_gpa, snapshot.cgpa, snapshot.credits_attempted)

    def matches_reference(self, students, expected):
        self.gpa(students)
        for student in students:
            snapshot = GpaSnapshot.objects.get(student=student, semester_id=PERIOD)
            self.assertEqual((snapshot.semester_gpa, snapshot.cgpa, snapshot.credits_attempted), expected)

    def report(self, case, **details):
        states = {entry['code'] for worker in self.workers for entry in worker.result['sqlstates']}
        outcome = ('DEADLOCK' if '40P01' in states else 'LOCK-TIMEOUT' if '55P03' in states else
            'STATEMENT-TIMEOUT' if '57014' in states else 'BLOCKED-THEN-OK' if self.observations else 'SERIALISED')
        REPORT.parent.mkdir(parents=True, exist_ok=True)
        report = json.loads(REPORT.read_text()) if REPORT.exists() else {}
        report[case] = {'outcome': outcome, 'constraints': self.constraints, 'observations': self.observations,
            'workers': [worker.result for worker in self.workers], **details}
        REPORT.write_text(json.dumps(report, indent=2, default=str))

    def test_00_control_deadlock(self):
        first, second = self.students

        def action(a, b):
            with transaction.atomic():
                StudentProfile.objects.select_for_update().get(pk=a.pk)
                StudentProfile.objects.select_for_update().get(pk=b.pk)
            return {'status': 200, 'data': {}}

        left = self.start('control-left', lambda: action(first, second), 'api_studentprofile')
        right = self.start('control-right', lambda: action(second, first), 'api_studentprofile')
        self.held(left); self.held(right)
        left.release.set()
        self.blocked(left, right)
        right.release.set()
        self.finish(left, right)
        self.report('control')
        codes = [entry['code'] for worker in (left, right) for entry in worker.result['sqlstates']]
        self.assertIn('40P01', codes)
        self.assertEqual(sum(worker.error is None for worker in (left, right)), 1)

    def test_c1_publish_and_insert(self):
        expected = self.sequential_reference()
        records = [self.record(s, self.extra, quiz_score=30, midsem_score=30) for s in self.students]
        publisher = self.start('c1-publish', lambda: self.publish(self.rows), 'api_studentprofile')
        self.held(publisher)
        uploader = self.start('c1-upload', lambda: self.upload(self.tutor, records))
        self.blocked(uploader, publisher)
        self.finish(publisher, uploader)
        self.report('C1')
        self.success(publisher, published=2); self.success(uploader, created=2, updated=0)
        self.matches_reference(self.students, expected)
        self.assertEqual(AcademicResult.objects.filter(mount_id=str(self.extra.pk), status='DRAFT').count(), 2)

    def test_c2_mixed_upload_serializes_publisher(self):
        reference_students, reference_rows = self.cohort(1, self.offerings)
        ref_upload = self.upload(self.hod, [self.record(reference_students[0], self.offerings[0], quiz_score=70),
            self.record(reference_students[0], self.extra, quiz_score=30, midsem_score=30)])
        self.assertEqual(ref_upload['data'], {'created': 1, 'updated': 1, 'errors': []})
        self.assertEqual(self.publish(reference_rows)['data'], {'published': 1, 'failed': []})
        reference_rows[0].refresh_from_db()
        reference_snapshot = GpaSnapshot.objects.get(student=reference_students[0], semester_id=PERIOD)
        student, row = self.students[0], self.rows[0]
        records = [self.record(student, self.offerings[0], quiz_score=70),
            self.record(student, self.extra, quiz_score=30, midsem_score=30)]
        uploader = self.start('c2-upload', lambda: self.upload(self.hod, records), 'api_academicresult')
        self.held(uploader)
        publisher = self.start('c2-publish', lambda: self.publish([row]))
        self.blocked(publisher, uploader)
        uploader.release.set()
        # Observe the old reverse edge if it occurs; it is forbidden on PG2.
        deadline = time.monotonic() + OBSERVE
        while not uploader.done.is_set() and not publisher.done.is_set() and time.monotonic() < deadline:
            with connection.cursor() as cursor:
                cursor.execute('SELECT pg_blocking_pids(%s)', [uploader.pid])
                blockers = cursor.fetchone()[0]
            if publisher.pid in blockers:
                self.observations.append({'contender': uploader.pid, 'holder': publisher.pid,
                    'blockers': blockers, 'at': time.monotonic()})
                break
            uploader.done.wait(0.02)
        self.finish(uploader, publisher)
        self.report('C2', note='Student-first upload must serialize the publisher without an FK cycle.')
        self.assertEqual(uploader.result['sqlstates'] + publisher.result['sqlstates'], [])
        reverse_seen = any(edge['contender'] == uploader.pid and edge['holder'] == publisher.pid for edge in self.observations)
        self.assertFalse(reverse_seen)
        self.success(uploader, created=1, updated=1)
        self.success(publisher, published=1)
        self.assertEqual(AcademicResult.objects.filter(student=student, mount_id=str(self.extra.pk)).count(), 1)
        row.refresh_from_db()
        self.assertEqual((row.status, row.quiz_score), ('PUBLISHED', 70))
        self.assertEqual((row.score, row.grade, row.grade_point),
            (reference_rows[0].score, reference_rows[0].grade, reference_rows[0].grade_point))
        snapshot = GpaSnapshot.objects.get(student=student, semester_id=PERIOD)
        self.assertEqual((snapshot.semester_gpa, snapshot.cgpa, snapshot.credits_attempted),
            (reference_snapshot.semester_gpa, reference_snapshot.cgpa, reference_snapshot.credits_attempted))

    def test_c2b_published_edit_is_student_first(self):
        self.assertEqual(self.publish([self.rows[0]])['data']['published'], 1)
        row = self.rows[0]
        uploader = self.start('c2b-upload', lambda: self.upload(self.hod,
            [self.record(self.students[0], self.offerings[0], quiz_score=70)]), 'api_academicresult')
        self.held(uploader)
        # Service locks even an already-published result; the HTTP view filters
        # it out, so this variant explicitly uses the real service with atomic.
        def publish_existing():
            from api.services.result_service import ResultService
            with transaction.atomic():
                outcome = ResultService().bulk_publish_results([row.pk])
            return {'status': None, 'data': outcome, 'path': 'outer-atomic service, not HTTP'}
        publisher = self.start('c2b-publish', publish_existing)
        self.blocked(publisher, uploader)
        self.finish(uploader, publisher)
        self.report('C2b')
        self.success(uploader, updated=1, created=0)
        self.assertIsNone(publisher.error, publisher.result)
        self.assertEqual(publisher.result['response']['data']['failed'], [])
        self.assertEqual(uploader.result['explicit_student_locks'], 1)
        self.assertEqual(uploader.result['sqlstates'] + publisher.result['sqlstates'], [])
        row.refresh_from_db()
        self.assertEqual((row.quiz_score, row.status), (70, 'PUBLISHED'))

    def test_c3_two_publishes(self):
        # Independent sequential control uses separate student data.
        sequential_students, sequential_rows = self.cohort(1, self.offerings)
        self.assertEqual(self.publish(sequential_rows)['data']['published'], 1)
        expected = GpaSnapshot.objects.get(student=sequential_students[0], semester_id=PERIOD)
        left = self.start('c3-first', lambda: self.publish([self.rows[0]]), 'api_studentprofile')
        self.held(left)
        right = self.start('c3-second', lambda: self.publish([self.rows[0]]))
        self.blocked(right, left)
        self.finish(left, right)
        self.report('C3')
        self.success(left, published=1)
        self.assertIsNone(right.error, right.result)
        self.assertEqual(right.result['response']['data']['failed'], [])
        self.gpa([self.students[0]])
        actual = GpaSnapshot.objects.get(student=self.students[0], semester_id=PERIOD)
        self.assertEqual((actual.semester_gpa, actual.cgpa, actual.credits_attempted),
            (expected.semester_gpa, expected.cgpa, expected.credits_attempted))

    def test_c4_hod_and_tutor(self):
        row = self.rows[0]
        AcademicResult.objects.filter(pk=row.pk).update(status='DRAFT')
        hod = self.start('c4-hod', lambda: self.upload(self.hod,
            [self.record(self.students[0], self.offerings[0], quiz_score=50, exam_score=75)]), 'api_academicresult')
        self.held(hod)
        tutor = self.start('c4-tutor', lambda: self.upload(self.tutor,
            [self.record(self.students[0], self.offerings[0], quiz_score=65)]))
        self.blocked(tutor, hod)
        self.finish(hod, tutor)
        self.report('C4')
        self.success(hod, updated=1, created=0); self.success(tutor, updated=1, created=0)
        row.refresh_from_db()
        self.assertEqual((row.quiz_score, row.exam_score, row.exam_entered, row.status), (65, 75, True, 'DRAFT'))

    def test_c5_class_size(self):
        for number in range(2, 7):
            self.offerings.append(self.offering(f'PG1-CLASS-{number}', 1))
        students, rows = self.cohort(60, self.offerings)
        expected = self.sequential_reference()
        publish_order = list(AcademicResult.objects.filter(id__in=[row.pk for row in rows],
            status__in=['PRINCIPAL_APPROVED', 'APPROVED'])
            .order_by(*AcademicResult._meta.ordering).values_list('id', flat=True))
        calls = []
        original = GPAService.update_student_gpa
        def counted(service, *args, **kwargs):
            calls.append(time.monotonic())
            return original(service, *args, **kwargs)
        with patch.object(GPAService, 'update_student_gpa', counted):
            worker = self.start('c5-class', lambda: self.publish(rows))
            # Whole-operation watchdog, not a per-statement timing assumption.
            completed = worker.done.wait(300)
            if not completed:
                with connection.cursor() as cursor:
                    cursor.execute('SELECT pg_cancel_backend(%s)', [worker.pid])
            self.finish(worker)
        self.report('C5', recomputes=len(calls), per_student_seconds=worker.result['seconds'] / 60,
            wall_guard_seconds=300, completed_within_guard=completed)
        self.assertTrue(completed, 'class publish exceeded whole-batch guard')
        self.success(worker, published=360)
        self.assertEqual(len(calls), 720)
        self.matches_reference(students, expected)
        audit = AuditLog.objects.filter(action='RESULT_PUBLISHED').latest('pk')
        self.assertEqual(audit.entity_id, 'batch')
        self.assertEqual(audit.new_value['ids'], list(map(str, publish_order)))

    def test_c6_historical_import_and_publish(self):
        student = self.students[0]
        header = ('Student ID,Student Name,Programme Code,Level,Current Programme Year,'
            'Academic Year,Semester,Course Code,Course Title,Credit Hours,Total Score,Registration Type,Attempt Number')
        def import_history(target):
            before = StudentProfile.objects.count()
            line = f'{target.student_id},PG1 Student,{self.programme.pk},100,1,2024/2025,2,{self.extra.course.code},PG1 Extra,3,80,REGULAR,1'
            upload = SimpleUploadedFile('pg1.csv', (header + '\n' + line).encode(), content_type='text/csv')
            response = self.request(self.admin, 'historical-import', {'mode': 'CURRENT_STUDENT', 'file': upload}, 'multipart')
            self.assertEqual(response['status'], 200, response)
            self.assertEqual(response['data']['profiles_created'], 0, response)
            self.assertEqual(response['data']['students_created'], 0, response)
            self.assertEqual(StudentProfile.objects.count(), before)
            return response
        reference_students, reference_rows = self.cohort(1, self.offerings)
        sequential = import_history(reference_students[0])
        self.assertEqual(sequential['status'], 200, sequential)
        self.assertEqual(sequential['data']['created'], 1, sequential)
        self.assertEqual(self.publish(reference_rows)['data'], {'published': 1, 'failed': []})
        expected = list(GpaSnapshot.objects.filter(student=reference_students[0]).order_by('semester_id').values_list(
            'semester_id', 'semester_gpa', 'cgpa', 'credits_attempted'))
        importer = self.start('c6-import', lambda: import_history(student), 'api_studentprofile')
        self.held(importer)
        publisher = self.start('c6-publish', lambda: self.publish([self.rows[0]]))
        self.blocked(publisher, importer)
        self.finish(importer, publisher)
        self.report('C6')
        self.success(importer, created=1)
        self.success(publisher, published=1)
        self.gpa([student])
        historical = AcademicResult.objects.get(student=student, mount_id=str(self.extra.pk))
        self.assertEqual((historical.status, historical.is_active_for_gpa), ('PUBLISHED', True))
        snapshot = GpaSnapshot.objects.get(student=student, semester_id=self.extra.standard_semester_id)
        self.assertEqual((snapshot.semester_gpa, snapshot.cgpa, snapshot.credits_attempted), (4, 4, 6))
        self.assertEqual(list(GpaSnapshot.objects.filter(student=student).order_by('semester_id').values_list(
            'semester_id', 'semester_gpa', 'cgpa', 'credits_attempted')), expected)

    def test_c7_reverse_result_order_upload_and_publish(self):
        reference_students, reference_rows = self.cohort(2, self.offerings)
        def records(students):
            return [self.record(students[1], self.offerings[0], quiz_score=70),
                self.record(students[0], self.offerings[0], quiz_score=60)]
        self.assertEqual(self.upload(self.hod, records(reference_students))['data'], {'created': 0, 'updated': 2, 'errors': []})
        self.assertEqual(self.publish(reference_rows)['data'], {'published': 2, 'failed': []})
        uploader = self.start('c7-upload', lambda: self.upload(self.hod, records(self.students)), 'api_academicresult')
        self.held(uploader)
        def ordered_publish():
            # The HTTP candidate query has no fixed order. This real service
            # call pins R(S0), R(S1), making the baseline cycle reproducible
            # without changing production publication/attempt ordering.
            from api.services.result_service import ResultService
            with transaction.atomic():
                outcome = ResultService().bulk_publish_results([row.pk for row in self.rows])
            return {'status': None, 'data': outcome, 'path': 'outer-atomic ordered service, not HTTP'}
        publisher = self.start('c7-publish', ordered_publish)
        self.blocked(publisher, uploader)
        self.finish(uploader, publisher)
        self.report('C7')
        self.success(uploader, created=0, updated=2)
        self.assertIsNone(publisher.error, publisher.result)
        self.assertEqual(publisher.result['response']['data'], {
            'published': [row.pk for row in self.rows], 'failed': []})
        self.assertEqual(uploader.result['sqlstates'] + publisher.result['sqlstates'], [])
        for student, row, ref_student, ref_row in zip(self.students, self.rows, reference_students, reference_rows):
            row.refresh_from_db(); ref_row.refresh_from_db()
            self.assertEqual(row.status, 'PUBLISHED')
            self.assertEqual((row.quiz_score, row.score, row.grade, row.grade_point),
                (ref_row.quiz_score, ref_row.score, ref_row.grade, ref_row.grade_point))
            actual = GpaSnapshot.objects.get(student=student, semester_id=PERIOD)
            expected = GpaSnapshot.objects.get(student=ref_student, semester_id=PERIOD)
            self.assertEqual((actual.semester_gpa, actual.cgpa, actual.credits_attempted),
                (expected.semester_gpa, expected.cgpa, expected.credits_attempted))

    def test_c8_bulk_promotion_and_upload(self):
        # First PK has the LAST textual ID, so baseline filtered promotion
        # acquires student locks opposite to the upload's PK order.
        session = AcademicSession.objects.get(start_year=2024)
        session.bypass_attendance_check = True
        session.save(update_fields=['bypass_attendance_check'])
        for student, identifier in zip(self.students, ['PG1-Z', 'PG1-A']):
            student.student_id = identifier
            student.save(update_fields=['student_id'])
        self.assertEqual(self.publish(self.rows)['data'], {'published': 2, 'failed': []})
        for student in self.students:
            AcademicResult.objects.create(student=student, course_code=self.extra.course.code,
                mount_id=str(self.extra.pk), semester_id=self.extra.standard_semester_id,
                quiz_score=80, midsem_score=80, exam_score=80, quiz_max=100, midsem_max=100,
                exam_max=100, exam_entered=True, status='PUBLISHED')

        def promote():
            client = APIClient()
            client.force_authenticate(User.objects.get(pk=self.admin.pk))
            response = client.post('/api/v1/students/bulk-promote/', {
                'academic_session_id': session.pk, 'from_level': 100, 'to_level': 200, 'department': 'PG1'}, format='json')
            return {'status': response.status_code, 'data': response.data}

        promoter = self.start('c8-promotion', promote, 'api_studentprofile')
        self.held(promoter)
        uploader = self.start('c8-upload', lambda: self.upload(self.hod, [
            self.record(student, self.offerings[0], quiz_score=70) for student in self.students]))
        self.blocked(uploader, promoter)
        self.finish(promoter, uploader)
        self.report('C8')
        self.assertIsNone(promoter.error, promoter.result)
        self.assertEqual(promoter.result['response']['status'], 200, promoter.result)
        self.assertEqual(promoter.result['response']['data']['promoted'], 2, promoter.result)
        self.success(uploader, created=0, updated=2)
        self.assertEqual(promoter.result['sqlstates'] + uploader.result['sqlstates'], [])
        for student, row in zip(self.students, self.rows):
            student.refresh_from_db(); row.refresh_from_db()
            self.assertEqual((student.current_programme_year, student.level), (2, 200))
            self.assertEqual(StudentProgrammeYearHistory.objects.get(student=student, academic_session=session).programme_year, 1)
            self.assertEqual((row.quiz_score, row.status), (70, 'PUBLISHED'))

    def test_c9_bulk_graduation_and_upload(self):
        self.assertEqual(self.publish(self.rows)['data'], {'published': 2, 'failed': []})
        for student in self.students:
            AcademicResult.objects.create(student=student, course_code=self.extra.course.code,
                mount_id=str(self.extra.pk), semester_id=self.extra.standard_semester_id,
                quiz_score=80, midsem_score=80, exam_score=80, quiz_max=100, midsem_max=100,
                exam_max=100, exam_entered=True, status='PUBLISHED')
            student.refresh_from_db()
            student.current_programme_year = 3; student.level = 300
            student.save(update_fields=['current_programme_year', 'level'])
            ClearanceRecord.objects.create(student=student, student_name=student.student_id, is_fully_cleared=True)
        requested = [self.students[1].pk, self.students[0].pk]
        def graduate():
            client = APIClient(); client.force_authenticate(User.objects.get(pk=self.admin.pk))
            response = client.post('/api/v1/graduation-records/bulk-graduate/', {
                'academic_session_id': AcademicSession.objects.get(start_year=2024).pk,
                'dry_run': False, 'preview_student_ids': requested}, format='json')
            return {'status': response.status_code, 'data': response.data}
        graduator = self.start('c9-graduation', graduate, 'api_studentprofile', hold_student_write=True)
        self.held(graduator)
        uploader = self.start('c9-upload', lambda: self.upload(self.hod, [
            self.record(student, self.offerings[0], quiz_score=70) for student in self.students]))
        self.blocked(uploader, graduator)
        self.finish(graduator, uploader)
        self.report('C9')
        self.assertIsNone(graduator.error, graduator.result)
        response = graduator.result['response']
        self.assertEqual(response['status'], 200, response)
        self.assertEqual([row['studentPk'] for row in response['data']['graduated']], requested, response)
        self.success(uploader, created=0, updated=2)
        self.assertEqual(graduator.result['sqlstates'] + uploader.result['sqlstates'], [])
        for student, row in zip(self.students, self.rows):
            student.refresh_from_db(); row.refresh_from_db()
            self.assertEqual((student.status, student.academic_standing), ('Alumni', 'GRADUATED'))
            self.assertTrue(GraduationRecord.objects.filter(student=student).exists())
            self.assertEqual((row.quiz_score, row.status), (70, 'PUBLISHED'))
