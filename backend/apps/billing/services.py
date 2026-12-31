from django.utils import timezone
from apps.billing.models import Plan, Subscription


# Limites definidos em cada plano (`Plan`). `None` significa sem limite.
# `questions_daily` conta questões novas distintas por dia: refazer uma questão
# já respondida não consome o limite (apps.questions.limits).
CAPABILITY_FIELDS = (
    "questions_daily", "chat_daily", "ai_provider", "advanced_tools",
    "full_exam", "flashcards_max", "notebooks_max",
    "syllabus_progress", "essays_monthly",
)

UPGRADE_HINT = "Assine um plano para continuar."


def plan_capabilities(plan):
    return {field: getattr(plan, field) for field in CAPABILITY_FIELDS}


def paid_or_granted_plan(user):
    """O plano com acesso vigente, ou `None` quando vale o gratuito."""
    subscription = Subscription.objects.filter(
        user=user, status=Subscription.Status.ACTIVE
    ).select_related("plan").first()
    if not subscription:
        return None
    if subscription.next_starts_at:
        from .changes import promote
        subscription = promote(subscription)
    if subscription.current_period_end and subscription.current_period_end <= timezone.now():
        return None
    if subscription.gateway != "local" and not subscription.current_period_end:
        return None
    return subscription.plan


def can_subscribe(user):
    """Está no gratuito e há compra aberta: mostra "Assinar agora" no topo."""
    from .configuration import current
    plan = paid_or_granted_plan(user)
    return bool((plan is None or plan.slug == "gratis") and current()["enabled"])


def plan_ending(user):
    """Fim do período comprado ou do teste: de 5 dias antes até 7 depois. Nada disso renova sozinho."""
    from .trials import TRIALING
    sub = Subscription.objects.filter(user=user, status=Subscription.Status.ACTIVE, current_period_end__isnull=False).select_related("plan").first()
    if not sub or sub.cancel_at_period_end or sub.next_starts_at or not (sub.gateway in ("efi", "asaas") or sub.provider_status == TRIALING):
        return None
    ended = sub.current_period_end <= timezone.now()
    days = (timezone.localdate(sub.current_period_end) - timezone.localdate()).days
    if not -7 <= days <= 5:
        return None
    return {"plan": sub.plan.name, "days": days, "ended": ended, "trial": sub.provider_status == TRIALING,
            "ends_at": sub.current_period_end}


def user_plan_slug(user):
    plan = paid_or_granted_plan(user)
    return plan.slug if plan else "gratis"


def capabilities_for(user):
    plan = paid_or_granted_plan(user) or Plan.objects.filter(slug="gratis").first() or Plan(slug="gratis")
    return {"plan": plan.slug, **plan_capabilities(plan)}
