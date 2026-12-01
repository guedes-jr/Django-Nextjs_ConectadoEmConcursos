from django.conf import settings
from django.db import models


class Profile(models.Model):
    AVATAR_PRESET_CHOICES = (
        ("student-blue", "Estudante azul"),
        ("student-sky", "Estudante céu"),
        ("student-gold", "Estudante dourado"),
        ("student-navy", "Estudante marinho"),
        ("student-green", "Estudante verde"),
        ("student-purple", "Estudante roxo"),
        ("student-space", "Estudante espacial"),
        ("student-pink", "Estudante rosa"),
        ("student-brown", "Estudante castanho"),
        ("student-lilac", "Estudante lilás"),
    )
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="profile",
    )
    avatar = models.ImageField(upload_to="avatars/", null=True, blank=True)
    avatar_preset = models.CharField(max_length=32, choices=AVATAR_PRESET_CHOICES, blank=True)
    use_preset_as_profile = models.BooleanField(default=False)
    onboarding_completed = models.BooleanField(default=False)
    phone = models.CharField(max_length=20, blank=True)
    state = models.CharField(max_length=2, blank=True)
    city = models.CharField(max_length=100, blank=True)
    profession = models.CharField(max_length=120, blank=True)
    target_role = models.CharField(max_length=120, blank=True)
    study_hours_per_day = models.PositiveSmallIntegerField(default=0)
    disciplines = models.JSONField(default=list, blank=True)
    is_public = models.BooleanField(default=True)
    show_in_ranking = models.BooleanField(default=True)

    def __str__(self) -> str:
        return f"Profile({self.user_id})"
