from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.concursos.models import Concurso, Syllabus


class ConcursoSituationTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.today = timezone.localdate()

    def make(self, title, days=None, status="open", syllabus=None):
        item = Concurso.objects.create(source="t", external_id=title, title=title, status=status,
                                       deadline=None if days is None else self.today + timedelta(days=days))
        if syllabus is not None:
            Syllabus.objects.create(concurso=item, role="Agente", is_published=syllabus)
        return item

    def titles(self, **params):
        return [row["title"] for row in self.client.get("/api/concursos/", params).data["results"]]

    def test_expired_counts_as_closed_without_changing_the_record(self):
        expired, last_day = self.make("Vencido", -1), self.make("Último dia", 0)
        self.make("Previsto", -5, status="expected")
        data = self.client.get("/api/concursos/", {"facets": "1"}).data
        self.assertEqual(data["facets"]["statuses"], [{"status": name, "count": 1} for name in ("closed", "expected", "open")])
        self.assertEqual(self.titles(status="open"), ["Último dia"])
        self.assertEqual(self.titles(status="closed"), ["Vencido"])
        self.assertEqual(self.client.get(f"/api/concursos/{expired.id}/").data["status"], "closed")
        self.assertEqual(self.client.get(f"/api/concursos/{last_day.id}/").data["status"], "open")
        expired.refresh_from_db()
        self.assertEqual(expired.status, "open")

    def test_open_first_with_published_syllabus_on_top(self):
        self.make("Vencido antigo", -90)
        self.make("Vencido recente", -2)
        self.make("Encerrado sem prazo", status="closed")
        self.make("Aberto sem prazo")
        self.make("Aberto em 5 dias", 5, syllabus=False)
        self.make("Aberto com edital", 20, syllabus=True)
        self.make("Previsto", status="expected")
        self.assertEqual(self.titles(), ["Aberto com edital", "Aberto em 5 dias", "Aberto sem prazo", "Previsto",
                                         "Vencido recente", "Vencido antigo", "Encerrado sem prazo"])
        flags = {row["title"]: row["has_syllabus"] for row in self.client.get("/api/concursos/").data["results"]}
        self.assertEqual([title for title, value in flags.items() if value], ["Aberto com edital"])
