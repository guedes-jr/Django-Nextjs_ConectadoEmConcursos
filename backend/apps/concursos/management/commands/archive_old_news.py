"""Arquiva notícias importadas com mais de 6 meses.

Arquivar tira do ar sem apagar: dá para republicar no admin. Artigos escritos pela
equipe não entram, e notícias fixadas ou em destaque são mantidas.
"""
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db import transaction
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.backoffice.audit import audited_command, log as audit_log
from apps.concursos.models import Concurso, NewsArticle

MAX_AGE_DAYS = 183


class Command(BaseCommand):
    help = "Arquiva notícias importadas publicadas há mais de 6 meses."

    @audited_command("archive_old_news")
    def handle(self, *args, **options):
        cutoff = timezone.now() - timedelta(days=MAX_AGE_DAYS)
        with transaction.atomic():
            # Algumas fontes não informam a data de publicação; vale a da importação.
            archived = NewsArticle.objects.annotate(age=Coalesce("published_at", "created_at")).filter(
                origin=Concurso.Origin.IMPORTED, editorial_status=NewsArticle.EditorialStatus.PUBLISHED,
                is_pinned=False, is_featured=False, age__lt=cutoff,
            ).update(editorial_status=NewsArticle.EditorialStatus.ARCHIVED, is_published=False)
            if archived:
                audit_log(action="article.expired_archived", resource_type="article",
                          context={"max_age_days": MAX_AGE_DAYS, "cutoff": cutoff, "archived_count": archived})
        self.stdout.write(self.style.SUCCESS(f"{archived} notícia(s) arquivada(s)."))
