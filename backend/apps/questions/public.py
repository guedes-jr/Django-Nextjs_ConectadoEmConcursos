"""Páginas abertas (sem login) de questões e concursos, feitas para o Google.

A resposta, a explicação e o texto de apoio nunca saem por aqui: são o motivo para
criar a conta e, no caso dos textos, podem ter direitos de terceiros.
"""
import re
import unicodedata
from collections import defaultdict
from difflib import SequenceMatcher

from django.core.cache import cache
from django.shortcuts import get_object_or_404
from django.utils.text import slugify
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.concursos.models import Concurso, Syllabus

from .models import Exam, Question
from .rich_text import public_html, plain_text
from .visibility import visible
from .xray import xray_index, xray_paths

CACHE_KEY = "public-questions-v1"
CACHE_SECONDS = 3600
PAGE_SIZE = 20
MIN_STATEMENT = 40
# Disciplina com poucas questões não ganha página própria; as questões continuam abertas.
MIN_DISCIPLINE = 8
_IMAGE = re.compile(r"\[\[image:|<img\b", re.IGNORECASE)
# Conteúdo que veio de outra plataforma não vai para página aberta.
_THIRD_PARTY = re.compile(r"q ?concursos|qcon-assets|gran ?cursos|estrat[eé]gia ?concursos|tec ?concursos", re.IGNORECASE)


def _key(value) -> str:
    text = unicodedata.normalize("NFKD", plain_text(value)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "", text)


def _similar(first: str, second: str) -> bool:
    return first == second or SequenceMatcher(None, first, second, autojunk=False).ratio() >= 0.9


def excerpt(value, size=155) -> str:
    text = " ".join(plain_text(value).split())
    return text if len(text) <= size else text[:size].rsplit(" ", 1)[0].rstrip(" ,.;:") + "…"


def _is_public(question) -> bool:
    texts = [question.statement, *map(str, question.options)]
    if len(plain_text(question.statement).strip()) < MIN_STATEMENT or any(_IMAGE.search(text) for text in texts):
        return False
    return not any(_THIRD_PARTY.search(text) for text in [*texts, question.explanation])


def _build_index() -> list[dict]:
    rows, by_statement, by_options = [], defaultdict(list), defaultdict(list)
    questions = visible().filter(exam__is_published=True).order_by("id")
    for question in questions:
        if not _is_public(question):
            continue
        statement, options = _key(question.statement), "|".join(sorted(_key(option) for option in question.options))
        # Repetida: mesmo enunciado com alternativas parecidas, ou o contrário. Fica a primeira.
        if any(_similar(options, other) for other in by_statement[statement]) or any(_similar(statement, other) for other in by_options[options]):
            continue
        by_statement[statement].append(options)
        by_options[options].append(statement)
        rows.append({"id": question.id, "slug": slugify(excerpt(question.statement, 70)) or "questao", "discipline": question.discipline,
                     "topic": question.topic, "banca": question.banca, "year": question.year,
                     "excerpt": excerpt(question.statement), "updated_at": question.updated_at.date().isoformat()})
    return rows


def public_index() -> list[dict]:
    rows = cache.get(CACHE_KEY)
    if rows is None:
        rows = _build_index()
        cache.set(CACHE_KEY, rows, CACHE_SECONDS)
    return rows


def _disciplines(rows) -> list[dict]:
    groups = defaultdict(list)
    for row in rows:
        groups[slugify(row["discipline"])].append(row["discipline"])
    result = [{"slug": slug, "name": names[0], "count": len(names)} for slug, names in groups.items() if slug and len(names) >= MIN_DISCIPLINE]
    return sorted(result, key=lambda item: (-item["count"], item["name"]))


def _card(row) -> dict:
    return {key: row[key] for key in ("id", "slug", "discipline", "topic", "banca", "year", "excerpt")}


def _open(view):
    return api_view(["GET"])(authentication_classes([])(permission_classes([AllowAny])(view)))


@_open
def question_list(request):
    rows = public_index()
    disciplines = _disciplines(rows)
    slug = request.query_params.get("discipline", "")
    if not slug:
        return Response({"count": len(rows), "disciplines": disciplines})
    discipline = next((item for item in disciplines if item["slug"] == slug), None)
    page = request.query_params.get("page", "1")
    if not discipline or not page.isdecimal() or len(page) > 6:
        raise NotFound()
    selected = [row for row in reversed(rows) if slugify(row["discipline"]) == slug]
    pages, number = -(-len(selected) // PAGE_SIZE), int(page)
    if not 1 <= number <= pages:
        raise NotFound()
    return Response({"discipline": discipline, "page": number, "pages": pages,
                     "results": [_card(row) for row in selected[(number - 1) * PAGE_SIZE:number * PAGE_SIZE]]})


@_open
def question_detail(request, pk):
    rows = public_index()
    row = next((item for item in rows if item["id"] == pk), None)
    if row is None:
        raise NotFound()
    # O índice fica em cache; a questão, não: ao sair do ar, some daqui na hora.
    question = get_object_or_404(visible(Question.objects.filter(exam__is_published=True)).select_related("exam"), pk=pk)
    same = [item for item in rows if item["discipline"] == row["discipline"] and item["id"] != pk]
    same.sort(key=lambda item: (item["topic"] != row["topic"] or not row["topic"], abs(item["id"] - pk)))
    discipline = next((item for item in _disciplines(rows) if item["slug"] == slugify(row["discipline"])), None)
    return Response({**_card(row), "statement": public_html(question.statement), "options": [public_html(option) for option in question.options],
                     "role": question.exam.role, "institution": question.exam.institution, "has_support_text": question.support_text_id is not None,
                     "discipline_slug": discipline["slug"] if discipline else "", "related": [_card(item) for item in same[:5]]})


def _own_content(concurso_ids) -> set[int]:
    """Concursos com conteúdo nosso. Os demais repetem a fonte e não vão para o Google."""
    return (set(Syllabus.objects.filter(is_published=True, concurso_id__in=concurso_ids).values_list("concurso_id", flat=True))
            | set(Exam.objects.filter(is_published=True, concurso_id__in=concurso_ids).values_list("concurso_id", flat=True)))


@_open
def concurso_detail(request, pk):
    from apps.concursos.views import concurso_repr, with_situation
    item = get_object_or_404(with_situation(Concurso.objects.select_related("banca")), pk=pk, editorial_status=Concurso.EditorialStatus.PUBLISHED)
    syllabi = []
    for syllabus in Syllabus.objects.filter(concurso=item, is_published=True).prefetch_related("items"):
        groups = defaultdict(list)
        for entry in syllabus.items.all():
            groups[entry.discipline].append(entry.name)
        syllabi.append({"id": syllabus.id, "role": syllabus.role, "disciplines": [{"name": name, "items": items} for name, items in groups.items()]})
    return Response({**concurso_repr(item), "slug": slugify(excerpt(item.title, 70)) or "concurso", "indexable": bool(_own_content([item.id])),
                     "description": public_html(item.description), "syllabi": syllabi,
                     "xray": item.banca.slug if item.banca_id and item.banca.slug in xray_index() else ""})


@_open
def sitemap(request):
    rows = public_index()
    published = Concurso.objects.filter(editorial_status=Concurso.EditorialStatus.PUBLISHED)
    own = published.filter(pk__in=_own_content(published.values("pk"))).order_by("id")
    return Response({"questions": [{key: row[key] for key in ("id", "slug", "updated_at")} for row in rows],
                     "disciplines": [item["slug"] for item in _disciplines(rows)], "xray": xray_paths(),
                     "concursos": [{"id": item.id, "slug": slugify(excerpt(item.title, 70)) or "concurso", "updated_at": item.fetched_at.date().isoformat()} for item in own]})
