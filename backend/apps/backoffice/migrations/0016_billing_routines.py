from datetime import time
from django.db import migrations
from django.utils import timezone


def seed(apps, schema_editor):
    routines = apps.get_model("backoffice", "OperationalRoutine").objects.using(schema_editor.connection.alias)
    schedules = apps.get_model("backoffice", "RoutineSchedule").objects.using(schema_editor.connection.alias)
    for key, name, minutes in [("asaas_renewals", "Gerar renovações Asaas", 60),
                               ("reconcile_payments", "Conciliar pagamentos", 720)]:
        routines.get_or_create(key=key)
        schedules.get_or_create(routine_id=key, name=name, defaults=dict(enabled=True,
            frequency="interval", interval_minutes=minutes, time_of_day=time(0),
            timezone_name="America/Fortaleza", next_run_at=timezone.now()))


class Migration(migrations.Migration):
    dependencies = [("backoffice", "0015_routineschedule_removed_at"), ("billing", "0009_asaas")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
