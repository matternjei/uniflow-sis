"""
Factory Boy factories for UniFlow models.
Used by pytest tests to generate realistic test data.
"""

import factory
from factory.django import DjangoModelFactory
from django.contrib.auth.models import User

from api.models import (
    StudentProfile, StaffProfile, Department, Programme, Course,
    CourseOffering, CourseRegistration, AcademicResult, FeeItem,
    StudentBill, PaymentRecord, Hold, AuditLog,
    OnboardingChecklist, GuardianProfile, Hostel, Room,
    RoomAllocation, SmsLog, CalendarEvent, JobRunLog,
)


class UserFactory(DjangoModelFactory):
    class Meta:
        model = User

    username = factory.Sequence(lambda n: f'user-uid-{n}')
    email = factory.LazyAttribute(lambda o: f'{o.username}@ntcbolga.edu')
    first_name = factory.Faker('first_name')
    last_name = factory.Faker('last_name')


class DepartmentFactory(DjangoModelFactory):
    class Meta:
        model = Department

    name = factory.Sequence(lambda n: f'Department {n}')
    code = factory.Sequence(lambda n: f'DEPT{n:03d}')
    hod = factory.SubFactory(UserFactory)


class ProgrammeFactory(DjangoModelFactory):
    class Meta:
        model = Programme

    name = factory.Sequence(lambda n: f'Programme {n}')
    award_type = 'DIPLOMA'
    duration_years = 3
    department = factory.SubFactory(DepartmentFactory)
    total_credits_required = 120
    min_cgpa_for_graduation = 1.5


class StudentProfileFactory(DjangoModelFactory):
    class Meta:
        model = StudentProfile

    user = factory.SubFactory(UserFactory)
    firebase_uid = factory.LazyAttribute(lambda o: o.user.username)
    student_id = factory.Sequence(lambda n: f'S{5000 + n}')
    level = 100
    gpa = 0.0
    cgpa = 0.0
    credits_earned = 0
    status = 'Active'
    academic_standing = 'GOOD_STANDING'
    department = 'Nursing'
    program = 'Diploma in Registered General Nursing'


class StaffProfileFactory(DjangoModelFactory):
    class Meta:
        model = StaffProfile

    user = factory.SubFactory(UserFactory)
    firebase_uid = factory.LazyAttribute(lambda o: o.user.username)
    role = 'TUTOR'
    department = 'Nursing'


class CourseFactory(DjangoModelFactory):
    class Meta:
        model = Course

    code = factory.Sequence(lambda n: f'CRS{n:03d}')
    title = factory.Faker('sentence', nb_words=4)
    credits = 3
    department = 'Nursing'


class CourseOfferingFactory(DjangoModelFactory):
    class Meta:
        model = CourseOffering

    course = factory.SubFactory(CourseFactory)
    tutor = factory.SubFactory(UserFactory)
    semester = '1'
    year = 2025
    capacity = 60
    type = 'CORE'
    is_registration_open = True  # default open so tests reach the fee/registration logic


class CourseRegistrationFactory(DjangoModelFactory):
    class Meta:
        model = CourseRegistration

    student = factory.SubFactory(StudentProfileFactory)
    offering = factory.SubFactory(CourseOfferingFactory)
    registration_type = 'REGULAR'


class AcademicResultFactory(DjangoModelFactory):
    class Meta:
        model = AcademicResult

    student = factory.SubFactory(StudentProfileFactory)
    course_code = factory.LazyAttribute(lambda o: f'CRS{o.student.pk:03d}')
    quiz_score = 15.0
    midsem_score = 20.0
    exam_score = 45.0
    score = 80.0
    grade = 'A'
    status = 'DRAFT'
    semester_id = '2024_2025_1'


class FeeItemFactory(DjangoModelFactory):
    class Meta:
        model = FeeItem

    name = factory.Sequence(lambda n: f'Fee Item {n}')
    amount = factory.Faker('pydecimal', left_digits=4, right_digits=2, positive=True)
    semester_id = '2024_2025_1'
    is_active = True


class StudentBillFactory(DjangoModelFactory):
    class Meta:
        model = StudentBill

    student = factory.SubFactory(StudentProfileFactory)
    semester_id = '2024_2025_1'
    total_amount = 5000.00
    paid_amount = 0.00
    outstanding_amount = 5000.00
    status = 'UNPAID'


class PaymentRecordFactory(DjangoModelFactory):
    class Meta:
        model = PaymentRecord

    student = factory.SubFactory(StudentProfileFactory)
    amount = 1000.00
    reference = factory.Sequence(lambda n: f'PAY-{n:06d}')
    description = 'Tuition payment'
    channel = 'MOBILE_MONEY'
    semester_id = '2024_2025_1'


class HoldFactory(DjangoModelFactory):
    class Meta:
        model = Hold

    student = factory.SubFactory(StudentProfileFactory)
    type = 'FINANCE'
    reason = 'Outstanding fees'
    blocked_actions = ['REGISTRATION', 'TRANSCRIPT']
    placed_by = factory.SubFactory(UserFactory)
    is_active = True


class AuditLogFactory(DjangoModelFactory):
    class Meta:
        model = AuditLog

    user_id = 'test-admin-uid'
    action = 'CREATE'
    entity_name = 'StudentProfile'
    entity_id = 'S1001'
    details = 'Created student profile'


class OnboardingChecklistFactory(DjangoModelFactory):
    class Meta:
        model = OnboardingChecklist

    student = factory.SubFactory(StudentProfileFactory)


class GuardianProfileFactory(DjangoModelFactory):
    class Meta:
        model = GuardianProfile

    user = factory.SubFactory(UserFactory)
    firebase_uid = factory.LazyAttribute(lambda o: o.user.username)
    phone = '+233200000000'
    relationship = 'GUARDIAN'


class HostelFactory(DjangoModelFactory):
    class Meta:
        model = Hostel

    name = factory.Sequence(lambda n: f'Hostel {n}')
    code = factory.Sequence(lambda n: f'H{n:03d}')
    gender = 'MIXED'
    capacity = 100
    is_active = True


class RoomFactory(DjangoModelFactory):
    class Meta:
        model = Room

    hostel = factory.SubFactory(HostelFactory)
    room_number = factory.Sequence(lambda n: f'{n:03d}')
    floor = 1
    capacity = 2
    room_type = 'DOUBLE'
    is_available = True


class RoomAllocationFactory(DjangoModelFactory):
    class Meta:
        model = RoomAllocation

    student = factory.SubFactory(StudentProfileFactory)
    room = factory.SubFactory(RoomFactory)
    semester_id = '2024_2025_1'
    status = 'ACTIVE'


class SmsLogFactory(DjangoModelFactory):
    class Meta:
        model = SmsLog

    recipient = '+233201234567'
    message = 'Test SMS message'
    status = 'SENT'


class CalendarEventFactory(DjangoModelFactory):
    class Meta:
        model = CalendarEvent

    title = factory.Sequence(lambda n: f'Event {n}')
    event_type = 'CUSTOM'
    date = factory.Faker('date_object')


class JobRunLogFactory(DjangoModelFactory):
    class Meta:
        model = JobRunLog

    command_name = 'test_command'
    status = 'SUCCESS'
