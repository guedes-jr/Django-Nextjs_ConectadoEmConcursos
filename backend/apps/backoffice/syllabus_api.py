"""Conteúdo programático por cargo: colar, revisar, ligar aos assuntos e publicar."""
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.concursos.models import Concurso, Syllabus, SyllabusItem
from apps.concursos.syllabus import MAX_ITEMS, parse_syllabus
from apps.questions.models import Topic
from apps.questions.naming import banca_key
from .audit import log as audit_log
from .permissions import EditorialAccess, has_role


def _payload(item, *, with_items=False):
    data = {"id": item.id, "concurso": item.concurso_id, "concurso_title": item.concurso.title, "role": item.role,
            "is_published": item.is_published, "updated_at": item.updated_at.isoformat(), "students": len(item.targets.all())}
    rows = item.items.prefetch_related("topics") if with_items else item.items.all()
    data["items_count"] = len(rows)
    data["linked_count"] = sum(bool(row.topics.all()) for row in rows)
    if with_items:
        data["items"] = [{"id": row.id, "discipline": row.discipline, "name": row.name,
                          "topics": [topic.id for topic in row.topics.all()]} for row in rows]
    return data


def _clean_items(raw):
    if not isinstance(raw, list) or len(raw) > MAX_ITEMS:
        raise ValueError(f"Informe uma lista com até {MAX_ITEMS} assuntos.")
    rows = []
    for number, row in enumerate(raw, 1):
        if not isinstance(row, dict):
            raise ValueError(f"Item {number} inválido.")
        discipline, name = " ".join(str(row.get("discipline") or "").split()), " ".join(str(row.get("name") or "").split())
        topics = row.get("topics") or []
        if not discipline or len(discipline) > 100 or not name or len(name) > 300:
            raise ValueError(f"Item {number}: informe a disciplina (até 100 caracteres) e o assunto (até 300).")
        if not isinstance(topics, list) or not all(type(value) is int for value in topics):
            raise ValueError(f"Item {number}: assuntos ligados inválidos.")
        rows.append({"id": row.get("id"), "discipline": discipline, "name": name, "topics": set(topics)})
    wanted = {value for row in rows for value in row["topics"]}
    if Topic.objects.filter(pk__in=wanted).count() != len(wanted):
        raise ValueError("Um dos assuntos ligados não existe mais. Recarregue a página.")
    return rows


def _save_items(syllabus, rows):
    current = {item.id: item for item in syllabus.items.all()}
    kept = set()
    for position, row in enumerate(rows):
        # Manter o mesmo registro preserva a teoria já marcada pelos alunos.
        item = current.get(row["id"]) if row["id"] not in kept else None
        item = item or SyllabusItem(syllabus=syllabus)
        item.discipline, item.name, item.position = row["discipline"], row["name"], position
        item.save()
        item.topics.set(row["topics"])
        kept.add(item.id)
    syllabus.items.exclude(pk__in=kept).delete()


@api_view(["GET", "POST"])
@permission_classes([EditorialAccess])
def syllabi(request):
    if request.method == "POST":
        role = " ".join(str(request.data.get("role") or "").split())
        value = str(request.data.get("concurso") or "")
        concurso = Concurso.objects.filter(pk=int(value)).first() if value.isdecimal() else None
        if not concurso:
            return Response({"concurso": "Escolha um concurso."}, status=400)
        if not role or len(role) > 160:
            return Response({"role": "Informe o cargo com até 160 caracteres."}, status=400)
        if any(row.casefold() == role.casefold() for row in concurso.syllabi.values_list("role", flat=True)):
            return Response({"role": "Este concurso já tem um edital para esse cargo."}, status=400)
        item = Syllabus.objects.create(concurso=concurso, role=role)
        audit_log(request, action="syllabus.created", resource_type="syllabus", resource_id=item.id, after={"concurso": concurso.id, "role": role})
        return Response(_payload(item, with_items=True), status=201)
    rows = Syllabus.objects.select_related("concurso").prefetch_related("items__topics", "targets").order_by("-updated_at", "-id")
    if search := request.query_params.get("search", "").strip():
        rows = rows.filter(Q(concurso__title__icontains=search) | Q(role__icontains=search))
    return Response({"results": [_payload(item) for item in rows[:200]], "can_manage": has_role(request.user, "admin", "editor")})


@api_view(["POST"])
@permission_classes([EditorialAccess])
def syllabus_parse(request):
    """Prévia: separa o texto e sugere ligações por nome igual. Não grava nada."""
    text = request.data.get("text")
    if not isinstance(text, str) or not text.strip() or len(text) > 200_000:
        return Response({"text": "Cole o conteúdo programático (até 200 mil caracteres)."}, status=400)
    by_name = {}
    for topic in Topic.objects.filter(is_active=True):
        by_name.setdefault(banca_key(topic.name), []).append(topic)
    items = []
    for row in parse_syllabus(text):
        found = by_name.get(banca_key(row["name"]), [])
        same = [topic for topic in found if banca_key(topic.discipline) == banca_key(row["discipline"])]
        match = same or (found if len(found) == 1 else [])
        items.append({"id": None, **row, "topics": [topic.id for topic in match]})
    return Response({"items": items})


@api_view(["GET", "PATCH", "DELETE"])
@permission_classes([EditorialAccess])
@transaction.atomic
def syllabus_detail(request, pk):
    item = get_object_or_404(Syllabus.objects.select_for_update(of=("self",)).select_related("concurso"), pk=pk)
    if request.method == "GET":
        return Response(_payload(item, with_items=True))
    if request.method == "DELETE":
        if item.targets.exists():
            return Response({"detail": "Há alunos estudando por este edital. Despublique-o em vez de excluir."}, status=409)
        item.delete()
        audit_log(request, action="syllabus.deleted", resource_type="syllabus", resource_id=pk, before={"concurso": item.concurso_id, "role": item.role})
        return Response(status=204)
    if request.data.get("updated_at") != item.updated_at.isoformat():
        return Response({"detail": "O edital foi alterado por outra pessoa. Recarregue antes de salvar."}, status=409)
    if "items" in request.data:
        try:
            _save_items(item, _clean_items(request.data["items"]))
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=400)
    if isinstance(request.data.get("is_published"), bool):
        if request.data["is_published"] and not item.items.exists():
            return Response({"detail": "Adicione os assuntos antes de publicar."}, status=400)
        item.is_published = request.data["is_published"]
    item.save()
    payload = _payload(item, with_items=True)
    audit_log(request, action="syllabus.updated", resource_type="syllabus", resource_id=pk,
              after={key: payload[key] for key in ("role", "is_published", "items_count", "linked_count")})
    return Response(payload)
