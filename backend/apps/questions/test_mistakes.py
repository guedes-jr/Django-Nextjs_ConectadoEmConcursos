from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.questions.models import Question, UserAnswer


class MistakesTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user("student", password="test-password")
        self.other = get_user_model().objects.create_user("other", password="test-password")
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def question(self, discipline="Português", topic="", status="approved"):
        return Question.objects.create(discipline=discipline, topic=topic, banca="FGV", year=2025, status=status, correct_answer=0,
                                       statement=f"Enunciado {Question.objects.count()}", options=["A", "B"], explanation="x")

    def answer(self, question, *history, user=None):
        """history: pares (dias atrás, acertou)."""
        for days, correct in history:
            item = UserAnswer.objects.create(user=user or self.user, question=question, selected_answer=0 if correct else 1, is_correct=correct)
            UserAnswer.objects.filter(pk=item.pk).update(created_at=timezone.now() - timedelta(days=days))

    def summary(self):
        data = self.client.get("/api/mistakes/").json()
        return data["redo"], data["waiting"], data["learned"]

    def listed(self, query=""):
        return {item["id"] for item in self.client.get(f"/api/questions/?progress=mistakes{query}").data["results"]}

    def test_question_leaves_after_right_answers_on_two_days(self):
        cases = {
            "redo": [[(3, False)], [(5, True), (4, True), (3, False)], [(3, False), (2, True)], [(3, False), (2, True), (2, True)], [(4, False), (3, True), (2, True), (1, False)]],
            "waiting": [[(3, False), (0, True)]],
            "learned": [[(3, False), (2, True), (1, True)], [(3, False), (2, True), (0, True)]],
        }
        redo = set()
        for state, histories in cases.items():
            for history in histories:
                question = self.question()
                self.answer(question, *history)
                if state == "redo":
                    redo.add(question.id)
        self.answer(self.question(), (1, True))  # Nunca errou: fica fora.
        self.assertEqual(self.summary(), (5, 1, 2))
        self.assertEqual(self.listed(), redo)

    def test_groups_by_discipline_and_topic(self):
        for discipline, topic in (("Português", "Crase"), ("Português", "Crase"), ("Português", ""), ("Direito", "Atos")):
            self.answer(self.question(discipline, topic), (1, False))
        self.assertEqual(self.client.get("/api/mistakes/").json()["disciplines"], [
            {"name": "Português", "total": 3, "topics": [{"name": "Crase", "total": 2}]},
            {"name": "Direito", "total": 1, "topics": [{"name": "Atos", "total": 1}]},
        ])
        self.assertEqual(len(self.listed("&discipline=Português&topic=Crase")), 2)

    def test_only_own_answers_and_visible_questions(self):
        self.answer(self.question(), (1, False), user=self.other)
        self.answer(self.question(status="pending"), (1, False))
        self.assertEqual(self.summary(), (0, 0, 0))
        self.assertEqual(self.listed(), set())
        self.assertIn(APIClient().get("/api/mistakes/").status_code, (401, 403))

    def test_answering_through_the_api_moves_the_question(self):
        question = self.question()
        self.client.post(f"/api/questions/{question.id}/answer/", {"selected_answer": 1}, format="json")
        self.assertEqual(self.summary(), (1, 0, 0))
        self.client.post(f"/api/questions/{question.id}/answer/", {"selected_answer": 0}, format="json")
        self.assertEqual(self.summary(), (0, 1, 0))
