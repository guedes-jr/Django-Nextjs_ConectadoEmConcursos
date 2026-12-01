from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from datetime import timedelta
from unittest.mock import patch
from rest_framework.test import APIClient

from decimal import Decimal
from .mental_engine import calcular_xp, gerar_questao
from .models import MentalLearnedQuestion, MentalProgress, MentalSession


class MentalTrainingTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="treino")
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_speed_scoring_boundaries(self):
        self.assertEqual(calcular_xp(1.8, True, "velocidade"), 35)
        self.assertEqual(calcular_xp(3.1, True, "brutal"), 35)
        self.assertEqual(calcular_xp(1, False, "brutal"), 0)

    def test_decimal_questions_are_exact_at_each_high_level(self):
        for operation in ("soma", "subtracao", "multiplicacao", "divisao"):
            for level in range(61, 101):
                question = gerar_questao(operation, level)
                left, operator, right = question["expressao"].replace(",", ".").split()
                a, b = Decimal(left), Decimal(right)
                expected = {"+": lambda: a + b, "−": lambda: a - b, "×": lambda: a * b, "÷": lambda: a / b}[operator]()
                self.assertEqual(Decimal(question["resposta"]), expected)

    def test_decimal_answer_accepts_comma(self):
        session = MentalSession.objects.create(user=self.user, operation="soma", mode="tranquilo", question={"expressao": "1,2 + 2,3", "resposta": "3.5"}, question_started_at=timezone.now())
        response = self.client.post(f"/api/mental/sessions/{session.id}/answer/", {"answer": "3,50"}, format="json")
        self.assertTrue(response.data["correct"])

    def test_invalid_answer_does_not_consume_question(self):
        session = MentalSession.objects.create(user=self.user, operation="soma", mode="tranquilo", question={"expressao": "2 + 3", "resposta": 5}, question_started_at=timezone.now())
        url = f"/api/mental/sessions/{session.id}/answer/"
        self.assertEqual(self.client.post(url, {"answer": "abc"}, format="json").status_code, 400)
        session.refresh_from_db()
        self.assertEqual((session.wrong, session.question["resposta"]), (0, 5))
        self.assertTrue(self.client.post(url, {"answer": "5"}, format="json").data["correct"])

    def test_summary_includes_unfinished_session_and_records_only_finished(self):
        MentalSession.objects.create(user=self.user, operation="soma", mode="tranquilo", correct=3, xp=30)
        MentalSession.objects.create(user=self.user, operation="soma", mode="tranquilo", correct=2, xp=20, finished_at=timezone.now())
        data = self.client.get("/api/mental/summary/").data
        self.assertEqual((data["xp"], data["correct"], data["games"], data["records"]["soma"]), (50, 5, 1, 2))

    def test_question_reports_remaining_server_time(self):
        session = MentalSession.objects.create(user=self.user, operation="soma", mode="velocidade", question={"expressao": "2 + 3", "resposta": 5}, question_started_at=timezone.now() - timedelta(seconds=5))
        data = self.client.post(f"/api/mental/sessions/{session.id}/question/").data
        self.assertEqual(data["time_limit"], 15)
        self.assertGreater(data["remaining_seconds"], 9)
        self.assertLessEqual(data["remaining_seconds"], 10)
        session.question_started_at = timezone.now() - timedelta(seconds=16)
        session.save()
        self.assertTrue(self.client.post(f"/api/mental/sessions/{session.id}/answer/", {"answer": ""}, format="json").data["timeout"])

    def test_progress_advances_and_stale_session_resynchronizes(self):
        progress = MentalProgress.objects.create(user=self.user, operation="soma", level=1, correct_in_level=4)
        first = MentalSession.objects.create(user=self.user, operation="soma", mode="tranquilo", question={"expressao": "2 + 3", "resposta": 5}, question_started_at=timezone.now())
        stale = MentalSession.objects.create(user=self.user, operation="soma", mode="tranquilo", level=1, question={"expressao": "1 + 1", "resposta": 2}, question_started_at=timezone.now())
        result = self.client.post(f"/api/mental/sessions/{first.id}/answer/", {"answer": "5"}, format="json")
        self.assertEqual(result.data["session"]["level"], 2)
        result = self.client.post(f"/api/mental/sessions/{stale.id}/answer/", {"answer": "2"}, format="json")
        self.assertEqual(result.data["session"]["level"], 2)
        progress.refresh_from_db()
        self.assertEqual((progress.level, progress.correct_in_level), (2, 0))
        question = self.client.post(f"/api/mental/sessions/{stale.id}/question/")
        self.assertEqual(question.status_code, 200)
        stale.refresh_from_db()
        self.assertEqual(stale.question["nivel"], 2)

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
