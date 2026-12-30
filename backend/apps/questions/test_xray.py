from django.core.cache import cache
from django.test import TestCase

from apps.concursos.models import Concurso
from apps.questions.models import BancaCatalog, Exam, Question
from apps.questions.naming import resolve_banca_catalog
from apps.questions.xray import root_disciplines


class XrayTests(TestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.banca = resolve_banca_catalog("IBFC") or BancaCatalog.objects.create(name="IBFC", slug="ibfc")

    def exam(self, groups, role="Tecnico", **extra):
        """groups: [(disciplina, assunto, quantidade)]"""
        exam = Exam.objects.create(**{"title": f"Prova {Exam.objects.count()}", "banca": "IBFC", "year": 2024, "role": role, **extra})
        Question.objects.bulk_create([
            Question(exam=exam, discipline=discipline, topic=topic, statement=f"{exam.id} {discipline} {topic} {index}", banca=exam.banca, year=exam.year,
                     options=["a", "b"], correct_answer=1, explanation="SEGREDO", status="approved")
            for discipline, topic, amount in groups for index in range(amount)])
        cache.clear()
        return exam

    def get(self, path="", status=200):
        response = self.client.get(f"/api/public/xray/{path}")
        self.assertEqual(response.status_code, status)
        return response.json() if status == 200 else None

    def test_counts_disciplines_and_topics_across_exams(self):
        self.exam([("Português", "Crase", 12), ("Português", "Pontuação", 6), ("Informática", "", 12)])
        self.exam([("Português", "Crase", 10), ("Direito", "", 20)], year=2026)
        data = self.get(f"{self.banca.slug}/")
        self.assertEqual((data["questions"], len(data["exams"]), data["years"], data["indexable"]), (60, 2, [2024, 2026], True))
        first, second = data["disciplines"][:2]
        self.assertEqual((first["name"], first["count"], first["percent"], first["exams"]), ("Português", 28, 46.7, 2))
        self.assertEqual([(t["name"], t["count"]) for t in first["topics"]], [("Crase", 22), ("Pontuação", 6)])
        self.assertEqual((second["name"], second["exams"], second["topics"]), ("Direito", 1, []))
        self.assertNotIn("SEGREDO", str(data))

    def test_partial_hidden_and_unknown_exams_are_left_out(self):
        self.exam([("Português", "", 29)])
        self.exam([("Português", "", 40)], is_published=False)
        self.exam([("Português", "", 40)], banca="Banca inexistente XYZ")
        self.assertEqual(self.get()["results"], [])
        self.get(f"{self.banca.slug}/", 404)

    def test_new_exam_appears_without_waiting_for_the_cache(self):
        first = self.exam([("Português", "", 30)])
        self.assertEqual(len(self.get(f"{self.banca.slug}/")["exams"]), 1)
        second = Exam.objects.create(title="Nova", banca="IBFC", year=2026, role="Tecnico")
        Question.objects.bulk_create([Question(exam=second, discipline="Português", statement=f"nova {index}", banca="IBFC", year=2026, options=["a", "b"],
                                               correct_answer=1, status="approved") for index in range(30)])
        self.assertEqual(len(self.get(f"{self.banca.slug}/")["exams"]), 2)
        Exam.objects.filter(pk=first.pk).update(is_published=False)
        self.assertEqual([exam["title"] for exam in self.get(f"{self.banca.slug}/")["exams"]], ["Nova"])

    def test_topics_need_most_of_the_discipline_classified(self):
        self.exam([("Português", "Crase", 15), ("Português", "", 15)])
        self.assertEqual(self.get(f"{self.banca.slug}/")["disciplines"][0]["topics"], [])

    def test_roles_have_their_own_page_and_only_trends_go_to_google(self):
        self.exam([("Português", "", 30)], role="Professor Educacao Basica")
        self.exam([("Português", "", 30)], role="Professor Educação Básica")
        self.exam([("Enfermagem", "", 30)], role="Enfermeiro")
        slug = self.banca.slug
        data = self.get(f"{slug}/")
        self.assertEqual([(role["name"], role["exams"]) for role in data["roles"]], [("Professor Educação Básica", 2), ("Enfermeiro", 1)])
        role = self.get(f"{slug}/professor-educacao-basica/")
        self.assertEqual([item["name"] for item in role["disciplines"]], ["Português"])
        self.assertFalse(self.get(f"{slug}/enfermeiro/")["indexable"])
        self.get(f"{slug}/outro/", 404)
        self.assertEqual(self.client.get("/api/public/sitemap/").json()["xray"], [slug, f"{slug}/professor-educacao-basica"])

    def test_single_role_does_not_repeat_the_banca_page(self):
        self.exam([("Português", "", 30)])
        self.assertEqual(self.get(f"{self.banca.slug}/")["roles"], [])

    def test_contest_page_points_to_the_banca(self):
        concurso = Concurso.objects.create(title="Concurso", banca=self.banca, editorial_status="published")
        path = f"/api/public/concursos/{concurso.id}/"
        self.assertEqual(self.client.get(path).json()["xray"], "")
        self.exam([("Português", "", 30)])
        self.assertEqual(self.client.get(path).json()["xray"], self.banca.slug)

    def test_imported_names_return_to_the_discipline(self):
        names = {"Português", "Direito Administrativo", "Português Sintaxe , Conectivos", "Direito Administrativo Atos , Conceito",
                 "Psicologia Psicologia e Organizações", "Português e Redação", "Informática", "Noções de Informática", "Noções de Vigilância"}
        roots = root_disciplines(names)
        self.assertEqual(roots["Português Sintaxe , Conectivos"], "Português")
        self.assertEqual(roots["Direito Administrativo Atos , Conceito"], "Direito Administrativo")
        self.assertEqual(roots["Psicologia Psicologia e Organizações"], "Psicologia")
        self.assertEqual(roots["Português e Redação"], "Português e Redação")
        self.assertEqual((roots["Noções de Informática"], roots["Noções de Vigilância"]), ("Informática", "Noções de Vigilância"))
