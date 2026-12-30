from django.conf import settings
from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import Plan, Subscription


@receiver(post_save, sender=settings.AUTH_USER_MODEL)
def create_free_subscription(sender, instance, created, raw=False, using="default", **kwargs):
    if created and not raw:
        plan = Plan.objects.using(using).get(slug="gratis")
        Subscription.objects.using(using).get_or_create(
            user_id=instance.pk,
            defaults={"plan": plan, "status": Subscription.Status.ACTIVE, "price_amount_minor": 0},
        )


@receiver(post_save, sender="questions.UserAnswer")
def settle_referrals(sender, instance, created, raw=False, **kwargs):
    if created and not raw:
        from .referrals import settle
        # Uma falha na recompensa nunca pode impedir o aluno de responder.
        transaction.on_commit(lambda: settle(instance.user), robust=True)
