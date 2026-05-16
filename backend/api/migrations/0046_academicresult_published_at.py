from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0045_promotion_policy_fields'),
    ]

    operations = [
        migrations.AddField(
            model_name='academicresult',
            name='published_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
