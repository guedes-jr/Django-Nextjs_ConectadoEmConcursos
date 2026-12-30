"""Raio-X da banca: o que mais cai, contado nas provas do nosso banco de questões e nas
provas cadastradas só com os números por disciplina (ExamCount).

Só entram provas com questões suficientes: um recorte pequeno (só Português, por
exemplo) daria uma proporção falsa entre as disciplinas.
"""
import re
from collections import Counter, defaultdict

from django.core.cache import cache
from django.db.models import Count, Max, Sum
from django.utils.text import slugify
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .models import Exam, ExamCount
from .naming import resolve_banca_catalog
from .visibility import visible

CACHE_KEY = "banca-xray-v2"
CACHE_SECONDS = 3600
MIN_EXAM_QUESTIONS = 30
# Com uma prova só não há tendência: a página existe, mas não vai para o Google.
MIN_TREND_EXAMS = 2
MAX_DISCIPLINES = 10
MAX_TOPICS = 8
# Assuntos só aparecem quando quase toda a disciplina está classificada.
MIN_TOPIC_QUESTIONS = 20
MIN_TOPIC_COVERAGE = 0.8
_ROLE_WORDS = {"educacao": "Educação", "basica": "Básica", "fisica": "Física", "tecnico": "Técnico", "de": "de"}


def role_name(value) -> str:
    return " ".join(_ROLE_WORDS.get(word.lower(), word) for word in str(value or "").split())


def root_disciplines(names) -> dict[str, str]:
    """Nomes importados como "Português Sintaxe , Conectivos" voltam para "Português"."""
    messy = {name for name in names if " , " in name or re.match(r"(.+) \1\b", name)}
    clean = sorted(set(names) - messy, key=len, reverse=True)
    result = {name: name for name in names}
    for name in messy:
        repeated = re.match(r"(.+) \1\b", name)
        root = next((item for item in clean if name.startswith(f"{item} ")), None)
        result[name] = root or (repeated.group(1) if repeated else name)
    # "Noções de Informática" é a mesma disciplina que "Informática".
    for name, root in result.items():
        if root.startswith("Noções de ") and root.removeprefix("Noções de ") in names:
            result[name] = root.removeprefix("Noções de ")
    return result


def _stats(exams) -> dict:
    total = sum(exam["total"] for exam in exams)
    disciplines, found, topics, stored = Counter(), defaultdict(set), defaultdict(Counter), Counter()
    for exam in exams:
        for discipline, count in exam["counts"].items():
            disciplines[discipline] += count
            found[discipline].add(exam["id"])
        for discipline, topic in exam["questions"]:
            stored[discipline] += 1
            if topic:
                topics[discipline][topic] += 1
    ordered = sorted(disciplines.items(), key=lambda item: (-item[1], item[0]))
    result = []
    for name, count in ordered[:MAX_DISCIPLINES]:
        classified = sum(topics[name].values())
        enough = stored[name] >= MIN_TOPIC_QUESTIONS and classified >= stored[name] * MIN_TOPIC_COVERAGE
        top = sorted(topics[name].items(), key=lambda item: (-item[1], item[0]))[:MAX_TOPICS] if enough else []
        result.append({"name": name, "count": count, "percent": round(100 * count / total, 1), "exams": len(found[name]),
                       "stored": stored[name], "classified": classified, "topics": [{"name": topic, "count": number, "percent": round(100 * number / classified, 1)} for topic, number in top]})
    return {"questions": total, "years": [min(exam["year"] for exam in exams), max(exam["year"] for exam in exams)],
            "exams": [{key: exam[key] for key in ("title", "role", "year", "source_url")} | {"questions": exam["total"]}
                      for exam in sorted(exams, key=lambda exam: (-exam["year"], exam["title"]))],
            "disciplines": result, "others": sum(count for _, count in ordered[MAX_DISCIPLINES:]), "indexable": len(exams) >= MIN_TREND_EXAMS}


def _build() -> dict[str, dict]:
    rows = defaultdict(list)
    for exam_id, discipline, topic in visible().filter(exam__is_published=True).values_list("exam_id", "discipline", "topic"):
        rows[exam_id].append((discipline, topic))
    counted = list(ExamCount.objects.filter(is_published=True).select_related("banca").order_by("id"))
    roots = root_disciplines({discipline for items in rows.values() for discipline, _ in items} | {row["name"] for item in counted for row in item.disciplines})
    groups = {}

    def group_of(banca):
        return groups.setdefault(banca.slug, {"name": banca.name, "logo": banca.logo_url, "filters": Counter(), "exams": []})

    for exam in Exam.objects.filter(is_published=True, pk__in=rows).select_related("banca_catalog").order_by("id"):
        banca = exam.banca_catalog or resolve_banca_catalog(exam.banca)
        if banca is None or len(rows[exam.id]) < MIN_EXAM_QUESTIONS:
            continue
        group = group_of(banca)
        group["filters"][exam.banca] += 1
        questions = [(roots[discipline], topic) for discipline, topic in rows[exam.id]]
        group["exams"].append({"id": exam.id, "title": exam.title, "role": role_name(exam.role), "year": exam.year, "source_url": "",
                               "questions": questions, "counts": Counter(discipline for discipline, _ in questions), "total": len(questions)})
    for item in counted:
        counts = Counter()
        for row in item.disciplines:
            counts[roots[row["name"]]] += row["count"]
        if item.total >= MIN_EXAM_QUESTIONS:
            group_of(item.banca)["exams"].append({"id": f"count-{item.id}", "title": item.title, "role": role_name(item.role), "year": item.year,
                                                  "source_url": item.source_url, "questions": [], "counts": counts, "total": item.total})
    result = {}
    for slug, group in groups.items():
        roles = defaultdict(list)
        for exam in group["exams"]:
            if slugify(exam["role"]):
                roles[slugify(exam["role"])].append(exam)
        # Com um só cargo, a página do cargo repetiria a da banca.
        by_role = {key: {"name": exams[0]["role"], "stats": _stats(exams)} for key, exams in roles.items()} if len(roles) > 1 else {}
        result[slug] = {"slug": slug, "name": group["name"], "logo": group["logo"], "filter": next((name for name, _ in group["filters"].most_common(1)), ""),
                        "stats": _stats(group["exams"]), "roles": by_role}
    return result


def xray_index() -> dict[str, dict]:
    # Quantidade e soma dos ids entram na chave: publicar ou ocultar uma prova aparece na hora.
    now = visible().filter(exam__is_published=True).aggregate(count=Count("id"), ids=Sum("id"))
    counted = ExamCount.objects.filter(is_published=True).aggregate(count=Count("id"), changed=Max("updated_at"))
    changed = counted["changed"].timestamp() if counted["changed"] else 0
    key = f"{CACHE_KEY}:{now['count']}:{now['ids']}:{counted['count']}:{changed}"
    data = cache.get(key)
    if data is None:
        data = _build()
        cache.set(key, data, CACHE_SECONDS)
    return data


def xray_paths() -> list[str]:
    """Endereços com provas suficientes para o Google."""
    return [path for slug, item in sorted(xray_index().items()) for path, stats in
            [(slug, item["stats"]), *((f"{slug}/{role}", data["stats"]) for role, data in sorted(item["roles"].items()))] if stats["indexable"]]


def _open(view):
    return api_view(["GET"])(authentication_classes([])(permission_classes([AllowAny])(view)))


@_open
def xray_list(request):
    items = sorted(xray_index().values(), key=lambda item: (-len(item["stats"]["exams"]), -item["stats"]["questions"], item["name"]))
    return Response({"results": [{"slug": item["slug"], "name": item["name"], "logo": item["logo"], "exams": len(item["stats"]["exams"]),
                                  "questions": item["stats"]["questions"], "years": item["stats"]["years"]} for item in items]})


@_open
def xray_detail(request, slug, role=""):
    item = xray_index().get(slug)
    if item is None or (role and role not in item["roles"]):
        raise NotFound()
    roles = [{"slug": key, "name": data["name"], "exams": len(data["stats"]["exams"])} for key, data in item["roles"].items()]
    roles.sort(key=lambda entry: (-entry["exams"], entry["name"]))
    return Response({"slug": slug, "name": item["name"], "logo": item["logo"], "filter": item["filter"],
                     "role": {"slug": role, "name": item["roles"][role]["name"]} if role else None, "roles": roles,
                     **(item["roles"][role]["stats"] if role else item["stats"])})
