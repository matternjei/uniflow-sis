from django.db import migrations, models


def forward_request_types(apps, schema_editor):
    ServiceRequest = apps.get_model('api', 'ServiceRequest')
    RequestTypeConfig = apps.get_model('api', 'RequestTypeConfig')

    ServiceRequest.objects.filter(type='TRANSCRIPT').update(type='INTERNATIONAL_TRANSCRIPT')

    legacy = RequestTypeConfig.objects.filter(name='TRANSCRIPT').first()
    if legacy:
        legacy.name = 'INTERNATIONAL_TRANSCRIPT'
        legacy.label = 'International Transcript'
        legacy.description = legacy.description or 'Transcript for international use'
        legacy.save(update_fields=['name', 'label', 'description'])
    else:
        RequestTypeConfig.objects.update_or_create(
            name='INTERNATIONAL_TRANSCRIPT',
            defaults={
                'label': 'International Transcript',
                'description': 'Transcript for international use',
                'is_active': True,
            },
        )

    RequestTypeConfig.objects.update_or_create(
        name='LOCAL_TRANSCRIPT',
        defaults={
            'label': 'Local Transcript',
            'description': 'Transcript for local use',
            'is_active': True,
        },
    )
    RequestTypeConfig.objects.update_or_create(
        name='RECOMMENDATION',
        defaults={
            'label': 'Verification Letter',
            'description': 'Certificate of completion or verification letter',
            'is_active': True,
        },
    )
    RequestTypeConfig.objects.update_or_create(
        name='ENGLISH_PROFICIENCY',
        defaults={
            'label': 'English Proficiency',
            'description': 'English proficiency certificate',
            'is_active': True,
        },
    )


def reverse_request_types(apps, schema_editor):
    ServiceRequest = apps.get_model('api', 'ServiceRequest')
    RequestTypeConfig = apps.get_model('api', 'RequestTypeConfig')

    ServiceRequest.objects.filter(type='INTERNATIONAL_TRANSCRIPT').update(type='TRANSCRIPT')
    RequestTypeConfig.objects.filter(name='LOCAL_TRANSCRIPT').delete()
    RequestTypeConfig.objects.filter(name='INTERNATIONAL_TRANSCRIPT').update(
        name='TRANSCRIPT',
        label='Academic Transcript',
    )


def close_active_duplicates(apps, schema_editor):
    ServiceRequest = apps.get_model('api', 'ServiceRequest')
    active_statuses = ['PENDING', 'PROCESSING']
    duplicate_groups = (
        ServiceRequest.objects
        .filter(status__in=active_statuses)
        .values('student_id', 'type')
        .annotate(count=models.Count('id'))
        .filter(count__gt=1)
    )
    for group in duplicate_groups:
        active_requests = list(
            ServiceRequest.objects
            .filter(
                student_id=group['student_id'],
                type=group['type'],
                status__in=active_statuses,
            )
            .order_by('date_requested', 'id')
        )
        for request in active_requests[1:]:
            request.status = 'REJECTED'
            request.rejection_reason = 'Duplicate active request closed during request-type migration.'
            request.save(update_fields=['status', 'rejection_reason'])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0052_permission_hardening_phase3'),
    ]

    operations = [
        migrations.AddField(
            model_name='servicerequest',
            name='rejection_reason',
            field=models.TextField(blank=True),
        ),
        migrations.AlterField(
            model_name='servicerequest',
            name='type',
            field=models.CharField(
                choices=[
                    ('INTERNATIONAL_TRANSCRIPT', 'International Transcript'),
                    ('LOCAL_TRANSCRIPT', 'Local Transcript'),
                    ('RECOMMENDATION', 'Recommendation'),
                    ('ENGLISH_PROFICIENCY', 'English Proficiency'),
                ],
                max_length=30,
            ),
        ),
        migrations.RunPython(forward_request_types, reverse_request_types),
        migrations.RunPython(close_active_duplicates, noop_reverse),
        migrations.AddConstraint(
            model_name='servicerequest',
            constraint=models.UniqueConstraint(
                condition=models.Q(('status__in', ['PENDING', 'PROCESSING'])),
                fields=('student', 'type'),
                name='uniq_active_service_request_type',
            ),
        ),
    ]
