from django.core.management.base import BaseCommand
from api.models import AcademicResult, AssessmentComponent

class Command(BaseCommand):
    help = 'Iterate over all existing AcademicResult rows, query AssessmentComponent using mount_id, and update quiz_max and midsem_max'

    def handle(self, *args, **options):
        results = AcademicResult.objects.all()
        updated = 0
        total = results.count()
        self.stdout.write(self.style.SUCCESS(f"Found {total} AcademicResult records. Processing..."))

        for r in results.iterator():
            if not r.mount_id:
                continue

            quiz_component = AssessmentComponent.objects.filter(
                mount_id=r.mount_id, component_id="quiz"
            ).first()

            midsem_component = AssessmentComponent.objects.filter(
                mount_id=r.mount_id, component_id="midsem"
            ).first()

            new_quiz_max = quiz_component.max_score if quiz_component else 100.0
            new_midsem_max = midsem_component.max_score if midsem_component else 100.0

            if r.quiz_max != new_quiz_max or r.midsem_max != new_midsem_max:
                r.quiz_max = new_quiz_max
                r.midsem_max = new_midsem_max
                r.save(update_fields=['quiz_max', 'midsem_max'])
                updated += 1

        self.stdout.write(self.style.SUCCESS(f"Successfully updated {updated} records."))
