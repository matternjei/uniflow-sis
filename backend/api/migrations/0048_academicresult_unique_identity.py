from django.db import migrations, models
from django.db.models import Count, Max, Q


def dedupe_academic_results(apps, schema_editor):
    AcademicResult = apps.get_model('api', 'AcademicResult')

    mount_groups = (
        AcademicResult.objects.exclude(mount_id='')
        .values('student_id', 'mount_id', 'registration_type', 'attempt_number')
        .annotate(row_count=Count('id'), keep_id=Max('id'))
        .filter(row_count__gt=1)
    )
    for group in mount_groups:
        AcademicResult.objects.filter(
            student_id=group['student_id'],
            mount_id=group['mount_id'],
            registration_type=group['registration_type'],
            attempt_number=group['attempt_number'],
        ).exclude(id=group['keep_id']).delete()

    course_groups = (
        AcademicResult.objects.filter(mount_id='', semester_id__gt='')
        .values('student_id', 'course_code', 'semester_id', 'registration_type', 'attempt_number')
        .annotate(row_count=Count('id'), keep_id=Max('id'))
        .filter(row_count__gt=1)
    )
    for group in course_groups:
        AcademicResult.objects.filter(
            student_id=group['student_id'],
            course_code=group['course_code'],
            semester_id=group['semester_id'],
            registration_type=group['registration_type'],
            attempt_number=group['attempt_number'],
            mount_id='',
        ).exclude(id=group['keep_id']).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0047_academicsession_bypass_attendance_check'),
    ]

    operations = [
        migrations.RunPython(dedupe_academic_results, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name='academicresult',
            constraint=models.UniqueConstraint(
                fields=('student', 'mount_id', 'registration_type', 'attempt_number'),
                condition=~Q(mount_id=''),
                name='uniq_result_student_mount_attempt',
            ),
        ),
        migrations.AddConstraint(
            model_name='academicresult',
            constraint=models.UniqueConstraint(
                fields=('student', 'course_code', 'semester_id', 'registration_type', 'attempt_number'),
                condition=Q(mount_id='', semester_id__gt=''),
                name='uniq_result_student_course_sem_attempt',
            ),
        ),
    ]
