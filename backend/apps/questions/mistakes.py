"""Caderno de erros: montado sozinho a partir das respostas do aluno.

A questão entra quando ele erra e sai depois de acertá-la em dois dias diferentes,
sem errar de novo. Acertar logo depois de ler a explicação não prova que aprendeu,
por isso o segundo acerto só vale em outro dia.
"""
from collections import defaultdict

from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import Question, UserAnswer
from .visibility import VISIBLE_STATUS, visible

DAYS_TO_LEARN = 2


def _states(user) -> dict[int, str]:
    """Situação de cada questão já errada: redo (refazer), waiting (volta amanhã) ou learned."""
    wrong = UserAnswer.objects.filter(user=user, is_correct=False, question__status=VISIBLE_STATUS).values("question_id")
    right_days = {}
    answers = UserAnswer.objects.filter(user=user, question_id__in=wrong).order_by("created_at", "id")
    for question_id, is_correct, created_at in answers.values_list("question_id", "is_correct", "created_at"):
        if not is_correct:
            right_days[question_id] = set()
        elif question_id in right_days:  # Acertos antes do primeiro erro não contam.
            right_days[question_id].add(timezone.localtime(created_at).date())
    today = timezone.localdate()
    return {question_id: "learned" if len(days) >= DAYS_TO_LEARN else "waiting" if today in days else "redo"
            for question_id, days in right_days.items()}


def ids_to_redo(user) -> list[int]:
    return [question_id for question_id, state in _states(user).items() if state == "redo"]


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def mistakes_view(request):
    states = _states(request.user)
    totals = {state: sum(value == state for value in states.values()) for state in ("redo", "waiting", "learned")}
    groups = defaultdict(lambda: defaultdict(int))
    redo = [question_id for question_id, state in states.items() if state == "redo"]
    for discipline, topic in visible(Question.objects.filter(pk__in=redo)).values_list("discipline", "topic"):
        groups[discipline][topic] += 1
    disciplines = [{"name": name, "total": sum(topics.values()),
                    "topics": sorted(({"name": topic, "total": total} for topic, total in topics.items() if topic), key=lambda item: (-item["total"], item["name"]))}
                   for name, topics in groups.items()]
    return Response({**totals, "disciplines": sorted(disciplines, key=lambda item: (-item["total"], item["name"]))})
