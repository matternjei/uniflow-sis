from django.db import migrations, models
import api.models.system


class Migration(migrations.Migration):
    dependencies = [('api', '0056_academicresult_historical_course_title_and_more')]
    operations = [
        migrations.AlterField(model_name='institutionsettings', name='name', field=models.CharField(default=api.models.system.school_name, max_length=200)),
        migrations.AlterField(model_name='institutionsettings', name='address', field=models.CharField(default=api.models.system.school_address, max_length=255)),
        migrations.AlterField(model_name='institutionsettings', name='contact', field=models.CharField(default=api.models.system.school_contact, max_length=100)),
        migrations.AlterField(model_name='institutionsettings', name='website', field=models.CharField(default=api.models.system.school_website, max_length=150)),
        migrations.AlterField(model_name='institutionsettings', name='email', field=models.EmailField(default=api.models.system.school_email, max_length=254)),
        migrations.AlterField(model_name='institutionsettings', name='head_of_institution', field=models.CharField(default=api.models.system.school_head, max_length=200)),
    ]
