"""Provas contadas por disciplina para o Raio-X, sem copiar enunciados."""
import re

from django.core.exceptions import ValidationError
from django.core.validators import URLValidator
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.text import slugify
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.questions.models import BancaCatalog, Exam, ExamCount, Question
from apps.questions.naming import banca_key, normalize_discipline, resolve_banca_catalog
from apps.questions.xray import MIN_EXAM_QUESTIONS, role_name
from .audit import log as audit_log
from .permissions import EditorialAccess, has_role

MAX_QUESTIONS = 300
_ALIASES = {"LINGUA PORTUGUESA": "Português", "NOCOES DE INFORMATICA": "Informática"}
_LINE = re.compile(r"^(.+?)(?:\s*[:;=–-]\s*|\s+)(\d{1,3})(?:\s*quest(?:ão|ões))?\.?$", re.IGNORECASE)


def parse_counts(text) -> list[dict]:
    """Uma disciplina por linha: "Português: 20"."""
    rows, seen = [], set()
    # A mesma grafia do banco de questões, para "INFORMÁTICA" somar com "Informática".
    known = {banca_key(name): name for name in Question.objects.filter(status=Question.Status.APPROVED).values_list("discipline", flat=True).distinct()}
    for line in str(text or "").splitlines():
        if not line.strip():
            continue
        match = _LINE.match(" ".join(line.split()))
        if not match or not int(match.group(2)):
            raise ValueError(f"Não entendi a linha “{line.strip()[:80]}”. Use o formato “Português: 20”.")
        name = normalize_discipline(match.group(1).strip())
        name = _ALIASES.get(banca_key(name)) or known.get(banca_key(name), name)
        if len(name) > 100:
            raise ValueError("O nome da disciplina pode ter até 100 caracteres.")
        if banca_key(name) in seen:
            raise ValueError(f"A disciplina “{name}” aparece duas vezes. Some as questões em uma linha só.")
        seen.add(banca_key(name))
        rows.append({"name": name, "count": int(match.group(2))})
    if not rows:
        raise ValueError("Informe ao menos uma disciplina.")
    if sum(row["count"] for row in rows) > MAX_QUESTIONS:
        raise ValueError(f"A soma passa de {MAX_QUESTIONS} questões. Confira os números.")
    return rows


def _same_exam(item, exams):
    """Prova publicada no banco de questões que parece ser a mesma, o que contaria em dobro."""
    for exam in exams:
        banca = exam.banca_catalog or resolve_banca_catalog(exam.banca)
        if exam.year == item.year and banca and banca.id == item.banca_id and slugify(role_name(exam.role)) == slugify(role_name(item.role)):
            return exam.title
    return ""


def _payload(item, exams):
    return {"id": item.id, "banca": item.banca_id, "banca_name": item.banca.name, "title": item.title, "role": item.role, "year": item.year,
            "source_url": item.source_url, "disciplines": "\n".join(f"{row['name']}: {row['count']}" for row in item.disciplines),
            "total": item.total, "is_published": item.is_published, "same_exam": _same_exam(item, exams), "updated_at": item.updated_at.isoformat()}


def _exams():
    return list(Exam.objects.filter(is_published=True).select_related("banca_catalog"))


def _write(item, data):
    """Devolve os erros por campo; só altera o objeto em memória."""
    errors = {}
    if "banca" in data or not item.pk:
        value = str(data.get("banca") or "")
        banca = BancaCatalog.objects.filter(pk=int(value)).first() if value.isdecimal() else None
        if banca:
            item.banca = banca
        else:
            errors["banca"] = "Escolha uma banca."
    for field, size, message in (("title", 200, "Informe o nome da prova"), ("role", 160, "Informe o cargo")):
        if field in data or not item.pk:
            value = " ".join(str(data.get(field) or "").split())
            setattr(item, field, value)
            if not value or len(value) > size:
                errors[field] = f"{message} com até {size} caracteres."
    if "year" in data or not item.pk:
        value = str(data.get("year") or "")
        if value.isdecimal() and 1990 <= int(value) <= timezone.localdate().year + 1:
            item.year = int(value)
        else:
            errors["year"] = "Informe o ano da prova com quatro dígitos."
    if "source_url" in data or not item.pk:
        item.source_url = str(data.get("source_url") or "").strip()
        try:
            URLValidator(schemes=["http", "https"])(item.source_url)
            if len(item.source_url) > 600:
                raise ValidationError("longo")
        except ValidationError:
            errors["source_url"] = "Informe o endereço da prova no site oficial, começando com https://."
    if "disciplines" in data or not item.pk:
        try:
            item.disciplines = parse_counts(data.get("disciplines"))
        except ValueError as exc:
            errors["disciplines"] = str(exc)
    if isinstance(data.get("is_published"), bool):
        item.is_published = data["is_published"]
    if not errors and item.is_published and item.total < MIN_EXAM_QUESTIONS:
        errors["disciplines"] = f"Para publicar, conte a prova inteira: são necessárias pelo menos {MIN_EXAM_QUESTIONS} questões."
    if not errors and ExamCount.objects.filter(banca=item.banca, title__iexact=item.title).exclude(pk=item.pk).exists():
        errors["title"] = "Esta banca já tem uma contagem com esse nome."
    return errors


@api_view(["GET", "POST"])
@permission_classes([EditorialAccess])
@transaction.atomic
def exam_counts(request):
    if request.method == "POST":
        item = ExamCount(created_by=request.user)
        if errors := _write(item, request.data):
            return Response({"detail": " ".join(errors.values())}, status=400)
        item.save()
        audit_log(request, action="exam_count.created", resource_type="exam_count", resource_id=item.id,
                  after={"title": item.title, "total": item.total, "is_published": item.is_published})
        return Response(_payload(item, _exams()), status=201)
    exams = _exams()
    return Response({"results": [_payload(item, exams) for item in ExamCount.objects.select_related("banca")[:300]],
                     "can_manage": has_role(request.user, "admin", "editor")})


@api_view(["PATCH", "DELETE"])
@permission_classes([EditorialAccess])
@transaction.atomic
def exam_count_detail(request, pk):
    item = get_object_or_404(ExamCount.objects.select_for_update(of=("self",)).select_related("banca"), pk=pk)
    before = {"title": item.title, "total": item.total, "is_published": item.is_published}
    if request.method == "DELETE":
        item.delete()
        audit_log(request, action="exam_count.deleted", resource_type="exam_count", resource_id=pk, before=before)
        return Response(status=204)
    if request.data.get("updated_at") != item.updated_at.isoformat():
        return Response({"detail": "A contagem foi alterada por outra pessoa. Recarregue antes de salvar."}, status=409)
    if errors := _write(item, request.data):
        return Response({"detail": " ".join(errors.values())}, status=400)
    item.save()
    audit_log(request, action="exam_count.updated", resource_type="exam_count", resource_id=pk, before=before,
              after={"title": item.title, "total": item.total, "is_published": item.is_published})
    return Response(_payload(item, _exams()))
