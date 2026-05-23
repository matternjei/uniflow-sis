from django.db import migrations


def semester_ordinal_word(number):
    number = int(number or 0)
    if number == 1:
        return 'FIRST'
    if number == 2:
        return 'SECOND'
    if number == 3:
        return 'THIRD'
    return str(number)


def canonical_semester_label(semester_number, semester_type):
    return f'{semester_ordinal_word(semester_number)} SEMESTER ({str(semester_type).upper()})'


def standardize_semester_labels(apps, schema_editor):
    Semester = apps.get_model('api', 'Semester')
    for semester in Semester.objects.all().iterator():
        label = canonical_semester_label(semester.semester_number, semester.semester_type)
        if semester.label != label:
            semester.label = label
            semester.save(update_fields=['label'])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0053_service_request_transcript_types'),
    ]

    operations = [
        migrations.RunPython(standardize_semester_labels, noop_reverse),
    ]
