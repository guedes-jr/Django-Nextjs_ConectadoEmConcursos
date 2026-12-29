from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import TestCase
from rest_framework.test import APIClient

from apps.questions.ingest.parsers import parse_json_text, parse_xml_text
from apps.questions.ingest.pipeline import run_items
from apps.questions.models import Question, QuestionSource

MANUAL = "/api/backoffice/content/questions/manual/"


class QuestionTopicTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user("editor", password="safe", is_staff=True)
        self.user.groups.add(Group.objects.get(name="Administrador"))
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.payload = {"statement": "Há crase em qual opção?", "banca": "FGV", "discipline": "Português",
                        "year": 2026, "options": ["A", "B"], "correct_answer": 0}

    def question(self, **overrides):
        data = {**self.payload, "status": Question.Status.APPROVED, **overrides}
        return Question.objects.create(**data)

    def test_manual_question_saves_edits_and_filters_topic(self):
        created = self.client.post(MANUAL, {**self.payload, "topic": "  Crase "}, format="json")
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.data["topic"], "Crase")
        self.assertEqual(self.client.get(MANUAL, {"topic": "cras", "page": 1}).data["count"], 1)
        self.assertEqual(self.client.get(MANUAL, {"topic": "verbos", "page": 1}).data["count"], 0)
        url = f"{MANUAL}{created.data['id']}/"
        self.assertEqual(self.client.patch(url, self.payload, format="json").data["topic"], "Crase")
        self.assertEqual(self.client.patch(url, {**self.payload, "topic": ""}, format="json").data["topic"], "")

    def test_topic_is_optional_and_limited(self):
        self.assertEqual(self.client.post(MANUAL, self.payload, format="json").data["topic"], "")
        for invalid in ("x" * 151, None, 7):
            response = self.client.post(MANUAL, {**self.payload, "statement": "Outro", "topic": invalid}, format="json")
            self.assertEqual(response.status_code, 400)

    def test_edit_of_approved_question_keeps_topic_when_omitted(self):
        question = self.question()
        url = "/api/backoffice/content/questions/"
        data = {**self.payload, "id": question.pk, "action": "edit_content", "explanation": "Porque sim."}
        self.assertEqual(self.client.patch(url, {**data, "topic": "Crase"}, format="json").status_code, 200)
        self.assertEqual(self.client.patch(url, data, format="json").status_code, 200)
        question.refresh_from_db()
        self.assertEqual(question.topic, "Crase")
        self.assertEqual(self.client.patch(url, {**data, "topic": "x" * 151}, format="json").status_code, 400)

    def test_student_facets_and_filter_only_expose_visible_topics(self):
        crase = self.question(topic="Crase")
        self.question(statement="Sem assunto")
        self.question(statement="Na fila", topic="Secreto", status=Question.Status.PENDING)
        facets = self.client.get("/api/questions/facets/").data
        self.assertEqual(facets["topics"], [{"discipline": "Português", "topic": "Crase"}])
        response = self.client.get("/api/questions/", {"topic": "crase"})
        self.assertEqual([row["id"] for row in response.data["results"]], [crase.pk])
        self.assertEqual(response.data["results"][0]["topic"], "Crase")
        self.assertEqual(self.client.get("/api/questions/").data["count"], 2)

    def test_import_reads_topic_and_reimport_preserves_classification(self):
        source = QuestionSource.objects.create(slug="topic-test", name="Teste")
        row = ('{"id":"1","statement":"Enunciado importado","options":["A","B"],"correct_answer":0,'
               '"banca":"FGV","year":2026,"discipline":"Português"%s}')
        run_items(source, parse_json_text("[" + row % ',"assunto":"Crase"' + "]"))
        self.assertEqual(Question.objects.get(external_id="1").topic, "Crase")
        run_items(source, parse_json_text("[" + row % "" + "]"))
        self.assertEqual(Question.objects.get(external_id="1").topic, "Crase")

    def test_xml_topic_does_not_replace_discipline(self):
        item, = parse_xml_text("""<questions><question id="1"><subject>portugues</subject><topic>Crase</topic>
            <institution>fgv</institution><year>2025</year><statement>Texto</statement><correct_answer>A</correct_answer>
            <options><option letter="A">Sim</option><option letter="B">Não</option></options></question></questions>""")
        self.assertEqual((item.discipline, item.topic), ("Portugues", "Crase"))
