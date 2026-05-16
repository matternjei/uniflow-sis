from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0044_attendance_immutability'),
    ]

    operations = [
        migrations.AddField(
            model_name='academicsession',
            name='resit_window_closed',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='academicresult',
            name='is_carried_forward',
            field=models.BooleanField(
                default=False,
                help_text='True when a referred failed course has been carried into the next level.',
            ),
        ),
    ]
