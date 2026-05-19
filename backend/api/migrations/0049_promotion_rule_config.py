from decimal import Decimal

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def seed_system_defaults(apps, schema_editor):
    PromotionRuleConfig = apps.get_model('api', 'PromotionRuleConfig')
    PromotionRuleConfig.objects.get_or_create(
        scope='SYSTEM',
        defaults={
            'cgpa_withdrawal': Decimal('1.0'),
            'cgpa_repeat': Decimal('1.5'),
            'cgpa_promotion': Decimal('1.5'),
            'cgpa_graduation': Decimal('1.5'),
            'failed_courses_repeat': 3,
            'failed_courses_withdrawal': 3,
            'carry_forward_limit': 2,
            'attendance_days_limit': 21,
        },
    )


def remove_system_defaults(apps, schema_editor):
    PromotionRuleConfig = apps.get_model('api', 'PromotionRuleConfig')
    PromotionRuleConfig.objects.filter(scope='SYSTEM').delete()


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ('api', '0048_academicresult_unique_identity'),
    ]

    operations = [
        migrations.CreateModel(
            name='PromotionRuleConfig',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('scope', models.CharField(choices=[('SYSTEM', 'System Default'), ('PROGRAMME', 'Programme Override'), ('SESSION', 'Session Override')], max_length=20)),
                ('cgpa_withdrawal', models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True)),
                ('cgpa_repeat', models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True)),
                ('cgpa_promotion', models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True)),
                ('cgpa_graduation', models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True)),
                ('failed_courses_repeat', models.IntegerField(blank=True, null=True)),
                ('failed_courses_withdrawal', models.IntegerField(blank=True, null=True)),
                ('carry_forward_limit', models.IntegerField(blank=True, null=True)),
                ('attendance_days_limit', models.IntegerField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('academic_session', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='promotion_rule_configs', to='api.academicsession')),
                ('programme', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='promotion_rule_configs', to='api.programme')),
                ('updated_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='updated_promotion_rule_configs', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'ordering': ['scope', 'programme__name', 'academic_session__start_year'],
            },
        ),
        migrations.AddConstraint(
            model_name='promotionruleconfig',
            constraint=models.UniqueConstraint(condition=models.Q(('scope', 'SYSTEM')), fields=('scope',), name='unique_system_promotion_rule_config'),
        ),
        migrations.AddConstraint(
            model_name='promotionruleconfig',
            constraint=models.UniqueConstraint(condition=models.Q(('scope', 'PROGRAMME')), fields=('scope', 'programme'), name='unique_programme_promotion_rule_config'),
        ),
        migrations.AddConstraint(
            model_name='promotionruleconfig',
            constraint=models.UniqueConstraint(condition=models.Q(('scope', 'SESSION')), fields=('scope', 'programme', 'academic_session'), name='unique_session_promotion_rule_config'),
        ),
        migrations.AddConstraint(
            model_name='promotionruleconfig',
            constraint=models.CheckConstraint(condition=(models.Q(('academic_session__isnull', True), ('programme__isnull', True), ('scope', 'SYSTEM')) | models.Q(('academic_session__isnull', True), ('programme__isnull', False), ('scope', 'PROGRAMME')) | models.Q(('academic_session__isnull', False), ('programme__isnull', False), ('scope', 'SESSION'))), name='valid_promotion_rule_config_scope'),
        ),
        migrations.RunPython(seed_system_defaults, remove_system_defaults),
    ]
