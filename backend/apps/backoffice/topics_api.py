"""Lista de assuntos por disciplina e revisão das sugestões da IA."""
from django.db import transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.questions.classification import ClassificationUnavailable, classify_batch, estimate, unclassified
from apps.questions.models import Question, Topic, TopicSuggestion
from apps.questions.naming import normalize_discipline, normalize_topic
from apps.questions.rich_text import plain_text
from .audit import log as audit_log
from .permissions import Administrator, EditorialAccess, ReviewAccess, has_role

PAGE_SIZE = 20


def _discipline(value):
    return (normalize_discipline(str(value or "").strip()) or "")[:100]


def _payload(topic, counts):
    return {"id": topic.id, "discipline": topic.discipline, "name": topic.name, "is_active": topic.is_active,
            "questions": counts.get((topic.discipline, topic.name), 0), "syllabus_items": getattr(topic, "items_total", 0)}


def _find(discipline, name, exclude=None):
    """Comparação sem diferença de caixa, inclusive com acentos (o SQLite só ignora a caixa em ASCII)."""
    rows = Topic.objects.filter(discipline=discipline).exclude(pk=exclude)
    return next((topic for topic in rows if topic.name.casefold() == name.casefold()), None)


@api_view(["GET", "POST"])
@permission_classes([EditorialAccess])
def topics(request):
    if request.method == "POST":
        discipline = _discipline(request.data.get("discipline"))
        names = request.data.get("names")
        if not discipline:
            return Response({"discipline": "Informe a disciplina."}, status=400)
        if request.data.get("from_questions") is True:
            names = list(Question.objects.filter(discipline=discipline).exclude(topic="").values_list("topic", flat=True).distinct().order_by("topic"))
        if not isinstance(names, list) or len(names) > 500 or not all(isinstance(name, str) for name in names):
            return Response({"names": "Informe um assunto por linha."}, status=400)
        created = []
        with transaction.atomic():
            for name in filter(None, map(normalize_topic, names)):
                if not _find(discipline, name):
                    created.append(Topic.objects.create(discipline=discipline, name=name))
            if created:
                audit_log(request, action="topics.created", resource_type="topic", after={"discipline": discipline, "names": [topic.name for topic in created]})
        return Response({"created": len(created)}, status=201)
    discipline = request.query_params.get("discipline", "").strip()
    questions = Question.objects.exclude(status=Question.Status.REJECTED)
    if request.query_params.get("options") == "1":
        rows = Topic.objects.filter(is_active=True)
        return Response({"results": list(rows.values("id", "discipline", "name"))})
    names = {row["discipline"]: {"discipline": row["discipline"], "questions": row["total"], "unclassified": 0, "topics": 0}
             for row in questions.values("discipline").annotate(total=Count("id")).order_by("discipline")}
    for row in questions.filter(topic="").values("discipline").annotate(total=Count("id")).order_by():
        names[row["discipline"]]["unclassified"] = row["total"]
    for row in Topic.objects.values("discipline").annotate(total=Count("id")).order_by():
        names.setdefault(row["discipline"], {"discipline": row["discipline"], "questions": 0, "unclassified": 0, "topics": 0})["topics"] = row["total"]
    results = []
    if discipline:
        counts = {(discipline, row["topic"]): row["total"] for row in questions.filter(discipline=discipline).exclude(topic="")
                  .values("topic").annotate(total=Count("id")).order_by()}
        results = [_payload(topic, counts) for topic in Topic.objects.filter(discipline=discipline).annotate(items_total=Count("syllabus_items"))]
        known = {row["name"] for row in results}
        outside = sorted(name for _, name in counts if name not in known)
    else:
        outside = []
    return Response({"disciplines": sorted(names.values(), key=lambda row: row["discipline"].casefold()), "results": results, "outside_list": outside,
                     "permissions": {"can_edit": has_role(request.user, "admin", "editor"), "can_review": has_role(request.user, "admin", "reviewer"),
                                     "can_classify": has_role(request.user, "admin")}})


@api_view(["PATCH", "DELETE"])
@permission_classes([EditorialAccess])
@transaction.atomic
def topic_detail(request, pk):
    topic = get_object_or_404(Topic.objects.select_for_update(), pk=pk)
    linked = Question.objects.filter(discipline=topic.discipline, topic=topic.name)
    before = {"name": topic.name, "is_active": topic.is_active}
    if request.method == "DELETE":
        if linked.exists() or topic.syllabus_items.exists():
            return Response({"detail": "Este assunto está em uso. Desative-o para preservar questões e editais."}, status=409)
        topic.delete()
        audit_log(request, action="topic.deleted", resource_type="topic", resource_id=pk, before=before)
        return Response(status=204)
    if "name" in request.data:
        name = normalize_topic(request.data["name"])
        if not name:
            return Response({"name": "Informe o nome do assunto."}, status=400)
        if _find(topic.discipline, name, exclude=topic.pk):
            return Response({"name": "Já existe um assunto com esse nome na disciplina."}, status=400)
        if name != topic.name:
            linked.update(topic=name)  # As questões acompanham o novo nome.
            topic.name = name
    if isinstance(request.data.get("is_active"), bool):
        topic.is_active = request.data["is_active"]
    topic.save()
    audit_log(request, action="topic.updated", resource_type="topic", resource_id=pk, before=before, after={"name": topic.name, "is_active": topic.is_active})
    return Response({"id": topic.id, "name": topic.name, "is_active": topic.is_active})


@api_view(["GET", "POST"])
@permission_classes([Administrator])
def classification(request):
    """GET calcula a estimativa; POST envia um único lote à IA."""
    source = request.query_params if request.method == "GET" else request.data
    discipline = str(source.get("discipline", "")).strip()
    if not discipline:
        return Response({"discipline": "Escolha uma disciplina."}, status=400)
    if request.method == "GET":
        return Response(estimate(discipline))
    try:
        result = classify_batch(discipline)
    except ClassificationUnavailable as exc:
        return Response({"detail": str(exc)}, status=503)
    audit_log(request, action="topics.classification_batch", resource_type="topic", after={"discipline": discipline, **result})
    return Response(result)


@api_view(["GET", "POST"])
@permission_classes([ReviewAccess])
def suggestions(request):
    if request.method == "GET":
        discipline = request.query_params.get("discipline", "").strip()
        rows = TopicSuggestion.objects.filter(question__discipline=discipline).select_related("question", "topic")
        pending = rows.filter(status=TopicSuggestion.Status.PENDING).order_by("topic__name", "id")
        return Response({"count": pending.count(), "no_match": rows.filter(status=TopicSuggestion.Status.NO_MATCH, question__topic="").count(),
                         "remaining": unclassified(discipline).count(),
                         "results": [{"id": row.id, "question": row.question_id, "statement": plain_text(row.question.statement)[:400],
                                      "topic": row.topic_id} for row in pending[:PAGE_SIZE]]})
    approve, reject = request.data.get("approve", []), request.data.get("reject", [])
    if not isinstance(approve, list) or not isinstance(reject, list) or not (approve or reject):
        return Response({"detail": "Selecione ao menos uma sugestão."}, status=400)
    try:
        chosen = {int(row["id"]): int(row["topic"]) for row in approve}
        rejected = {int(value) for value in reject} - set(chosen)
    except (KeyError, TypeError, ValueError):
        return Response({"detail": "Sugestões inválidas."}, status=400)
    now, approved, skipped = timezone.now(), 0, 0
    with transaction.atomic():
        rows = TopicSuggestion.objects.select_for_update().filter(status=TopicSuggestion.Status.PENDING, pk__in=[*chosen, *rejected]).select_related("question")
        allowed = {topic.id: topic for topic in Topic.objects.filter(pk__in=chosen.values(), is_active=True)}
        for row in rows:
            row.reviewed_by, row.reviewed_at = request.user, now
            if row.pk in rejected:
                row.status = TopicSuggestion.Status.REJECTED
            else:
                topic = allowed.get(chosen[row.pk])
                # Nunca sobrescreve um assunto definido pela equipe nesse meio-tempo.
                if not topic or topic.discipline != row.question.discipline or not Question.objects.filter(
                        pk=row.question_id, topic="").update(topic=topic.name, updated_at=now):
                    skipped += 1
                    continue
                row.topic, row.status = topic, TopicSuggestion.Status.APPROVED
                approved += 1
            row.save()
        audit_log(request, action="topics.suggestions_reviewed", resource_type="topic",
                  after={"approved": approved, "rejected": len(rejected), "skipped": skipped})
    return Response({"approved": approved, "rejected": len(rejected), "skipped": skipped})
