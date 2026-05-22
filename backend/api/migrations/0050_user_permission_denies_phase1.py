from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def apply_phase1_role_adjustments(apps, schema_editor):
    Group = apps.get_model('auth', 'Group')
    Permission = apps.get_model('auth', 'Permission')
    ContentType = apps.get_model('contenttypes', 'ContentType')

    content_type = ContentType.objects.filter(
        app_label='api',
        model='uniflow_permission',
    ).first()
    if not content_type:
        return

    def permission(codename):
        return Permission.objects.filter(
            content_type=content_type,
            codename=codename,
        ).first()

    hod = Group.objects.filter(name='HOD').first()
    record_payment = permission('fees.record_payment')
    if hod and record_payment:
        hod.permissions.add(record_payment)

    audit_log = permission('reports.audit_log')
    if audit_log:
        for group in Group.objects.filter(name__in=['HOD', 'Tutor', 'Principal']):
            group.permissions.remove(audit_log)


def reverse_phase1_role_adjustments(apps, schema_editor):
    Group = apps.get_model('auth', 'Group')
    Permission = apps.get_model('auth', 'Permission')
    ContentType = apps.get_model('contenttypes', 'ContentType')

    content_type = ContentType.objects.filter(
        app_label='api',
        model='uniflow_permission',
    ).first()
    if not content_type:
        return

    record_payment = Permission.objects.filter(
        content_type=content_type,
        codename='fees.record_payment',
    ).first()
    hod = Group.objects.filter(name='HOD').first()
    if hod and record_payment:
        hod.permissions.remove(record_payment)


class Migration(migrations.Migration):

    dependencies = [
        ('auth', '0012_alter_user_first_name_max_length'),
        ('api', '0049_promotion_rule_config'),
    ]

    operations = [
        migrations.CreateModel(
            name='UserPermissionDeny',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('permission', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='user_denies', to='auth.permission')),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='permission_denies', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'indexes': [models.Index(fields=['user', 'permission'], name='idx_user_perm_deny')],
                'unique_together': {('user', 'permission')},
            },
        ),
        migrations.RunPython(apply_phase1_role_adjustments, reverse_phase1_role_adjustments),
    ]
