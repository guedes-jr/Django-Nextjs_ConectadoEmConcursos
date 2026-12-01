from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("workspace", "0004_examsubmission_conversion"), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [migrations.CreateModel(name="MentalSession", fields=[
        ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
        ("operation", models.CharField(max_length=24)), ("mode", models.CharField(max_length=16)),
        ("level", models.PositiveSmallIntegerField(default=1)), ("correct", models.PositiveIntegerField(default=0)),
        ("wrong", models.PositiveIntegerField(default=0)), ("streak", models.PositiveIntegerField(default=0)),
        ("best_streak", models.PositiveIntegerField(default=0)), ("xp", models.PositiveIntegerField(default=0)),
        ("question", models.JSONField(blank=True, default=dict)), ("question_started_at", models.DateTimeField(blank=True, null=True)),
        ("created_at", models.DateTimeField(auto_now_add=True)), ("finished_at", models.DateTimeField(blank=True, null=True)),
        ("user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="mental_sessions", to=settings.AUTH_USER_MODEL)),
    ])]
