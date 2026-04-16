"""Backfill AcademicConfig.fee_gate_open.

Existing semesters whose `is_open=True` are assumed to have already gone
through the bursary's fee-structure setup (otherwise students would not have
been registering under the previous feature-flag gate). Mark those rows
True so the new fail-closed default does not retroactively lock them out.

Closed semesters remain False — the new `fee_gate_open` flag will need to
be explicitly flipped by admin when/if they reopen.
"""
from django.db import migrations


def backfill_fee_gate_open(apps, schema_editor):
    AcademicConfig = apps.get_model("api", "AcademicConfig")
    AcademicConfig.objects.filter(is_open=True).update(fee_gate_open=True)


class Migration(migrations.Migration):

    dependencies = [
        ("api", "0024_add_fee_gate_open_to_academic_config"),
    ]

    operations = [
        migrations.RunPython(backfill_fee_gate_open, migrations.RunPython.noop),
    ]
