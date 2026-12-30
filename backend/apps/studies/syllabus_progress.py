"""Situação do aluno em cada item do edital, a partir das respostas que ele já deu."""
from collections import defaultdict

from django.db.models import Count

from apps.questions.models import UserAnswer
from apps.questions.visibility import visible

from .models import SyllabusTheory

MASTERED_QUESTIONS, MASTERED_ACCURACY = 10, 80
REINFORCE_QUESTIONS, REINFORCE_ACCURACY = 5, 60


def item_status(answered, accuracy, theory_done):
    if answered >= MASTERED_QUESTIONS and accuracy >= MASTERED_ACCURACY:
        return "mastered"
    if answered >= REINFORCE_QUESTIONS and accuracy < REINFORCE_ACCURACY:
        return "reinforce"
    return "in_progress" if answered or theory_done else "not_started"


def _key(discipline, topic):
    return discipline.casefold(), topic.casefold()


def syllabus_items(syllabus, user, *, with_progress):
    items = list(syllabus.items.prefetch_related("topics"))
    names = {topic.name for item in items for topic in item.topics.all()}
    available = {}
    for row in visible().filter(topic__in=names).values("discipline", "topic").annotate(total=Count("id")).order_by():
        available[_key(row["discipline"], row["topic"])] = row["total"]
    latest, done = defaultdict(dict), set()
    if with_progress:
        # Vale a última resposta de cada questão: refazer e acertar melhora o resultado.
        answers = UserAnswer.objects.filter(user=user, question__topic__in=names).order_by("created_at", "id")
        for question, discipline, topic, correct in answers.values_list(
                "question_id", "question__discipline", "question__topic", "is_correct"):
            latest[_key(discipline, topic)][question] = correct
        done = set(SyllabusTheory.objects.filter(user=user, item__syllabus=syllabus).values_list("item_id", flat=True))
    result = []
    for item in items:
        topics = [topic for topic in item.topics.all() if topic.is_active]
        data = {
            "id": item.id, "discipline": item.discipline, "name": item.name,
            "topics": [{"discipline": topic.discipline, "name": topic.name,
                        "questions": available.get(_key(topic.discipline, topic.name), 0)} for topic in topics],
            "available_questions": sum(available.get(_key(topic.discipline, topic.name), 0) for topic in topics),
        }
        if with_progress:
            results = {}
            for topic in topics:
                results.update(latest[_key(topic.discipline, topic.name)])
            answered, correct = len(results), sum(results.values())
            accuracy = round(correct * 100 / answered) if answered else None
            data.update(theory_done=item.id in done, answered=answered, correct=correct, accuracy=accuracy,
                        status=item_status(answered, accuracy or 0, item.id in done))
        result.append(data)
    return result
