from datetime import timedelta

from django.db import migrations
from django.utils import timezone


def seed(apps, schema_editor):
    routines = apps.get_model("backoffice", "OperationalRoutine").objects.using(schema_editor.connection.alias)
    schedules = apps.get_model("backoffice", "RoutineSchedule").objects.using(schema_editor.connection.alias)
    routines.get_or_create(key="check_ai_balance")
    schedules.get_or_create(routine_id="check_ai_balance", name="Conferir saldo da IA", defaults=dict(
        enabled=True, frequency="interval", interval_minutes=60, timezone_name="America/Sao_Paulo",
        next_run_at=timezone.now() + timedelta(minutes=5)))


class Migration(migrations.Migration):
    dependencies = [("backoffice", "0018_push_reminders_routine")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
