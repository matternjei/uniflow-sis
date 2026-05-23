from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


NEW_PERMISSIONS = {
    'registrations.manage_clearances': 'Manage registration clearances',
}


def apply_permissions(apps, schema_editor):
    Group = apps.get_model('auth', 'Group')
    Permission = apps.get_model('auth', 'Permission')
    ContentType = apps.get_model('contenttypes', 'ContentType')

    content_type, _ = ContentType.objects.get_or_create(
        app_label='api',
        model='uniflow_permission',
    )
    permissions = {}
    for codename, name in NEW_PERMISSIONS.items():
        permission, _ = Permission.objects.update_or_create(
            content_type=content_type,
            codename=codename,
            defaults={'name': name},
        )
        permissions[codename] = permission

    admin = Group.objects.filter(name='Admin').first()
    if admin:
        admin.permissions.add(*permissions.values())

    hod = Group.objects.filter(name='HOD').first()
    if hod:
        hod.permissions.add(permissions['registrations.manage_clearances'])

    for group in Group.objects.filter(name__in=['Tutor', 'Student', 'Principal']):
        group.permissions.remove(*permissions.values())


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0054_standardize_semester_labels'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name='academicconfig',
            name='late_registration_enabled_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='academicconfig',
            name='late_registration_enabled_by',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='late_registration_modes_enabled',
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name='academicconfig',
            name='late_registration_mode',
            field=models.BooleanField(default=False),
        ),
        migrations.CreateModel(
            name='RegistrationClearance',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('registration_type', models.CharField(choices=[('REGULAR', 'Regular'), ('TRAIL', 'Trail/Resit')], default='REGULAR', max_length=20)),
                ('status', models.CharField(choices=[('CLEARED', 'Cleared'), ('DENIED', 'Denied')], max_length=20)),
                ('reason', models.TextField(blank=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('academic_config', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='registration_clearances', to='api.academicconfig')),
                ('granted_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='registration_clearances_granted', to=settings.AUTH_USER_MODEL)),
                ('student', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='registration_clearances', to='api.studentprofile')),
            ],
            options={
                'ordering': ['-updated_at'],
                'unique_together': {('student', 'academic_config', 'registration_type')},
            },
        ),
        migrations.AddIndex(
            model_name='registrationclearance',
            index=models.Index(fields=['academic_config', 'registration_type', 'status'], name='idx_reg_clear_cfg_type'),
        ),
        migrations.AddIndex(
            model_name='registrationclearance',
            index=models.Index(fields=['student', 'academic_config'], name='idx_reg_clear_student_cfg'),
        ),
        migrations.RunPython(apply_permissions, migrations.RunPython.noop),
    ]
