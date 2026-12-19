from django.utils import timezone
from apps.billing.models import Subscription


# `None` significa sem limite. `questions_daily` conta questões novas distintas por dia:
# refazer uma questão já respondida não consome o limite (apps.questions.limits).
PLAN_CAPABILITIES = {
    "gratis": {
        "questions_daily": 5, "chat_daily": 3, "ai_provider": False, "advanced_tools": False,
        "full_exam": False, "flashcards_max": 20, "notebooks_max": 2,
    },
    "padrao": {
        "questions_daily": None, "chat_daily": 50, "ai_provider": True, "advanced_tools": False,
        "full_exam": True, "flashcards_max": None, "notebooks_max": None,
    },
    "avancado": {
        "questions_daily": None, "chat_daily": 200, "ai_provider": True, "advanced_tools": True,
        "full_exam": True, "flashcards_max": None, "notebooks_max": None,
    },
}

UPGRADE_HINT = "Assine um plano para continuar."


def user_plan_slug(user):
    subscription = Subscription.objects.filter(
        user=user, status=Subscription.Status.ACTIVE
    ).select_related("plan").first()
    if not subscription:
        return "gratis"
    if subscription.current_period_end and subscription.current_period_end <= timezone.now():
        return "gratis"
    if subscription.gateway != "local" and not subscription.current_period_end:
        return "gratis"
    return subscription.plan.slug


def capabilities_for(user):
    slug = user_plan_slug(user)
    return {"plan": slug, **PLAN_CAPABILITIES.get(slug, PLAN_CAPABILITIES["gratis"])}
