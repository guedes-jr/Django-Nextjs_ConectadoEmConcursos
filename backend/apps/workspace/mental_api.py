from django.db import transaction
import random
from decimal import Decimal, InvalidOperation

from django.db.models import Avg, Count, Max, Q, Sum
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .mental_engine import calcular_xp, gerar_questao
from .models import MentalAttempt, MentalLearnedQuestion, MentalProgress, MentalSession

OPERATIONS = {"soma", "subtracao", "multiplicacao", "divisao", "sobrevivencia", "tabuada", "tabuada_inversa"}
MODES = {"tranquilo": 0, "velocidade": 15, "brutal": 8}
LEVEL_TARGET = 5


def time_limit(session):
    base = MODES[session.mode]
    return max(3, base - session.correct // 5) if base and session.operation == "sobrevivencia" else base


def serialize(session):
    return {"id": session.id, "operation": session.operation, "mode": session.mode, "level": session.level,
            "correct": session.correct, "wrong": session.wrong, "streak": session.streak,
            "best_streak": session.best_streak, "xp": session.xp, "finished": bool(session.finished_at)}


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def summary(request):
    sessions = MentalSession.objects.filter(user=request.user)
    totals = sessions.aggregate(xp=Sum("xp"), correct=Sum("correct"), games=Count("id", filter=Q(finished_at__isnull=False)))
    records = {row["operation"]: row["best"] for row in sessions.filter(finished_at__isnull=False).values("operation").annotate(best=Max("correct"))}
    progress = {p.operation: {"level": p.level, "correct_in_level": p.correct_in_level} for p in MentalProgress.objects.filter(user=request.user)}
    return Response({"xp": totals["xp"] or 0, "correct": totals["correct"] or 0, "games": totals["games"], "records": records, "progress": progress})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def start(request):
    operation, mode = request.data.get("operation"), request.data.get("mode")
    if operation not in OPERATIONS or mode not in MODES:
        return Response({"detail": "Modalidade ou modo inválido."}, status=400)
    progress = MentalProgress.objects.filter(user=request.user, operation=operation).first()
    level = progress.level if progress and operation != "sobrevivencia" else 1
    return Response(serialize(MentalSession.objects.create(user=request.user, operation=operation, mode=mode, level=level)), status=201)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@transaction.atomic
def question(request, session_id):
    session = MentalSession.objects.select_for_update().filter(id=session_id, user=request.user).first()
    if not session or session.finished_at:
        return Response({"detail": "Partida indisponível."}, status=404)
    if not session.question:
        if session.operation != "sobrevivencia":
            progress = MentalProgress.objects.filter(user=request.user, operation=session.operation).first()
            if progress:
                session.level = progress.level
        pending = MentalLearnedQuestion.objects.filter(user=request.user, mastered=False)
        if session.operation != "sobrevivencia":
            pending = pending.filter(operation=session.operation)
        learned = pending.order_by("updated_at").first() if session.attempts.count() >= 2 and random.random() < .25 else None
        session.question = {**learned.question, "review_id": learned.id} if learned else gerar_questao(session.operation, session.level)
        session.question_started_at = timezone.now()
        session.save(update_fields=["question", "question_started_at", "level"])
    limit = time_limit(session)
    remaining = max(0, limit - (timezone.now() - session.question_started_at).total_seconds()) if limit else None
    return Response({"expression": session.question["expressao"], "hint": session.question.get("dica", ""), "started_at": session.question_started_at, "review": bool(session.question.get("review_id")), "time_limit": limit, "remaining_seconds": remaining})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@transaction.atomic
def answer(request, session_id):
    session = MentalSession.objects.select_for_update().filter(id=session_id, user=request.user, finished_at__isnull=True).first()
    if not session or not session.question or not session.question_started_at:
        return Response({"detail": "Nenhuma questão ativa."}, status=400)
    try:
        value = Decimal(str(request.data.get("answer", "")).strip().replace(",", "."))
        if not value.is_finite():
            value = None
    except (InvalidOperation, ValueError, TypeError):
        value = None
    elapsed = max(0, (timezone.now() - session.question_started_at).total_seconds())
    limit = time_limit(session)
    timeout = bool(limit and elapsed > limit)
    learn = request.data.get("learn") is True
    if timeout:
        learn = False
    if value is None and not learn and not timeout:
        return Response({"detail": "Informe uma resposta numérica válida."}, status=400)
    correct = not timeout and not learn and value == Decimal(str(session.question["resposta"]))
    xp = 2 if learn else calcular_xp(elapsed, correct, session.mode)
    session.xp += xp
    if correct:
        session.correct += 1
        session.streak += 1
        session.best_streak = max(session.best_streak, session.streak)
        if session.operation == "sobrevivencia":
            session.level = min(100, 1 + session.correct // LEVEL_TARGET)
        else:
            progress, _ = MentalProgress.objects.select_for_update().get_or_create(user=request.user, operation=session.operation)
            if session.level == progress.level:
                progress.correct_in_level += 1
                if progress.correct_in_level >= LEVEL_TARGET and progress.level < 100:
                    progress.level += 1
                    progress.correct_in_level = 0
                elif progress.level == 100:
                    progress.correct_in_level = min(LEVEL_TARGET, progress.correct_in_level)
                progress.save()
            session.level = progress.level
    elif not learn:
        session.wrong += 1
        session.streak = 0
    else:
        session.streak = 0
    operation = session.question.get("operacao", session.operation)
    if learn:
        learned, created = MentalLearnedQuestion.objects.get_or_create(user=request.user, operation=operation, expression=session.question["expressao"], defaults={"question": session.question})
        if not created:
            learned.question = session.question
            learned.mastered = False
            learned.times_requested += 1
            learned.save(update_fields=["question", "mastered", "times_requested", "updated_at"])
    elif correct:
        MentalLearnedQuestion.objects.filter(user=request.user, operation=operation, expression=session.question["expressao"], mastered=False).update(mastered=True)
    MentalAttempt.objects.create(session=session, operation=operation, outcome="learn" if learn else "correct" if correct else "wrong", elapsed_seconds=elapsed)
    result = {"correct": correct, "timeout": timeout, "xp_gained": xp, "answer": session.question["resposta"], "steps": session.question.get("passos", {}), "explanation": session.question.get("explicacao", "")}
    session.question = {}
    session.question_started_at = None
    if not correct and not learn and session.operation == "sobrevivencia":
        session.finished_at = timezone.now()
    session.save()
    return Response({**result, "session": serialize(session)})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@transaction.atomic
def finish(request, session_id):
    session = MentalSession.objects.select_for_update().filter(id=session_id, user=request.user).first()
    if not session:
        return Response({"detail": "Partida não encontrada."}, status=404)
    if not session.finished_at:
        session.finished_at = timezone.now()
        session.question = {}
        session.save(update_fields=["finished_at", "question"])
    return Response(serialize(session))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def ranking(request):
    operation, mode = request.query_params.get("operation", "soma"), request.query_params.get("mode", "velocidade")
    if operation not in OPERATIONS or mode not in MODES:
        return Response({"detail": "Filtro inválido."}, status=400)
    rows = MentalSession.objects.filter(operation=operation, mode=mode, finished_at__isnull=False, user__is_active=True, user__profile__show_in_ranking=True).values("user_id", "user__username", "user__profile__avatar_preset").annotate(points=Max("correct"), xp=Sum("xp")).order_by("-points", "-xp", "user_id")[:50]
    return Response(list(rows))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def diagnostic(request):
    attempts = MentalAttempt.objects.filter(session__user=request.user)
    rows = list(attempts.values("operation", "outcome").annotate(count=Count("id")))
    stats = {op: {"correct": 0, "wrong": 0, "learn": 0} for op in OPERATIONS}
    for row in rows:
        if row["operation"] in stats and row["outcome"] in stats[row["operation"]]:
            stats[row["operation"]][row["outcome"]] = row["count"]
    performance = []
    for operation in ("soma", "subtracao", "multiplicacao", "divisao", "tabuada", "tabuada_inversa"):
        values = stats[operation]
        total = sum(values.values())
        rate = int(values["correct"] * 100 / total) if total else None
        status = "Não treinada" if rate is None else "Base forte" if rate >= 85 and values["learn"] <= 1 else "Em evolução" if rate >= 60 else "Reforçar base"
        performance.append({"operation": operation, **values, "rate": rate, "status": status})
    totals = attempts.aggregate(total=Count("id"), average=Avg("elapsed_seconds"))
    learned = MentalLearnedQuestion.objects.filter(user=request.user)
    return Response({"performance": performance, "total": totals["total"], "average_seconds": totals["average"], "pending": learned.filter(mastered=False).count(), "mastered": learned.filter(mastered=True).count()})
