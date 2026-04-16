"""
Celery application for UniFlow.

Run a worker locally (in a separate terminal from `manage.py runserver`):
    celery -A uniflow worker --loglevel=info

Tests run with CELERY_TASK_ALWAYS_EAGER=True so no broker is required.
"""
import os
from celery import Celery

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'uniflow.settings')

app = Celery('uniflow')
app.config_from_object('django.conf:settings', namespace='CELERY')
app.autodiscover_tasks()
