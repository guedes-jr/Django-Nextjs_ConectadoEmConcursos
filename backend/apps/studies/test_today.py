from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.billing.models import Plan, Subscription
from apps.concursos.models import Concurso, Syllabus, SyllabusItem
from apps.questions.models import Question, QuestionReview, Topic, UserAnswer
from .models import StudyPlan, StudyTarget, SyllabusTheory


class Base(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user("aluno-hoje")
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def questions(self, total, topic="", discipline="Português", status="approved"):
        return [Question.objects.create(discipline=discipline, topic=topic, banca="FGV", year=2025, statement=f"{topic} {index}",
                                        options=["A", "B"], correct_answer=0, status=status) for index in range(total)]

    def answer(self, questions, correct, days_ago=1):
        for index, question in enumerate(questions):
            row = UserAnswer.objects.create(user=self.user, question=question, selected_answer=0, is_correct=index < correct)
            UserAnswer.objects.filter(pk=row.pk).update(created_at=timezone.now() - timedelta(days=days_ago))

    def subscribe(self):
        Subscription.objects.filter(user=self.user).update(plan=Plan.objects.get(slug="padrao"))

    def syllabus(self, published=True):
        concurso = Concurso.objects.create(source="manual", external_id=str(Concurso.objects.count()), title="Tribunal")
        syllabus = Syllabus.objects.create(concurso=concurso, role="Técnico", is_published=published)
        self.items = {}
        for position, name in enumerate(["Crase", "Regência", "Pontuação"]):
            topic, _ = Topic.objects.get_or_create(discipline="Português", name=name)
            item = SyllabusItem.objects.create(syllabus=syllabus, discipline="Língua Portuguesa", name=name, position=position)
            item.topics.add(topic)
            self.items[name] = item
        return syllabus

    def today(self):
        response = self.client.get("/api/today/")
        self.assertEqual(response.status_code, 200)
        return response.data

    def kinds(self):
        return [task["kind"] for task in self.today()["tasks"]]


class TodayTests(Base):
    def test_new_student_gets_a_starting_point(self):
        self.assertEqual(self.today()["tasks"], [])
        self.questions(3)
        self.assertEqual(self.kinds(), ["start"])
        self.assertEqual(APIClient().get("/api/today/").status_code, 403)

    def test_priority_order_and_time_budget(self):
        self.subscribe()
        syllabus = self.syllabus()
        StudyTarget.objects.create(user=self.user, syllabus=syllabus)
        weak = self.questions(6, "Regência")
        self.answer(weak, correct=2)
        self.questions(2, "Crase")
        for question in weak[:5]:
            QuestionReview.objects.create(user=self.user, question=question, next_review_at=timezone.now() - timedelta(hours=1))
        self.client.post("/api/study-plans/", {"kind": "trilha", "goal": "Tribunal", "disciplines": ["Direito"],
                                               "weekdays": list(range(7)), "minutes_per_day": 120}, format="json")
        data = self.today()
        self.assertEqual([task["kind"] for task in data["tasks"]], ["review", "plan", "weak", "new_topic"])
        self.assertEqual((data["planned_minutes"], data["minutes"], data["left_blocks"]), (110, 120, 1))
        StudyPlan.objects.all().delete()
        data = self.today()
        self.assertEqual([(task["kind"], task["topic"]) for task in data["tasks"]], [("review", None), ("weak", "Regência"), ("new_topic", "Crase")])
        self.assertEqual(data["tasks"][1]["accuracy"], 33)

    def test_large_review_backlog_does_not_take_the_whole_day(self):
        for question in self.questions(40):
            QuestionReview.objects.create(user=self.user, question=question, is_marked=True)
        hidden = self.questions(1, status="pending")[0]
        QuestionReview.objects.create(user=self.user, question=hidden, is_marked=True)
        task = self.today()["tasks"][0]
        self.assertEqual((task["questions"], task["total"], task["minutes"]), (15, 40, 30))

    def test_expired_plans_are_ignored_and_missing_blocks_are_created(self):
        body = {"kind": "trilha", "goal": "X", "disciplines": ["Direito"], "weekdays": list(range(7)), "minutes_per_day": 60}
        self.client.post("/api/study-plans/", body, format="json")
        plan = StudyPlan.objects.get()
        plan.blocks.all().delete()
        self.assertEqual(self.kinds(), ["plan", "plan"])
        StudyPlan.objects.update(exam_date=timezone.localdate() - timedelta(days=1))
        self.assertEqual(self.kinds(), [])

    def test_weak_discipline_disappears_after_practice(self):
        self.answer(self.questions(6), correct=1)
        task = self.today()["tasks"][0]
        self.assertEqual((task["kind"], task["discipline"], task["topic"], task["accuracy"]), ("weak", "Português", None, 17))
        self.answer(self.questions(10), correct=0, days_ago=0)
        self.assertEqual(self.kinds(), [])

    def test_free_plan_does_not_receive_topic_level_diagnosis(self):
        StudyTarget.objects.create(user=self.user, syllabus=self.syllabus())
        self.answer(self.questions(6, "Regência"), correct=2)
        self.assertEqual([(task["kind"], task["topic"]) for task in self.today()["tasks"]], [("weak", None)])


class SyllabusTests(Base):
    def test_target_requires_published_syllabus_and_future_date(self):
        syllabus = self.syllabus(published=False)
        url = "/api/study-target/"
        self.assertEqual(self.client.put(url, {"syllabus": syllabus.id}, format="json").status_code, 400)
        self.assertEqual(self.client.get(f"/api/syllabi/{syllabus.id}/").status_code, 404)
        Syllabus.objects.update(is_published=True)
        past = (timezone.localdate() - timedelta(days=1)).isoformat()
        self.assertEqual(self.client.put(url, {"syllabus": syllabus.id, "exam_date": past}, format="json").status_code, 400)
        future = (timezone.localdate() + timedelta(days=30)).isoformat()
        response = self.client.put(url, {"syllabus": syllabus.id, "exam_date": future}, format="json")
        self.assertEqual((response.status_code, response.data["days_left"]), (200, 30))
        self.assertEqual(self.client.get(f"/api/concursos/{syllabus.concurso_id}/syllabi/").data[0]["items"], 3)
        Syllabus.objects.update(is_published=False)
        self.assertIsNone(self.today()["target"])
        self.assertEqual(self.client.delete(url).status_code, 204)

    def test_free_plan_sees_the_list_without_progress(self):
        syllabus = self.syllabus()
        self.answer(self.questions(6, "Crase"), correct=6)
        data = self.client.get(f"/api/syllabi/{syllabus.id}/").data
        self.assertFalse(data["progress_enabled"])
        self.assertEqual([item["name"] for item in data["items"]], ["Crase", "Regência", "Pontuação"])
        self.assertEqual(data["items"][0]["available_questions"], 6)
        self.assertNotIn("accuracy", data["items"][0])
        response = self.client.put(f"/api/syllabus-items/{data['items'][0]['id']}/theory/", {"done": True}, format="json")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(SyllabusTheory.objects.exists())

    def test_status_uses_latest_answer_and_the_agreed_thresholds(self):
        self.subscribe()
        syllabus = self.syllabus()
        crase = self.questions(10, "Crase")
        self.answer(crase, correct=7, days_ago=3)
        self.answer(self.questions(5, "Regência"), correct=2)

        def status():
            return {item["name"]: (item["status"], item["accuracy"]) for item in self.client.get(f"/api/syllabi/{syllabus.id}/").data["items"]}
        self.assertEqual(status(), {"Crase": ("in_progress", 70), "Regência": ("reinforce", 40), "Pontuação": ("not_started", None)})
        self.answer(crase[7:8], correct=1)  # Refez uma que tinha errado.
        url = f"/api/syllabus-items/{self.items['Pontuação'].id}/theory/"
        self.assertEqual(self.client.put(url, {"done": True}, format="json").status_code, 200)
        self.assertEqual(status()["Crase"], ("mastered", 80))
        self.assertEqual(status()["Pontuação"], ("in_progress", None))
        self.client.put(url, {"done": False}, format="json")
        self.assertEqual(status()["Pontuação"], ("not_started", None))
