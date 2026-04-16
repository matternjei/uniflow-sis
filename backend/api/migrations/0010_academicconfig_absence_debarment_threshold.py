from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0009_seed_permissions_and_roles'),
    ]

    operations = [
        migrations.AddField(
            model_name='academicconfig',
            name='absence_debarment_threshold',
            field=models.IntegerField(default=21),
        ),
    ]
