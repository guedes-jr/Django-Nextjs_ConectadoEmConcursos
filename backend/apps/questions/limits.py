"""Limite diário de questões por plano.

Conta questões novas e distintas: refazer uma questão que o aluno já respondeu
(hoje ou antes) não consome o limite.
"""

from django.utils import timezone

from apps.billing.services import capabilities_for

from .models import UserAnswer


def used_today(user) -> int:
    today = timezone.localdate()
    answered_before = UserAnswer.objects.filter(user=user, created_at__date__lt=today).values("question_id")
    return (
        UserAnswer.objects.filter(user=user, created_at__date=today)
        .exclude(question_id__in=answered_before)
        .values("question_id").distinct().count()
    )


def new_question_ids(user, question_ids) -> set[int]:
    """As questões da lista que o aluno ainda não respondeu."""
    ids = set(question_ids)
    seen = UserAnswer.objects.filter(user=user, question_id__in=ids).values_list("question_id", flat=True)
    return ids - set(seen)


def remaining_today(user) -> int | None:
    """Questões novas que ainda cabem no dia, ou `None` se o plano não limita."""
    limit = capabilities_for(user)["questions_daily"]
    if limit is None:
        return None
    return max(0, limit - used_today(user))


def limit_message(user) -> str:
    limit = capabilities_for(user)["questions_daily"]
    return f"Limite diário de {limit} questões novas atingido para seu plano. Assine um plano para continuar."
