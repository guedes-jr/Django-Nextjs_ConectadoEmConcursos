from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from apps.backoffice.exam_count_api import parse_counts
from apps.backoffice.models import AuditEvent
from apps.questions.models import BancaCatalog, Exam, ExamCount, Question

URL = "/api/backoffice/content/exam-counts/"


class ExamCountTests(TestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.client = APIClient()
        self.client.force_authenticate(get_user_model().objects.create_superuser("conteudo", "conteudo@example.test", "x"))
        self.banca = BancaCatalog.objects.create(name="Banca Teste", slug="banca-teste")

    def data(self, **extra):
        return {"banca": self.banca.id, "title": "Prefeitura X 2025", "role": "Agente", "year": "2025", "source_url": "https://example.test/p.pdf",
                "disciplines": "Português: 20\nInformática - 15 questões", **extra}

    def create(self, **extra):
        response = self.client.post(URL, self.data(**extra), format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def patch(self, item, status=200, **data):
        response = self.client.patch(f"{URL}{item['id']}/", {"updated_at": item["updated_at"], **data}, format="json")
        self.assertEqual(response.status_code, status, response.data)
        return response.data

    def xray(self, status=200):
        response = self.client.get("/api/public/xray/banca-teste/")
        self.assertEqual(response.status_code, status)
        return response.json() if status == 200 else None

    def bank_exam(self, amount=30, topic="Crase"):
        exam = Exam.objects.create(title="Do banco", banca="Banca Teste", year=2024, role="Agente")
        Question.objects.bulk_create([Question(exam=exam, discipline="Português", topic=topic, statement=f"q{index}", banca="Banca Teste", year=2024,
                                               options=["a", "b"], correct_answer=1, status="approved") for index in range(amount)])
        return exam

    def test_lines_accept_common_formats_and_known_names(self):
        self.bank_exam(1)
        self.assertEqual(parse_counts("LÍNGUA PORTUGUESA: 20\n\nRaciocínio Lógico – 5\nNoções de Informática\t10"),
                         [{"name": "Português", "count": 20}, {"name": "Raciocínio Lógico", "count": 5}, {"name": "Informática", "count": 10}])
        for text in ("", "Português", "Português: 0", "Português: 5\nLíngua Portuguesa: 5", "A: 200\nB: 200"):
            with self.assertRaises(ValueError, msg=text):
                parse_counts(text)

    def test_draft_is_private_and_publishing_updates_the_page_at_once(self):
        item = self.create()
        self.assertFalse(item["is_published"])
        self.xray(404)
        item = self.patch(item, is_published=True)
        data = self.xray()
        self.assertEqual((data["questions"], data["indexable"], data["filter"]), (35, False, ""))
        self.assertEqual([(row["name"], row["count"], row["stored"], row["topics"]) for row in data["disciplines"]], [("Português", 20, 0, []), ("Informática", 15, 0, [])])
        self.assertEqual(data["exams"][0]["source_url"], "https://example.test/p.pdf")
        item = self.patch(item, disciplines="Português: 40")
        self.assertEqual(self.xray()["questions"], 40)
        self.patch(item, is_published=False)
        self.xray(404)
        self.assertEqual(AuditEvent.objects.filter(action__startswith="exam_count.").count(), 4)

    def test_counts_join_the_bank_without_hiding_its_topics(self):
        self.bank_exam()
        self.patch(self.create(disciplines="Português: 60"), is_published=True)
        data = self.xray()
        self.assertEqual((data["questions"], len(data["exams"]), data["indexable"], data["filter"]), (90, 2, True, "Banca Teste"))
        first = data["disciplines"][0]
        self.assertEqual((first["count"], first["stored"], first["classified"], first["topics"][0]["name"]), (90, 30, 30, "Crase"))

    def test_validation(self):
        for extra in ({"banca": "999999"}, {"title": " "}, {"role": ""}, {"year": "25"}, {"source_url": "javascript:alert(1)"}, {"disciplines": "nada"}):
            self.assertEqual(self.client.post(URL, self.data(**extra), format="json").status_code, 400, extra)
        self.assertFalse(ExamCount.objects.exists())
        small = self.create(disciplines="Português: 10")
        self.assertIn("pelo menos 30", self.patch(small, 400, is_published=True)["detail"])
        self.assertEqual(self.client.post(URL, self.data(title="PREFEITURA X 2025"), format="json").status_code, 400)
        self.patch({**small, "updated_at": "antigo"}, 409, role="Outro")

    def test_warns_when_the_exam_is_already_in_the_bank(self):
        self.bank_exam()
        self.assertEqual(self.create()["same_exam"], "")
        self.assertEqual(self.create(title="Outra", year="2024")["same_exam"], "Do banco")

    def test_only_editors_write(self):
        item = self.create()
        reader = get_user_model().objects.create_user("leitor", "leitor@example.test", "x", is_staff=True)
        self.client.force_authenticate(reader)
        self.assertFalse(self.client.get(URL).data["can_manage"])
        self.assertEqual(self.client.post(URL, self.data(title="Y"), format="json").status_code, 403)
        self.assertEqual(self.client.delete(f"{URL}{item['id']}/").status_code, 403)
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(URL).status_code, (401, 403))
