from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0007_profile_avatar_preset_onboarding_completed")]

    operations = [migrations.AddField(model_name="profile", name="use_preset_as_profile", field=models.BooleanField(default=False))]
