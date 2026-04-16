"""Backfill UserAuthMap.user by joining firebase_uid → User.username.

Existing rows were created before the FK existed; their `user_doc_id` is the
legacy Firestore document ID, not the Django User PK. We resolve `user` from
`firebase_uid` instead, since `User.username` is set to `firebase_uid` in
`authentication.py`.
"""
from django.db import migrations


def backfill_user_fk(apps, schema_editor):
    UserAuthMap = apps.get_model('api', 'UserAuthMap')
    User = apps.get_model('auth', 'User')
    by_username = {u.username: u for u in User.objects.all().only('id', 'username')}
    to_update = []
    for row in UserAuthMap.objects.filter(user__isnull=True).only('id', 'firebase_uid'):
        u = by_username.get(row.firebase_uid)
        if u is not None:
            row.user_id = u.id
            to_update.append(row)
    if to_update:
        UserAuthMap.objects.bulk_update(to_update, ['user'], batch_size=500)


def reverse_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0022_userauthmap_user_fk'),
    ]

    operations = [
        migrations.RunPython(backfill_user_fk, reverse_noop),
    ]
