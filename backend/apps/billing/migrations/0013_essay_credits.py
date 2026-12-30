from django.db import migrations, models


def advanced_credits(apps, schema_editor):
    apps.get_model("billing", "Plan").objects.filter(slug__startswith="avancado").update(essays_monthly=10)


class Migration(migrations.Migration):

    dependencies = [
        ('billing', '0012_referrals'),
    ]

    operations = [
        migrations.AddField(
            model_name='plan',
            name='essays_monthly',
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.RunPython(advanced_credits, migrations.RunPython.noop),
    ]
