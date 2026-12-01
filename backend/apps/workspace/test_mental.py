from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from datetime import timedelta
from unittest.mock import patch
from rest_framework.test import APIClient

from .mental_engine import calcular_xp
from .models import MentalLearnedQuestion, MentalSession


class MentalTrainingTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="treino")
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_speed_scoring_boundaries(self):
        self.assertEqual(calcular_xp(1.8, True, "velocidade"), 35)
        self.assertEqual(calcular_xp(3.1, True, "brutal"), 35)
        self.assertEqual(calcular_xp(1, False, "brutal"), 0)

    def test_server_validates_answer_only_once_and_finishes_idempotently(self):
        session = MentalSession.objects.create(user=self.user, operation="soma", mode="tranquilo", question={"expressao": "2 + 3", "resposta": 5}, question_started_at=timezone.now() - timedelta(seconds=5))
        url = f"/api/mental/sessions/{session.id}/answer/"
        self.assertEqual(self.client.post(url, {"answer": 5}, format="json").data["xp_gained"], 10)
        self.assertEqual(self.client.post(url, {"answer": 5}, format="json").status_code, 400)
        finish = f"/api/mental/sessions/{session.id}/finish/"
        self.client.post(finish)
        self.client.post(finish)
        session.refresh_from_db()
        self.assertEqual((session.correct, session.xp), (1, 10))

    def test_private_profile_is_excluded_from_ranking(self):
        self.user.profile.show_in_ranking = False
        self.user.profile.save(update_fields=["show_in_ranking"])
        MentalSession.objects.create(user=self.user, operation="soma", mode="velocidade", correct=3, finished_at=timezone.now())
        self.assertEqual(self.client.get("/api/mental/ranking/").data, [])

    def test_learned_question_returns_for_review_and_diagnostic(self):
        session = MentalSession.objects.create(user=self.user, operation="soma", mode="tranquilo", question={"operacao": "soma", "expressao": "2 + 3", "resposta": 5}, question_started_at=timezone.now())
        answer = f"/api/mental/sessions/{session.id}/answer/"
        self.assertEqual(self.client.post(answer, {"learn": True}, format="json").data["xp_gained"], 2)
        learned = MentalLearnedQuestion.objects.get(user=self.user)
        session.question = {"operacao": "soma", "expressao": "1 + 1", "resposta": 2}
        session.question_started_at = timezone.now()
        session.save()
        self.client.post(answer, {"answer": 2}, format="json")
        with patch("apps.workspace.mental_api.random.random", return_value=0):
            response = self.client.post(f"/api/mental/sessions/{session.id}/question/")
        self.assertTrue(response.data["review"])
        self.assertEqual(response.data["expression"], "2 + 3")
        self.client.post(answer, {"answer": 5}, format="json")
        learned.refresh_from_db()
        self.assertTrue(learned.mastered)
        diagnostic = self.client.get("/api/mental/diagnostic/").data
        soma = next(row for row in diagnostic["performance"] if row["operation"] == "soma")
        self.assertEqual((soma["correct"], soma["learn"], diagnostic["mastered"]), (2, 1, 1))
