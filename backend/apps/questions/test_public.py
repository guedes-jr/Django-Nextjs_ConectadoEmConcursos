import json
from datetime import timedelta

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from apps.concursos.models import Concurso, Syllabus, SyllabusItem
from apps.questions.models import Exam, Question, SupportText
from apps.questions.rich_text import public_html


class PublicPagesTests(TestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.exam = Exam.objects.create(title="Prova aberta", banca="FGV", year=2025, role="Analista", institution="Tribunal")

    def question(self, statement, **extra):
        data = {"exam": self.exam, "discipline": "Português", "banca": "FGV", "year": 2025, "options": [f"{statement} sim", f"{statement} não"],
                "correct_answer": 1, "explanation": "SEGREDO da explicação", "status": "approved", **extra}
        return Question.objects.create(statement=statement, **data)

    def ids(self):
        cache.clear()
        return [item["id"] for item in self.client.get("/api/public/sitemap/").json()["questions"]]

    def test_visitor_sees_the_question_but_never_the_answer(self):
        support = SupportText.objects.create(title="Texto", content="CONTEUDO DE APOIO")
        question = self.question("Assinale a alternativa <b>correta</b> sobre a concordância verbal.", support_text=support)
        response = self.client.get(f"/api/public/questions/{question.id}/")
        self.assertEqual(response.status_code, 200)
        data, body = response.json(), response.content.decode()
        self.assertIn("<b>correta</b>", data["statement"])
        self.assertTrue(data["has_support_text"])
        for secret in ("correct_answer", "explanation", "SEGREDO", "CONTEUDO DE APOIO"):
            self.assertNotIn(secret, body)

    def test_hidden_short_image_and_third_party_questions_stay_out(self):
        good = self.question("Enunciado completo e suficientemente longo para a página aberta.")
        hidden = Exam.objects.create(title="Oculta", banca="FGV", year=2024, is_published=False)
        blocked = [
            self.question("Questão pendente com enunciado longo o bastante para entrar.", status="pending"),
            self.question("Questão de prova oculta com enunciado longo o bastante.", exam=hidden),
            self.question("Questão sem prova com enunciado longo o bastante aqui.", exam=None),
            self.question("Curta demais?"),
            self.question("Observe a figura e responda ao que se pede. [[image:https://example.test/a.png]]"),
            self.question("Questão com comentário de outra plataforma na explicação.", explanation="Fonte: QConcursos"),
        ]
        self.assertEqual(self.ids(), [good.id])
        for question in blocked:
            self.assertEqual(self.client.get(f"/api/public/questions/{question.id}/").status_code, 404)

    def test_repeated_questions_appear_once(self):
        options = ["alternativa um", "alternativa dois"]
        first = self.question("No texto, a expressão ‘a ponto de’ (R.8) foi empregada com qual sentido?", options=options)
        self.question("No texto, a expressão ‘a ponto de’ (L.8) foi empregada com qual sentido?", options=options)
        self.question("No texto, a expressão 'a ponto de' (R.8) foi empregada com qual sentido?", options=options[::-1])
        other = self.question("Qual é o antônimo da palavra destacada no terceiro parágrafo?", options=options)
        self.assertEqual(self.ids(), [first.id, other.id])

    def test_question_leaves_as_soon_as_it_is_unpublished(self):
        question = self.question("Enunciado completo e suficientemente longo para a página aberta.")
        url = f"/api/public/questions/{question.id}/"
        self.assertEqual(self.client.get(url).status_code, 200)
        Question.objects.filter(pk=question.pk).update(status="pending")
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_discipline_pages(self):
        for index in range(21):
            self.question(f"Enunciado {index:02d} " + chr(97 + index) * 40)
        self.question("Uma única questão desta disciplina, longa o bastante.", discipline="Arquivologia")
        self.assertEqual(self.client.get("/api/public/questions/").json(), {"count": 22, "disciplines": [{"slug": "portugues", "name": "Português", "count": 21}]})
        second = self.client.get("/api/public/questions/?discipline=portugues&page=2").json()
        self.assertEqual((second["pages"], len(second["results"])), (2, 1))
        for query in ("discipline=portugues&page=3", "discipline=portugues&page=0", "discipline=portugues&page=x", "discipline=arquivologia", "discipline=nada"):
            self.assertEqual(self.client.get(f"/api/public/questions/?{query}").status_code, 404, query)

    def test_only_contests_with_own_content_are_indexed(self):
        base = {"source": "manual", "editorial_status": "published", "deadline": timezone.localdate() + timedelta(days=9)}
        own = Concurso.objects.create(external_id="a", title="Conselho Regional", description='Edital <script>x()</script><a href="https://x.test">aqui</a>', **base)
        plain = Concurso.objects.create(external_id="b", title="Prefeitura", **base)
        draft = Concurso.objects.create(external_id="c", title="Rascunho", source="manual", editorial_status="archived")
        syllabus = Syllabus.objects.create(concurso=own, role="Analista", is_published=True)
        SyllabusItem.objects.create(syllabus=syllabus, discipline="Português", name="Crase")
        Syllabus.objects.create(concurso=plain, role="Não publicado")
        data = self.client.get(f"/api/public/concursos/{own.id}/").json()
        self.assertEqual((data["indexable"], data["status"], data["description"]), (True, "open", "Edital aqui"))
        self.assertEqual(data["syllabi"][0]["disciplines"], [{"name": "Português", "items": ["Crase"]}])
        other = self.client.get(f"/api/public/concursos/{plain.id}/").json()
        self.assertEqual((other["indexable"], other["syllabi"]), (False, []))
        self.assertEqual(self.client.get(f"/api/public/concursos/{draft.id}/").status_code, 404)
        self.assertEqual([item["id"] for item in self.client.get("/api/public/sitemap/").json()["concursos"]], [own.id])

    def test_public_html_is_safe(self):
        self.assertEqual(public_html("a < b\nc & d"), "a &lt; b<br>c &amp; d")
        dirty = '<p onclick="x()">Oi <img src=x onerror=x()><a href="javascript:x()">link</a><script>x()</script><u>fim'
        self.assertEqual(public_html(dirty), "<p>Oi link<u>fim</u></p>")
        self.assertNotIn("<script", public_html("&lt;script&gt;<b>x</b>"))
        self.assertNotIn("onerror", json.dumps(public_html("<b onerror=1>x</b>")))
