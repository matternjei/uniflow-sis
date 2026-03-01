"""
Initial migration for the UniFlow SIS api app.

Creates all ORM tables defined in api/models.py:
  StudentProfile, Course, CourseOffering, CourseRegistration,
  FeeItem, StudentBill, PaymentRecord,
  AcademicResult, ResitMount, ResitRegistration,
  ClinicalPosting, ClinicalAttendance.
"""

from django.conf import settings
import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        # ── StudentProfile ────────────────────────────────────────────────────
        migrations.CreateModel(
            name='StudentProfile',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('firebase_uid', models.CharField(db_index=True, max_length=128, unique=True)),
                ('student_id', models.CharField(db_index=True, max_length=50, unique=True)),
                ('level', models.IntegerField(default=100)),
                ('gpa', models.FloatField(default=0.0)),
                ('cgpa', models.FloatField(default=0.0)),
                ('credits_earned', models.IntegerField(default=0)),
                ('status', models.CharField(
                    choices=[('Active', 'Active'), ('Suspended', 'Suspended'), ('Alumni', 'Alumni'), ('Withdrawn', 'Withdrawn')],
                    default='Active', max_length=20,
                )),
                ('academic_standing', models.CharField(
                    choices=[
                        ('GOOD_STANDING', 'Good Standing'), ('PROBATION', 'Probation'),
                        ('REPEAT', 'Repeat'), ('WITHDRAWN', 'Withdrawn'),
                        ('BARRED_EXAM', 'Barred from Exam'), ('DEFERRED', 'Deferred'),
                        ('SUSPENDED', 'Suspended'), ('GRADUATED', 'Graduated'),
                    ],
                    default='GOOD_STANDING', max_length=30,
                )),
                ('attendance_days_missed', models.IntegerField(default=0)),
                ('failed_courses_count', models.IntegerField(default=0)),
                ('is_deferred', models.BooleanField(default=False)),
                ('repeat_count', models.IntegerField(default=0)),
                ('department', models.CharField(blank=True, max_length=100)),
                ('program', models.CharField(blank=True, max_length=100)),
                ('admission_year', models.IntegerField(blank=True, null=True)),
                ('date_of_birth', models.DateField(blank=True, null=True)),
                ('sex', models.CharField(
                    blank=True,
                    choices=[('MALE', 'Male'), ('FEMALE', 'Female')],
                    max_length=10,
                )),
                ('address', models.TextField(blank=True)),
                ('admission_number', models.CharField(blank=True, max_length=50)),
                ('national_id', models.CharField(blank=True, max_length=50)),
                ('nmc_index_number', models.CharField(blank=True, max_length=50)),
                ('sponsor_type', models.CharField(
                    blank=True,
                    choices=[('GOVERNMENT', 'Government'), ('PRIVATE', 'Private'), ('FOREIGN', 'Foreign'), ('SELF', 'Self')],
                    max_length=20,
                )),
                ('next_of_kin_name', models.CharField(blank=True, max_length=200)),
                ('next_of_kin_phone', models.CharField(blank=True, max_length=30)),
                ('next_of_kin_relation', models.CharField(blank=True, max_length=50)),
                ('user', models.OneToOneField(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='student_profile',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'verbose_name': 'Student Profile',
                'ordering': ['student_id'],
            },
        ),

        # ── Course ────────────────────────────────────────────────────────────
        migrations.CreateModel(
            name='Course',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('code', models.CharField(db_index=True, max_length=20, unique=True)),
                ('title', models.CharField(max_length=200)),
                ('credits', models.IntegerField(default=3)),
                ('department', models.CharField(max_length=100)),
                ('description', models.TextField(blank=True)),
            ],
            options={
                'ordering': ['code'],
            },
        ),

        # ── CourseOffering ────────────────────────────────────────────────────
        migrations.CreateModel(
            name='CourseOffering',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('semester', models.CharField(max_length=20)),
                ('year', models.IntegerField()),
                ('enrolled', models.IntegerField(default=0)),
                ('capacity', models.IntegerField(default=60)),
                ('type', models.CharField(
                    choices=[('CORE', 'Core'), ('ELECTIVE', 'Elective')],
                    default='CORE', max_length=20,
                )),
                ('programme_id', models.CharField(blank=True, max_length=100)),
                ('course', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='offerings',
                    to='api.course',
                )),
                ('tutor', models.ForeignKey(
                    blank=True, null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='teaching_offerings',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'ordering': ['-year', 'semester', 'course__code'],
            },
        ),
        migrations.AddConstraint(
            model_name='courseoffering',
            constraint=models.UniqueConstraint(
                fields=['course', 'semester', 'year'],
                name='unique_course_offering_per_semester',
            ),
        ),

        # ── CourseRegistration ────────────────────────────────────────────────
        migrations.CreateModel(
            name='CourseRegistration',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('registration_type', models.CharField(
                    choices=[('REGULAR', 'Regular'), ('TRAIL', 'Trail (Resit)')],
                    default='REGULAR', max_length=20,
                )),
                ('registered_at', models.DateTimeField(auto_now_add=True)),
                ('student', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='registrations',
                    to='api.studentprofile',
                )),
                ('offering', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='registrations',
                    to='api.courseoffering',
                )),
            ],
            options={
                'ordering': ['-registered_at'],
            },
        ),
        migrations.AddConstraint(
            model_name='courseregistration',
            constraint=models.UniqueConstraint(
                fields=['student', 'offering'],
                name='unique_student_offering_registration',
            ),
        ),

        # ── FeeItem ───────────────────────────────────────────────────────────
        migrations.CreateModel(
            name='FeeItem',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=200)),
                ('amount', models.DecimalField(decimal_places=2, max_digits=12)),
                ('semester_id', models.CharField(db_index=True, max_length=30)),
                ('description', models.TextField(blank=True)),
                ('is_active', models.BooleanField(default=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('created_by', models.ForeignKey(
                    blank=True, null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='created_fee_items',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'ordering': ['semester_id', 'name'],
            },
        ),

        # ── StudentBill ───────────────────────────────────────────────────────
        migrations.CreateModel(
            name='StudentBill',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('semester_id', models.CharField(db_index=True, max_length=30)),
                ('total_amount', models.DecimalField(decimal_places=2, max_digits=12)),
                ('paid_amount', models.DecimalField(decimal_places=2, default=0, max_digits=12)),
                ('outstanding_amount', models.DecimalField(decimal_places=2, max_digits=12)),
                ('status', models.CharField(
                    choices=[('UNPAID', 'Unpaid'), ('PARTIAL', 'Partially Paid'), ('PAID', 'Paid')],
                    default='UNPAID', max_length=20,
                )),
                ('due_date', models.DateField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('student', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='bills',
                    to='api.studentprofile',
                )),
            ],
            options={
                'ordering': ['-semester_id'],
            },
        ),
        migrations.AddConstraint(
            model_name='studentbill',
            constraint=models.UniqueConstraint(
                fields=['student', 'semester_id'],
                name='unique_student_bill_per_semester',
            ),
        ),

        # ── PaymentRecord ─────────────────────────────────────────────────────
        migrations.CreateModel(
            name='PaymentRecord',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('amount', models.DecimalField(decimal_places=2, max_digits=12)),
                ('reference', models.CharField(max_length=100, unique=True)),
                ('description', models.CharField(max_length=500)),
                ('channel', models.CharField(
                    choices=[
                        ('CASH', 'Cash'), ('BANK_TRANSFER', 'Bank Transfer'),
                        ('MOBILE_MONEY', 'Mobile Money'), ('PAYSTACK', 'Paystack'),
                    ],
                    default='PAYSTACK', max_length=30,
                )),
                ('semester_id', models.CharField(blank=True, max_length=30)),
                ('timestamp', models.DateTimeField(auto_now_add=True)),
                ('student', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='payments',
                    to='api.studentprofile',
                )),
                ('student_bill', models.ForeignKey(
                    blank=True, null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='payments',
                    to='api.studentbill',
                )),
                ('recorded_by', models.ForeignKey(
                    blank=True, null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='recorded_payments',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'ordering': ['-timestamp'],
            },
        ),

        # ── AcademicResult ────────────────────────────────────────────────────
        migrations.CreateModel(
            name='AcademicResult',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('course_code', models.CharField(db_index=True, max_length=20)),
                ('quiz_score', models.FloatField(blank=True, null=True)),
                ('midsem_score', models.FloatField(blank=True, null=True)),
                ('exam_score', models.FloatField(blank=True, null=True)),
                ('quiz_max', models.FloatField(blank=True, null=True)),
                ('midsem_max', models.FloatField(blank=True, null=True)),
                ('exam_max', models.FloatField(blank=True, null=True)),
                ('score', models.FloatField(default=0)),
                ('grade', models.CharField(blank=True, max_length=2)),
                ('status', models.CharField(
                    choices=[
                        ('DRAFT', 'Draft'), ('SUBMITTED', 'Submitted'),
                        ('DEPT_APPROVED', 'Dept Approved'), ('DEPT_RETURNED', 'Dept Returned'),
                        ('EXAMS_APPROVED', 'Exams Approved'), ('EXAMS_RETURNED', 'Exams Returned'),
                        ('BOARD_APPROVED', 'Board Approved'), ('APPROVED', 'Approved (legacy)'),
                        ('PUBLISHED', 'Published'), ('ARCHIVED', 'Archived'),
                    ],
                    default='DRAFT', max_length=30,
                )),
                ('registration_type', models.CharField(
                    choices=[('REGULAR', 'Regular'), ('TRAIL', 'Trail'), ('RESIT', 'Resit')],
                    default='REGULAR', max_length=20,
                )),
                ('semester_id', models.CharField(blank=True, db_index=True, max_length=30)),
                ('mount_id', models.CharField(blank=True, max_length=100)),
                ('is_ca_published', models.BooleanField(default=False)),
                ('is_viewed', models.BooleanField(default=False)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('student', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='results',
                    to='api.studentprofile',
                )),
            ],
            options={
                'ordering': ['-semester_id', 'course_code'],
            },
        ),

        # ── ResitMount ────────────────────────────────────────────────────────
        migrations.CreateModel(
            name='ResitMount',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('course_code', models.CharField(db_index=True, max_length=20)),
                ('course_title', models.CharField(max_length=200)),
                ('semester_id', models.CharField(max_length=30)),
                ('original_mount_id', models.CharField(blank=True, max_length=100)),
                ('date', models.DateField()),
                ('venue', models.CharField(max_length=200)),
                ('is_active', models.BooleanField(default=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('mounted_by', models.ForeignKey(
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='mounted_resits',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'ordering': ['-created_at'],
            },
        ),

        # ── ResitRegistration ─────────────────────────────────────────────────
        migrations.CreateModel(
            name='ResitRegistration',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('registered_at', models.DateTimeField(auto_now_add=True)),
                ('student', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='resit_registrations',
                    to='api.studentprofile',
                )),
                ('resit_mount', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='registrations',
                    to='api.resitmount',
                )),
                ('original_result', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='resit_registrations',
                    to='api.academicresult',
                )),
            ],
            options={
                'ordering': ['-registered_at'],
            },
        ),
        migrations.AddConstraint(
            model_name='resitregistration',
            constraint=models.UniqueConstraint(
                fields=['student', 'resit_mount'],
                name='unique_student_resit_registration',
            ),
        ),

        # ── ClinicalPosting ───────────────────────────────────────────────────
        migrations.CreateModel(
            name='ClinicalPosting',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('cohort_label', models.CharField(max_length=200)),
                ('hospital_name', models.CharField(max_length=200)),
                ('ward_name', models.CharField(max_length=200)),
                ('ward_location', models.CharField(blank=True, max_length=200)),
                ('supervisor_name', models.CharField(max_length=200)),
                ('start_date', models.DateField()),
                ('end_date', models.DateField()),
                ('status', models.CharField(
                    choices=[
                        ('UPCOMING', 'Upcoming'), ('ACTIVE', 'Active'),
                        ('COMPLETED', 'Completed'), ('CANCELLED', 'Cancelled'),
                    ],
                    default='UPCOMING', max_length=20,
                )),
                ('programme_id', models.CharField(blank=True, max_length=100)),
                ('notes', models.TextField(blank=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('supervisor', models.ForeignKey(
                    blank=True, null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='supervised_postings',
                    to=settings.AUTH_USER_MODEL,
                )),
                ('created_by', models.ForeignKey(
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='created_postings',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'ordering': ['-start_date'],
            },
        ),

        # ── ClinicalAttendance ────────────────────────────────────────────────
        migrations.CreateModel(
            name='ClinicalAttendance',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('date', models.DateField()),
                ('status', models.CharField(
                    choices=[
                        ('PRESENT', 'Present'), ('ABSENT', 'Absent'),
                        ('LATE', 'Late'), ('EXCUSED', 'Excused'),
                    ],
                    max_length=20,
                )),
                ('notes', models.TextField(blank=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('posting', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='attendance',
                    to='api.clinicalposting',
                )),
                ('student', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='clinical_attendance',
                    to='api.studentprofile',
                )),
                ('recorded_by', models.ForeignKey(
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='recorded_clinical_attendance',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'ordering': ['-date'],
            },
        ),
        migrations.AddConstraint(
            model_name='clinicalattendance',
            constraint=models.UniqueConstraint(
                fields=['posting', 'student', 'date'],
                name='unique_clinical_attendance_per_day',
            ),
        ),
    ]
