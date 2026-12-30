"""Teste gratuito: acesso local e temporário, sem cobrança, uma vez por aluno."""
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.backoffice.audit import log
from .checkout import lock_user, managed, pending_checkout
from .models import PaymentEvent, Subscription
from .services import user_plan_slug
from .stripe_gateway import BillingConflict

TRIALING = "trialing"


def on_trial(sub):
    """Teste vigente. Não é período pago, então nunca impede uma compra."""
    return bool(sub and sub.gateway == "local" and sub.provider_status == TRIALING
                and sub.current_period_end and sub.current_period_end > timezone.now())


def trial_available(user, sub):
    if sub and (sub.trial_used_at or managed(sub)):
        return False
    return (user_plan_slug(user) == "gratis"
            and not PaymentEvent.objects.filter(user=user, type__in=["payment.succeeded", "subscription.renewed"]).exists())


def start_trial(user, plan, *, request=None):
    with transaction.atomic():
        lock_user(user.pk)
        sub = Subscription.objects.filter(user=user).first()
        if not plan.trial_days or not plan.monthly_price:
            raise BillingConflict("Este plano não oferece período de teste.")
        if pending_checkout(user.pk):
            raise BillingConflict("Há um checkout pendente. Encerre-o antes de iniciar o teste.")
        if not trial_available(user, sub):
            raise BillingConflict("O teste gratuito vale uma vez, para quem ainda não assinou um plano.")
        now = timezone.now()
        sub, _ = Subscription.objects.update_or_create(user=user, defaults={
            "plan": plan, "cycle": "mensal", "status": "active", "gateway": "local", "checkout_id": "",
            "provider_subscription_id": "", "provider_status": TRIALING, "provider_price_id": "",
            "price_amount_minor": 0, "currency": "brl", "cancel_at_period_end": False,
            "current_period_end": now + timedelta(days=plan.trial_days), "trial_used_at": now,
        })
        log(request, actor=user, action="subscription.trial_started", resource_type="subscription", resource_id=sub.pk,
            after={"plan": plan.slug, "current_period_end": sub.current_period_end})
    return sub
