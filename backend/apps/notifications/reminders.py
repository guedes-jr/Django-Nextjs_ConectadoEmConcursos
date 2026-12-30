"""Lembretes diários no celular: revisões vencidas e prazos de inscrição.

Cada envio fica registrado em Notification, que também evita repetições.
"""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db.models import Q
from django.utils import timezone

from apps.billing.services import plan_ending
from apps.concursos.models import Concurso, ConcursoFollow
from apps.questions.models import QuestionReview, UserAnswer
from apps.questions.visibility import VISIBLE_STATUS

from . import push, services
from .models import Notification, NotificationCategory

DEADLINE_DAYS = 3
# Depois deste número de lembretes sem nenhuma resposta, eles passam a ser semanais.
IGNORED_LIMIT = 3


def _deliver(user, category, title, body, url, tag, metadata):
    """Devolve None se o aluno desligou a categoria; senão, se algum aparelho recebeu."""
    notification = services.notify(user, category, title, body, link=url, metadata=metadata)
    if notification is None:
        return None
    if push.send(user, title, body, url, tag):
        return True
    notification.delete()  # Sem entrega, a próxima execução tenta de novo.
    return False


def remind_reviews(user, now):
    reviews = QuestionReview.objects.filter(user=user, question__status=VISIBLE_STATUS)
    # Questões marcadas à mão ficam sempre pendentes: sozinhas, não justificam um lembrete.
    if not reviews.filter(next_review_at__lte=now).exists():
        return None
    recent = list(Notification.objects.filter(user=user, metadata__kind="review").order_by("-created_at")[:IGNORED_LIMIT])
    if recent and timezone.localdate(recent[0].created_at) == timezone.localdate(now):
        return None
    if (len(recent) == IGNORED_LIMIT and now - recent[0].created_at < timedelta(days=7)
            and not UserAnswer.objects.filter(user=user, created_at__gt=recent[-1].created_at).exists()):
        return None
    total = reviews.filter(Q(is_marked=True) | Q(next_review_at__lte=now)).count()
    return _deliver(user, NotificationCategory.STUDIES, "Hora de revisar",
                    f"Você tem {total} {'questão' if total == 1 else 'questões'} para revisar hoje.",
                    "/questions?progress=review", "review", {"kind": "review"})


def remind_deadlines(user, now):
    today = timezone.localdate(now)
    results = []
    follows = ConcursoFollow.objects.filter(
        user=user, concurso__editorial_status=Concurso.EditorialStatus.PUBLISHED, concurso__status=Concurso.Status.OPEN,
        concurso__deadline__range=(today, today + timedelta(days=DEADLINE_DAYS))).select_related("concurso")
    for concurso in (follow.concurso for follow in follows.order_by("concurso__deadline", "id")):
        days = (concurso.deadline - today).days
        # O prazo entra no registro: se for prorrogado, o aluno é avisado de novo.
        metadata = {"kind": "deadline", "concurso": concurso.pk, "deadline": concurso.deadline.isoformat(),
                    "stage": "last_day" if days == 0 else "soon"}
        if Notification.objects.filter(user=user, **{f"metadata__{key}": value for key, value in metadata.items()}).exists():
            continue
        title = "Último dia de inscrição" if days == 0 else f"Inscrições terminam em {days} {'dia' if days == 1 else 'dias'}"
        results.append(_deliver(user, NotificationCategory.CONCURSOS, title, concurso.title[:160],
                                f"/concursos/{concurso.pk}", f"concurso-{concurso.pk}", metadata))
    return results


def remind_plan(user, now):
    ending = plan_ending(user)
    if not ending or ending["ended"] or ending["days"] > DEADLINE_DAYS:
        return None
    days = ending["days"]
    metadata = {"kind": "plan", "end": ending["ends_at"].isoformat(), "stage": "last_day" if days == 0 else "soon"}
    if Notification.objects.filter(user=user, **{f"metadata__{key}": value for key, value in metadata.items()}).exists():
        return None
    subject = "Seu teste grátis" if ending["trial"] else f"Seu plano {ending['plan']}"
    when = "hoje" if days == 0 else f"em {days} {'dia' if days == 1 else 'dias'}"
    return _deliver(user, NotificationCategory.BILLING, f"{subject} termina {when}",
                    "Assine para manter o acesso." if ending["trial"] else "Renove para não perder o acesso. Nada é cobrado sozinho.",
                    "/plans", "plan", metadata)


def send_reminders():
    now = timezone.now()
    summary = {"users": 0, "sent": 0, "failed": 0}
    for user in get_user_model().objects.filter(is_active=True, push_subscriptions__isnull=False).distinct().order_by("pk"):
        summary["users"] += 1
        for result in [*remind_deadlines(user, now), remind_plan(user, now), remind_reviews(user, now)]:
            if result is not None:
                summary["sent" if result else "failed"] += 1
    return summary
