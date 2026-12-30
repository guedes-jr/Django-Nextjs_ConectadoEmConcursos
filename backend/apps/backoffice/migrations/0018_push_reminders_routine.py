from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.db import migrations
from django.utils import timezone


def seed(apps, schema_editor):
    routines = apps.get_model("backoffice", "OperationalRoutine").objects.using(schema_editor.connection.alias)
    schedules = apps.get_model("backoffice", "RoutineSchedule").objects.using(schema_editor.connection.alias)
    zone = ZoneInfo("America/Sao_Paulo")
    tomorrow = timezone.now().astimezone(zone).date() + timedelta(days=1)
    routines.get_or_create(key="send_push_reminders")
    schedules.get_or_create(routine_id="send_push_reminders", name="Enviar avisos no celular", defaults=dict(
        enabled=True, frequency="daily", interval_minutes=1440, time_of_day=time(9),
        timezone_name="America/Sao_Paulo", next_run_at=datetime.combine(tomorrow, time(9), tzinfo=zone)))


class Migration(migrations.Migration):
    dependencies = [("backoffice", "0017_news_routines")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
