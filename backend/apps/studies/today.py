"""O que estudar hoje: até quatro tarefas, por regras fixas e nesta ordem.

1. revisões vencidas; 2. cronograma de hoje; 3. ponto fraco; 4. assunto novo do edital.
"""
from datetime import timedelta

from django.db.models import Count, Q
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.billing.services import capabilities_for
from apps.questions.models import QuestionReview, UserAnswer
from apps.questions.visibility import VISIBLE_STATUS, visible

from .models import StudyBlock, StudyPlan
from .syllabus_api import current_target, published_syllabi, target_payload
from .syllabus_progress import REINFORCE_ACCURACY, REINFORCE_QUESTIONS, syllabus_items
from .views import _generate

MAX_TASKS = 4
DEFAULT_MINUTES = 60
MINUTES_PER_QUESTION = 2
PRACTICE_QUESTIONS = 10


def _task(kind, minutes, **extra):
    return {"kind": kind, "minutes": minutes, "discipline": None, "topic": None, "plan": None,
            "block_kind": None, "questions": None, "accuracy": None, "total": None, "syllabus": None, **extra}


def _review_task(user, budget):
    due = QuestionReview.objects.filter(user=user, question__status=VISIBLE_STATUS).filter(
        Q(is_marked=True) | Q(next_review_at__lte=timezone.now())).count()
    if not due:
        return None
    # Um acúmulo grande de revisões não pode tomar o dia inteiro.
    amount = min(due, max(5, budget // 2 // MINUTES_PER_QUESTION))
    return _task("review", amount * MINUTES_PER_QUESTION, questions=amount, total=due)


def _plan_tasks(plans, today, answered_today):
    tasks = []
    for plan in plans:
        if not plan.blocks.filter(date__gte=today).exists():
            _generate(plan, today)
        for block in plan.blocks.filter(date=today, status=StudyBlock.Status.PENDING):
            if block.kind == StudyBlock.Kind.QUESTIONS and answered_today.get(block.discipline, 0) >= PRACTICE_QUESTIONS:
                continue  # Mesma regra que conclui o bloco na página do plano.
            tasks.append(_task("plan", block.planned_minutes, discipline=block.discipline, plan=plan.id, block_kind=block.kind))
    return tasks


def _weak_discipline(user, today, answered_today, only):
    rows = UserAnswer.objects.filter(user=user, created_at__date__gte=today - timedelta(days=29), question__status=VISIBLE_STATUS)
    if only:
        rows = rows.filter(question__discipline__in=only)
    weakest = None
    for row in rows.values("question__discipline").annotate(total=Count("id"), correct=Count("id", filter=Q(is_correct=True))).order_by("question__discipline"):
        accuracy = round(row["correct"] * 100 / row["total"])
        if (row["total"] >= REINFORCE_QUESTIONS and accuracy < REINFORCE_ACCURACY
                and answered_today.get(row["question__discipline"], 0) < PRACTICE_QUESTIONS
                and (weakest is None or accuracy < weakest[1])):
            weakest = (row["question__discipline"], accuracy)
    return weakest


def _practice(kind, **extra):
    return _task(kind, PRACTICE_QUESTIONS * MINUTES_PER_QUESTION, questions=PRACTICE_QUESTIONS, **extra)


def build_today(user):
    today = timezone.localdate()
    plans = [plan for plan in StudyPlan.objects.filter(user=user, active=True) if not plan.exam_date or plan.exam_date >= today]
    budget = max((plan.minutes_per_day for plan in plans), default=DEFAULT_MINUTES)
    answers = UserAnswer.objects.filter(user=user, created_at__date=today)
    answered_today = dict(answers.values_list("question__discipline").annotate(total=Count("id")).order_by())
    topics_today = {(discipline, topic): total for discipline, topic, total in answers.exclude(question__topic="").values_list(
        "question__discipline", "question__topic").annotate(total=Count("id")).order_by()}
    target = current_target(user)

    review = _review_task(user, budget)
    planned = _plan_tasks(plans, today, answered_today)
    weak = new = None
    linked = set()
    if target:
        paid = capabilities_for(user)["syllabus_progress"]
        items = syllabus_items(target.syllabus, user, with_progress=paid)
        linked = {topic["discipline"] for item in items for topic in item["topics"]}
        for item in items if paid else ():
            topic = max(item["topics"], key=lambda entry: entry["questions"], default=None)
            if not topic or not topic["questions"] or topics_today.get((topic["discipline"], topic["name"]), 0) >= PRACTICE_QUESTIONS:
                continue
            details = {"discipline": topic["discipline"], "topic": topic["name"], "syllabus": target.syllabus_id}
            if item["status"] == "reinforce" and (weak is None or item["accuracy"] < weak["accuracy"]):
                weak = _practice("weak", accuracy=item["accuracy"], **details)
            elif item["status"] == "not_started" and new is None:
                new = _practice("new_topic", **details)
    if weak is None and (row := _weak_discipline(user, today, answered_today, linked)):
        weak = _practice("weak", discipline=row[0], accuracy=row[1])

    # A primeira tarefa entra sempre; as demais, enquanto couberem no tempo do dia.
    tasks, used, left_blocks = [], 0, 0
    for task in [review, *planned, weak, new]:
        if task is None:
            continue
        if len(tasks) < MAX_TASKS and (not tasks or used + task["minutes"] <= budget):
            tasks.append(task)
            used += task["minutes"]
        elif task["kind"] == "plan":
            left_blocks += 1
    if not tasks and sum(answered_today.values()) < PRACTICE_QUESTIONS and visible().exists():
        tasks.append(_practice("start"))
    return {"minutes": budget, "planned_minutes": sum(task["minutes"] for task in tasks), "tasks": tasks,
            "left_blocks": left_blocks, "answered_today": sum(answered_today.values()), "has_plan": bool(plans),
            "target": target_payload(target), "syllabi_available": published_syllabi().exists()}


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def today_view(request):
    return Response(build_today(request.user))
