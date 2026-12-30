import json
from unittest.mock import Mock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.concursos.models import Concurso, Syllabus, SyllabusItem
from apps.concursos.syllabus import parse_syllabus
from apps.questions.models import Question, Topic, TopicSuggestion
from apps.studies.models import StudyTarget, SyllabusTheory

BASE = "/api/backoffice/content/"


class ParserTests(TestCase):
    def pairs(self, text):
        return [(row["discipline"], row["name"]) for row in parse_syllabus(text)]

    def test_inline_numbering_keeps_law_numbers(self):
        self.assertEqual(self.pairs("LÍNGUA PORTUGUESA: 1 Ortografia oficial. 2 Sintaxe. 2.1 Crase.\n"
                                    "DIREITO: 1 Lei nº 8.112/1990 e alterações. 2 Poder Judiciário (art. 92 a 126)."), [
            ("Língua Portuguesa", "Ortografia oficial"), ("Língua Portuguesa", "Sintaxe"), ("Língua Portuguesa", "Crase"),
            ("Direito", "Lei nº 8.112/1990 e alterações"), ("Direito", "Poder Judiciário (art. 92 a 126)")])

    def test_line_lists_and_semicolons(self):
        self.assertEqual(self.pairs("Matemática\n1. Porcentagem\n2) Regra de três\nInformática:\n- Redes; Internet\n"
                                    "Direito Constitucional: Direitos fundamentais; Remédios."), [
            ("Matemática", "Porcentagem"), ("Matemática", "Regra de três"), ("Informática", "Redes"), ("Informática", "Internet"),
            ("Direito Constitucional", "Direitos fundamentais"), ("Direito Constitucional", "Remédios")])

    def test_duplicates_and_empty_text(self):
        self.assertEqual(self.pairs("PORTUGUÊS: 1 Crase. 2 CRASE."), [("Português", "Crase")])
        self.assertEqual(self.pairs(" \n "), [])


class Base(TestCase):
    def setUp(self):
        self.admin = get_user_model().objects.create_superuser("conteudo", "conteudo@example.test", "x")
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def question(self, **extra):
        return Question.objects.create(**{"discipline": "Português", "banca": "FGV", "year": 2025, "statement": "<p>Use a crase</p>",
                                          "options": ["A", "B"], "correct_answer": 0, "status": "approved", **extra})


class SyllabusAdminTests(Base):
    def setUp(self):
        super().setUp()
        self.concurso = Concurso.objects.create(source="manual", external_id="1", title="Tribunal")
        self.topic = Topic.objects.create(discipline="Português", name="Crase")

    def test_paste_review_publish_and_edit_preserving_progress(self):
        created = self.client.post(BASE + "syllabi/", {"concurso": self.concurso.id, "role": "Técnico"}, format="json")
        self.assertEqual(created.status_code, 201)
        url = f"{BASE}syllabi/{created.data['id']}/"
        self.assertEqual(self.client.patch(url, {"updated_at": created.data["updated_at"], "is_published": True}, format="json").status_code, 400)
        parsed = self.client.post(BASE + "syllabi/parse/", {"text": "LÍNGUA PORTUGUESA: 1 Crase. 2 Regência."}, format="json").data["items"]
        self.assertEqual([row["topics"] for row in parsed], [[self.topic.id], []])
        self.assertFalse(SyllabusItem.objects.exists())
        saved = self.client.patch(url, {"updated_at": created.data["updated_at"], "items": parsed, "is_published": True}, format="json")
        self.assertEqual((saved.status_code, saved.data["items_count"], saved.data["linked_count"]), (200, 2, 1))
        self.assertEqual(self.client.patch(url, {"updated_at": created.data["updated_at"], "items": []}, format="json").status_code, 409)
        first, second = saved.data["items"]
        student = get_user_model().objects.create_user("aluno")
        SyllabusTheory.objects.create(user=student, item_id=first["id"])
        StudyTarget.objects.create(user=student, syllabus_id=saved.data["id"])
        edited = self.client.patch(url, {"updated_at": saved.data["updated_at"], "items": [
            {"id": None, "discipline": "Direito", "name": "Atos", "topics": []}, {**first, "name": "Uso da crase"}]}, format="json")
        self.assertEqual([row["name"] for row in edited.data["items"]], ["Atos", "Uso da crase"])
        self.assertEqual(SyllabusTheory.objects.get().item.name, "Uso da crase")
        self.assertFalse(SyllabusItem.objects.filter(pk=second["id"]).exists())
        self.assertEqual(self.client.delete(url).status_code, 409)

    def test_items_from_another_syllabus_are_not_moved(self):
        other = SyllabusItem.objects.create(syllabus=Syllabus.objects.create(concurso=self.concurso, role="A"), discipline="X", name="Original")
        mine = self.client.post(BASE + "syllabi/", {"concurso": self.concurso.id, "role": "B"}, format="json").data
        self.client.patch(f"{BASE}syllabi/{mine['id']}/", {"updated_at": mine["updated_at"], "items": [
            {"id": other.id, "discipline": "Y", "name": "Outro", "topics": []}]}, format="json")
        other.refresh_from_db()
        self.assertEqual((other.name, other.syllabus.role), ("Original", "A"))

    def test_students_cannot_access(self):
        self.client.force_authenticate(get_user_model().objects.create_user("aluno"))
        for path in ("syllabi/", "topics/", "topics/suggestions/", "topics/classification/?discipline=X"):
            self.assertEqual(self.client.get(BASE + path).status_code, 403, path)


class TopicAdminTests(Base):
    def test_create_import_rename_and_protect(self):
        self.question(topic="Regência")
        response = self.client.post(BASE + "topics/", {"discipline": "Português", "names": ["Crase", " crase ", "Pontuação"]}, format="json")
        self.assertEqual(response.data["created"], 2)
        self.assertEqual(self.client.get(BASE + "topics/", {"discipline": "Português"}).data["outside_list"], ["Regência"])
        self.assertEqual(self.client.post(BASE + "topics/", {"discipline": "Português", "from_questions": True}, format="json").data["created"], 1)
        topic = Topic.objects.get(name="Regência")
        self.assertEqual(self.client.delete(f"{BASE}topics/{topic.id}/").status_code, 409)
        self.assertEqual(self.client.patch(f"{BASE}topics/{topic.id}/", {"name": "CRASE"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(f"{BASE}topics/{topic.id}/", {"name": "Regência verbal"}, format="json").status_code, 200)
        self.assertEqual(Question.objects.get().topic, "Regência verbal")
        self.assertEqual(self.client.delete(f"{BASE}topics/{Topic.objects.get(name='Crase').id}/").status_code, 204)


@override_settings(OPENROUTER_API_KEY="k", OPENROUTER_MODEL="openrouter/free", OPENROUTER_ALLOW_PAID=False)
class ClassificationTests(Base):
    def setUp(self):
        super().setUp()
        self.crase = Topic.objects.create(discipline="Português", name="Crase")
        self.regencia = Topic.objects.create(discipline="Português", name="Regência")
        self.first, self.second, self.third = self.question(), self.question(), self.question()
        self.question(topic="Crase")
        self.question(discipline="Direito")

    def run_batch(self, answer):
        response = Mock(**{"json.return_value": {"model": "m", "choices": [{"message": {"content": answer}}]}})
        with patch("apps.questions.classification.requests.post", return_value=response) as post:
            return self.client.post(BASE + "topics/classification/", {"discipline": "Português"}, format="json"), post

    def test_estimate_sends_nothing(self):
        with patch("apps.questions.classification.requests") as requests:
            data = self.client.get(BASE + "topics/classification/", {"discipline": "Português"}).data
        requests.post.assert_not_called()
        self.assertEqual((data["questions"], data["requests"], data["cost_usd"]), (3, 1, 0.0))
        self.assertGreater(data["input_tokens"], 0)

    def test_paid_model_is_priced_or_reported_as_unknown(self):
        with override_settings(OPENROUTER_MODEL="x/pago", OPENROUTER_ALLOW_PAID=True), patch("apps.questions.classification.requests.get") as get:
            get.return_value.json.return_value = {"data": [{"id": "x/pago", "pricing": {"prompt": "0.001", "completion": "0"}}]}
            data = self.client.get(BASE + "topics/classification/", {"discipline": "Português"}).data
            self.assertAlmostEqual(data["cost_usd"], data["input_tokens"] * 0.001, places=3)
            get.return_value.json.return_value = {"data": []}
            self.assertIsNone(self.client.get(BASE + "topics/classification/", {"discipline": "Português"}).data["cost_usd"])

    def test_suggestions_change_questions_only_after_approval(self):
        answer = "```json\n" + json.dumps({self.first.id: 1, self.second.id: "2", self.third.id: 0, 999999: 1}) + "\n```"
        response, post = self.run_batch(answer)
        self.assertEqual(response.data, {"processed": 3, "suggested": 2, "remaining": 0})
        sent = json.dumps(post.call_args.kwargs["json"], ensure_ascii=False)
        self.assertNotIn("<p>", sent)
        self.assertNotIn("conteudo", sent)
        # Com limite curto, modelos que raciocinam devolvem a resposta vazia.
        self.assertGreaterEqual(post.call_args.kwargs["json"]["max_tokens"], 8000)
        self.assertEqual(Question.objects.filter(topic="").count(), 4)
        listed = self.client.get(BASE + "topics/suggestions/", {"discipline": "Português"}).data
        self.assertEqual((listed["count"], listed["no_match"]), (2, 1))
        by_question = {row["question"]: row["id"] for row in listed["results"]}
        reviewed = self.client.post(BASE + "topics/suggestions/", {"approve": [{"id": by_question[self.first.id], "topic": self.regencia.id}],
                                                                  "reject": [by_question[self.second.id]]}, format="json")
        self.assertEqual(reviewed.data, {"approved": 1, "rejected": 1, "skipped": 0})
        self.first.refresh_from_db(); self.second.refresh_from_db()
        self.assertEqual((self.first.topic, self.second.topic), ("Regência", ""))

    def test_approval_never_overwrites_the_team(self):
        self.run_batch(json.dumps({self.first.id: 1}))
        Question.objects.filter(pk=self.first.pk).update(topic="Regência")
        row = TopicSuggestion.objects.get()
        response = self.client.post(BASE + "topics/suggestions/", {"approve": [{"id": row.id, "topic": self.crase.id}]}, format="json")
        self.assertEqual(response.data["skipped"], 1)
        self.first.refresh_from_db()
        self.assertEqual(self.first.topic, "Regência")

    def test_bad_answers_and_missing_configuration_save_nothing(self):
        for answer in (None, "", "não sei", "[]", json.dumps({self.first.id: 99}), json.dumps({self.first.id: True})):
            self.assertEqual(self.run_batch(answer)[0].status_code, 503, answer)
        with override_settings(OPENROUTER_API_KEY=""):
            response, post = self.run_batch("{}")
            self.assertEqual(response.status_code, 503)
            post.assert_not_called()
        self.assertFalse(TopicSuggestion.objects.exists())
