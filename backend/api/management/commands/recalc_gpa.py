"""
Recalculate GPA/CGPA for all active students from AcademicResult records.
Run weekly via cron: python manage.py recalc_gpa
"""

from django.core.management.base import BaseCommand
from django.utils import timezone
from django.db.models import Sum, F, Case, When, Value, FloatField
from api.models import StudentProfile, AcademicResult, JobRunLog


GRADE_POINTS = {
    'A+': 4.0, 'A': 4.0, 'B+': 3.5, 'B': 3.0, 'C+': 2.5,
    'C': 2.0, 'D+': 1.5, 'D': 1.0, 'E': 0.5, 'F': 0.0,
}


class Command(BaseCommand):
    help = 'Recalculate GPA and CGPA for all active students from published results.'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='Show what would change without saving.')
        parser.add_argument('--semester', type=str, help='Recalculate for a specific semester_id only.')

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        semester = options.get('semester')
        log = JobRunLog.objects.create(command_name='recalc_gpa')

        try:
            students = StudentProfile.objects.filter(status='Active')
            count = 0

            for student in students:
                results = AcademicResult.objects.filter(
                    student=student,
                    status='PUBLISHED',
                )
                if not results.exists():
                    continue

                # Calculate CGPA from all published results
                total_points = 0.0
                total_credits = 0
                for r in results:
                    gp = GRADE_POINTS.get(r.grade, 0.0)
                    credits = 3  # default credit weight
                    total_points += gp * credits
                    total_credits += credits

                new_cgpa = round(total_points / total_credits, 2) if total_credits > 0 else 0.0

                if dry_run:
                    if abs(new_cgpa - student.cgpa) > 0.01:
                        self.stdout.write(f'  {student.student_id}: CGPA {student.cgpa} → {new_cgpa}')
                else:
                    student.cgpa = new_cgpa
                    student.credits_earned = total_credits
                    student.save(update_fields=['cgpa', 'credits_earned'])
                count += 1

            msg = f'{"[DRY RUN] " if dry_run else ""}Recalculated GPA for {count} students.'
            self.stdout.write(self.style.SUCCESS(msg))

            log.status = 'SUCCESS'
            log.records_affected = count
            log.output = msg
        except Exception as e:
            log.status = 'FAILED'
            log.output = str(e)
            self.stderr.write(self.style.ERROR(f'Error: {e}'))
        finally:
            log.finished_at = timezone.now()
            log.save()
