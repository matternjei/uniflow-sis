from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0046_academicresult_published_at'),
    ]

    operations = [
        migrations.AddField(
            model_name='academicsession',
            name='bypass_attendance_check',
            field=models.BooleanField(default=False),
        ),
    ]
