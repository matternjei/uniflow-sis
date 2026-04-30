from django.db import migrations


def normalize_active_config_and_exam_components(apps, schema_editor):
    AcademicConfig = apps.get_model('api', 'AcademicConfig')
    AssessmentComponent = apps.get_model('api', 'AssessmentComponent')

    open_configs = list(
        AcademicConfig.objects
        .filter(is_open=True)
        .order_by('-academic_year', '-semester', '-id')
    )
    if len(open_configs) > 1:
        keep = open_configs[0]
        AcademicConfig.objects.filter(is_open=True).exclude(pk=keep.pk).update(is_open=False)

    AssessmentComponent.objects.filter(component_id__iexact='exam').update(is_exam_only=True)
    AssessmentComponent.objects.filter(label__iexact='Final Exam').update(is_exam_only=True)


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0031_normalize_assessment_question_type'),
    ]

    operations = [
        migrations.RunPython(normalize_active_config_and_exam_components, migrations.RunPython.noop),
    ]
