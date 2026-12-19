import os
from celery import Celery

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
app = Celery("conectado")
app.config_from_object("django.conf:settings", namespace="CELERY")


@app.task(name="routines.dispatch")
def run_routine(key):
    from apps.backoffice.routines import dispatch
    return dispatch([key])


app.conf.beat_schedule = {"routine-tick": {"task": "routines.tick", "schedule": 60, "options": {"expires": 60}}}


@app.task(name="routines.tick")
def tick():
    from apps.backoffice.routines import CATALOG
    for key in CATALOG:
        run_routine.apply_async(args=[key], expires=60)
