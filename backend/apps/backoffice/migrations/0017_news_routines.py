from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.db import migrations
from django.utils import timezone


def seed(apps, schema_editor):
    routines = apps.get_model("backoffice", "OperationalRoutine").objects.using(schema_editor.connection.alias)
    schedules = apps.get_model("backoffice", "RoutineSchedule").objects.using(schema_editor.connection.alias)
    zone = ZoneInfo("America/Sao_Paulo")
    tomorrow = timezone.now().astimezone(zone).date() + timedelta(days=1)
    for key, name, at in [("sync_sources", "Buscar concursos e notícias", time(5)),
                          ("archive_old_news", "Arquivar notícias antigas", time(5, 30))]:
        routines.get_or_create(key=key)
        schedules.get_or_create(routine_id=key, name=name, defaults=dict(
            enabled=True, frequency="daily", interval_minutes=1440, time_of_day=at,
            timezone_name="America/Sao_Paulo", next_run_at=datetime.combine(tomorrow, at, tzinfo=zone)))


class Migration(migrations.Migration):
    dependencies = [("backoffice", "0016_billing_routines")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
