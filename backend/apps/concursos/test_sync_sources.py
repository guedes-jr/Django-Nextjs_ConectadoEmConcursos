from datetime import date
from io import StringIO
from unittest import mock

import requests
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from apps.backoffice.models import AuditEvent, RoutineSchedule
from apps.concursos.models import Concurso, NewsArticle
from apps.concursos.sources.base import ConcursoItem, NewsItem, SourceError
from apps.concursos.sources.pci import PciAdapter
from apps.concursos.sources.rss import GoogleNewsAdapter

BUILD = "apps.concursos.management.commands.sync_sources.build_adapters"


class Fake:
    def __init__(self, label, concursos=(), news=(), error=None):
        self.name, self.label, self.concursos, self.news, self.error = label.lower(), label, concursos, news, error

    def fetch_concursos(self):
        if self.error:
            raise SourceError(self.error)
        return list(self.concursos)

    def fetch_news(self):
        return list(self.news)


class SyncSourcesTests(TestCase):
    def sync(self, *adapters):
        out, err = StringIO(), StringIO()
        with mock.patch(BUILD, return_value=list(adapters)):
            try:
                call_command("sync_sources", stdout=out, stderr=err)
                failed = None
            except CommandError as exc:
                failed = str(exc)
        return out.getvalue() + err.getvalue(), failed

    def concurso(self, **values):
        return ConcursoItem(**{"external_id": "c1", "title": "Prefeitura abre concurso", "source": "pci", "state": "SE",
                               "deadline": date(2099, 1, 2), "roles": ["Agente"], **values})

    def news(self, **values):
        return NewsItem(**{"external_id": "n1", "title": "Notícia", "source": "g", "published_at": timezone.now(), **values})

    def test_unchanged_items_are_not_rewritten(self):
        source = Fake("Fonte", [self.concurso()], [self.news()])
        self.sync(source)
        before = Concurso.objects.get().fetched_at, NewsArticle.objects.get().fetched_at
        output, failed = self.sync(source)
        self.assertIsNone(failed)
        self.assertIn("0 novos, 0 atualizados, 2 sem mudança", output)
        self.assertEqual((Concurso.objects.get().fetched_at, NewsArticle.objects.get().fetched_at), before)
        self.assertFalse(AuditEvent.objects.filter(action__endswith="import_updated").exists())

    def test_items_removed_by_the_admin_stay_offline(self):
        self.sync(Fake("Fonte", [self.concurso()], [self.news()]))
        Concurso.objects.update(editorial_status="archived")
        NewsArticle.objects.update(is_published=False, editorial_status="archived")
        self.sync(Fake("Fonte", [self.concurso(title="Título novo")], [self.news(title="Manchete nova")]))
        concurso, news = Concurso.objects.get(), NewsArticle.objects.get()
        self.assertEqual((concurso.title, concurso.editorial_status), ("Título novo", "archived"))
        self.assertEqual((news.title, news.is_published, news.editorial_status), ("Manchete nova", False, "archived"))

    def test_source_failure_is_reported_without_blocking_the_others(self):
        output, failed = self.sync(Fake("Caída", error="a página não respondeu"), Fake("Boa", [self.concurso()]))
        self.assertIn("Caída: a página não respondeu.", output)
        self.assertIn("Caída", failed)
        self.assertEqual(Concurso.objects.count(), 1)
        self.assertEqual(AuditEvent.objects.get(action="source_sync.partial").after["offline"], ["Caída"])

    def test_item_that_cannot_be_saved_is_reported(self):
        with mock.patch.object(Concurso.objects, "update_or_create", side_effect=ValueError("x")):
            output, failed = self.sync(Fake("Fonte", [self.concurso()], [self.news()]))
        self.assertIn("Item não gravado (ValueError): Prefeitura abre concurso", output)
        self.assertIn("itens com falha: 1", failed)
        self.assertEqual(NewsArticle.objects.count(), 1)

    def test_routine_is_scheduled_daily(self):
        schedule = RoutineSchedule.objects.get(routine_id="sync_sources")
        self.assertTrue(schedule.enabled)
        self.assertEqual((schedule.frequency, schedule.time_of_day.hour, schedule.timezone_name), ("daily", 5, "America/Sao_Paulo"))
        self.assertGreater(schedule.next_run_at, timezone.now())


class SourceAdapterTests(SimpleTestCase):
    def response(self, text):
        return mock.Mock(text=text, raise_for_status=mock.Mock())

    def test_network_error_is_not_an_empty_result(self):
        with mock.patch("requests.get", side_effect=requests.ConnectionError):
            for fetch in (PciAdapter().fetch_concursos, GoogleNewsAdapter().fetch_news):
                with self.assertRaises(SourceError):
                    fetch()

    def test_changed_layout_is_an_error(self):
        with mock.patch("requests.get", return_value=self.response("<html><p>Novo site</p></html>")):
            with self.assertRaises(SourceError):
                PciAdapter().fetch_concursos()
        with mock.patch("requests.get", return_value=self.response("<html><p>sem fechar")):
            with self.assertRaises(SourceError):
                GoogleNewsAdapter().fetch_news()

    def test_pci_does_not_create_news(self):
        self.assertEqual(PciAdapter().fetch_news(), [])
