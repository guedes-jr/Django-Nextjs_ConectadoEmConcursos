from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import SimpleTestCase, TestCase
from rest_framework.test import APIClient

from apps.chat.services import build_study_context
from apps.questions import moderation
from apps.questions.ingest.duplicates import content_hash
from apps.questions.models import Question
from apps.questions.rich_text import clean_inline, plain_text


class RichTextTests(SimpleTestCase):
    def test_plain_text_keeps_unformatted_content_untouched(self):
        for value in ("", "x < 5 e y > 3", "AT&amp;T", "linha 1\n\nlinha 2"):
            self.assertEqual(plain_text(value), value)

    def test_plain_text_drops_markup(self):
        self.assertEqual(plain_text('<div>Um <b>dois</b></div><div><font color="#dc2626">3 &lt; 5</font></div>'), "Um dois\n3 < 5")
        self.assertEqual(plain_text("a<script>alert(1)</script>b<br>c"), "ab\nc")

    def test_clean_inline_keeps_only_simple_formatting(self):
        self.assertEqual(clean_inline('<b onclick="x()">A</b> <u>B</u> <font color="#DC2626" size="7">C</font>'), '<b>A</b> <u>B</u> <font color="#dc2626">C</font>')
        dirty = '<img src=x onerror=alert(1)><a href="javascript:x()">link</a><script>alert(1)</script><b>ok'
        self.assertEqual(clean_inline(dirty), "link<b>ok</b>")
        self.assertEqual(clean_inline('<font color="red">x</font></i>'), "x")
        self.assertEqual(clean_inline("x < 5"), "x < 5")
        self.assertEqual(clean_inline("<span>&lt;b&gt;</span>"), "<div>&lt;b&gt;</div>")

    def test_formatting_options_does_not_change_the_duplicate_hash(self):
        self.assertEqual(content_hash("Enunciado", ["Certa", "Errada"]), content_hash("Enunciado", ["<u>Certa</u>", '<font color="#2563eb"><b>Errada</b></font>']))


class FormattedQuestionTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user("student", password="test-password")
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.question = Question.objects.create(
            discipline="Português", banca="FGV", year=2026, statement="Enunciado", options=["A <u>casa</u>", "B"],
            correct_answer=0, explanation="Porque <b>sim</b>.", status=Question.Status.PENDING,
        )

    def test_minimum_explanation_counts_visible_characters(self):
        markup = "<b>a</b>" * 20
        with self.assertRaises(ValidationError):
            moderation.approve(self.question, self.user, markup)
        text = f"<b>{'a' * moderation.MIN_EXPLANATION_CHARS}</b>"
        moderation.approve(self.question, self.user, text)
        self.assertEqual(self.question.explanation, text)

    def test_ai_context_receives_text_without_markup(self):
        context = build_study_context(questions=[self.question])
        self.assertIn("0: A casa | 1: B", context)
        self.assertIn("Porque sim.", context)

    def test_student_comment_formatting_is_cleaned_and_limited_by_visible_text(self):
        Question.objects.filter(pk=self.question.pk).update(status=Question.Status.APPROVED)
        url = f"/api/questions/{self.question.pk}/comments/"
        response = self.client.post(url, {"content": '<b>Regra</b>: <font color="#dc2626">atenção</font><img src=x onerror=alert(1)>'}, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["content"], '<b>Regra</b>: <font color="#dc2626">atenção</font>')
        self.assertEqual(self.client.post(url, {"content": f"<b>{'a' * 2000}</b>"}, format="json").status_code, 201)
        self.assertEqual(self.client.post(url, {"content": "a" * 2001}, format="json").status_code, 400)
        self.assertEqual(self.client.post(url, {"content": "<b> </b><br>"}, format="json").status_code, 400)
        edited = self.client.patch(f"/api/comments/{response.data['id']}/", {"content": "<script>x</script><i>ok</i>"}, format="json")
        self.assertEqual(edited.data["content"], "<i>ok</i>")
