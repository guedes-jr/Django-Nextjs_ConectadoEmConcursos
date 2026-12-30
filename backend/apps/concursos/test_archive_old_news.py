from datetime import timedelta
from io import StringIO

from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone

from apps.backoffice.models import AuditEvent, RoutineSchedule
from apps.concursos.models import NewsArticle


class ArchiveOldNewsTests(TestCase):
    def make(self, name, days, dated=True, **values):
        when = timezone.now() - timedelta(days=days)
        article = NewsArticle.objects.create(source="g", external_id=name, slug=name, title=name,
                                             published_at=when if dated else None, **values)
        NewsArticle.objects.filter(pk=article.pk).update(created_at=when)
        return article

    def test_archives_only_old_imported_news(self):
        self.make("antiga", 190)
        self.make("antiga-sem-data", 190, dated=False)
        self.make("recente", 170)
        self.make("recente-sem-data", 170, dated=False)
        self.make("equipe", 400, origin="manual")
        self.make("fixada", 400, is_pinned=True)
        self.make("destaque", 400, is_featured=True)
        self.make("rascunho", 400, editorial_status="draft", is_published=False)
        out = StringIO()
        call_command("archive_old_news", stdout=out)
        self.assertIn("2 notícia(s) arquivada(s)", out.getvalue())
        self.assertEqual(set(NewsArticle.objects.filter(editorial_status="archived", is_published=False).values_list("slug", flat=True)),
                         {"antiga", "antiga-sem-data"})
        self.assertEqual(NewsArticle.objects.count(), 8)
        self.assertEqual(NewsArticle.objects.get(slug="rascunho").editorial_status, "draft")
        self.assertEqual(AuditEvent.objects.get(action="article.expired_archived").context["archived_count"], 2)
        call_command("archive_old_news", stdout=out)
        self.assertEqual(AuditEvent.objects.filter(action="article.expired_archived").count(), 1)

    def test_routine_is_scheduled_daily(self):
        schedule = RoutineSchedule.objects.get(routine_id="archive_old_news")
        self.assertTrue(schedule.enabled)
        self.assertEqual((schedule.frequency, str(schedule.time_of_day)), ("daily", "05:30:00"))
