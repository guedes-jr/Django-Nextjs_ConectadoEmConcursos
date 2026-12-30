import json
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.billing.models import Plan, Subscription
from apps.workspace import essays
from apps.workspace.models import Essay

URL = "/api/essays/"
TEXT = "A mobilidade urbana é um direito. Os onibus esta sempre lotado e isso prejudica o trabalhador. " * 5


def answer(**extra):
    data = {"criterios": {"tema": {"nota": 20, "comentario": "Atende."}, "conteudo": {"nota": 18, "comentario": "Falta repertório."},
                          "organizacao": {"nota": 15, "comentario": ""}, "norma": {"nota": 9, "comentario": "Há desvios."}},
            "resumo": "Bom começo.", "pontos_fortes": ["Tema claro", 3],
            "melhorias": [{"trecho": "Os onibus esta sempre lotado", "problema": "Concordância.", "sugestao": "Os ônibus estão sempre lotados"},
                          {"trecho": "Frase que não existe", "problema": "Inventado."}, "lixo"], **extra}
    return "Segue:\n" + json.dumps(data), "modelo-teste"


@override_settings(OPENROUTER_API_KEY="chave-de-teste", ESSAY_MODEL="teste/modelo")
class EssayTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user("aluna", "aluna@example.test", "x")
        self.plan = Plan.objects.get(slug="avancado")
        Subscription.objects.update_or_create(user=self.user, defaults={"plan": self.plan, "status": "active", "gateway": "local"})
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def send(self, status=201, reply=None, **data):
        """Envia e roda a tarefa; `reply` é o que o provedor devolve."""
        effect = reply if isinstance(reply, list) else [reply or answer()] * 2
        with patch.object(essays, "ask_model", side_effect=effect) as self.ask, self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(URL, {"kind": "redacao", "prompt": "Redija um texto sobre mobilidade urbana.", "text": TEXT, **data}, format="json")
        self.assertEqual(response.status_code, status, response.data)
        # A tarefa roda depois da resposta, como em produção.
        return self.client.get(f"{URL}{response.data['id']}/").data if status == 201 else response.data

    def credits(self):
        return self.client.get(URL).data["credits"]

    def test_result_is_validated_and_the_sum_is_ours(self):
        essay = self.client.get(f"{URL}{self.send()['id']}/").data
        self.assertEqual((essay["status"], essay["score"]), ("done", 62))
        self.assertEqual([row["max"] for row in essay["result"]["criteria"]], [25, 30, 25, 20])
        self.assertEqual([row["excerpt"] for row in essay["result"]["improvements"]], ["Os onibus esta sempre lotado"])
        self.assertEqual(essay["result"]["strengths"], ["Tema claro"])
        self.assertEqual((self.credits()["used"], self.credits()["left"]), (1, 9))

    def test_provider_receives_the_text_but_nothing_about_the_student(self):
        self.send(reference="Citar transporte coletivo.")
        sent = json.dumps(self.ask.call_args.args[0], ensure_ascii=False)
        self.assertIn("mobilidade urbana", sent)
        self.assertIn("Citar transporte coletivo.", sent)
        for private in ("aluna", "example.test"):
            self.assertNotIn(private, sent)

    def test_bad_answers_fail_without_spending_and_can_be_retried(self):
        bad = json.loads(answer()[0].split("\n", 1)[1])
        for reply in ("texto solto", "{}", json.dumps({**bad, "criterios": {**bad["criterios"], "tema": {"nota": 90}}}),
                      json.dumps({**bad, "criterios": {"tema": {"nota": 10}}}), json.dumps({**bad, "criterios": {**bad["criterios"], "norma": {"nota": "dez"}}})):
            self.assertEqual(self.send(reply=(reply, "m"))["status"], "failed", reply)
        self.assertEqual(self.ask.call_count, 2)
        self.assertEqual(self.credits()["used"], 0)
        essay = Essay.objects.first()
        with patch.object(essays, "ask_model", return_value=answer()), self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.post(f"{URL}{essay.id}/retry/").status_code, 200)
        essay.refresh_from_db()
        self.assertEqual((essay.status, essay.attempts, self.credits()["used"]), ("done", 2, 1))
        self.assertEqual(self.client.post(f"{URL}{essay.id}/retry/").status_code, 409)

    def test_second_try_saves_a_badly_formatted_first_answer(self):
        self.assertEqual(self.send(reply=[("ops", "m"), answer()])["status"], "done")

    def test_limits_plan_month_and_deletion(self):
        Plan.objects.filter(pk=self.plan.pk).update(essays_monthly=1)
        essay = self.send()
        self.send(status=429)
        self.assertEqual(self.client.delete(f"{URL}{essay['id']}/").status_code, 204)
        row = Essay.objects.get()
        self.assertEqual((row.text, row.prompt, row.result), ("", "", {}))
        self.assertEqual(self.client.get(f"{URL}{essay['id']}/").status_code, 404)
        self.assertEqual(self.client.get(URL).data["results"], [])
        self.send(status=429)  # Excluir não devolve o crédito.
        Essay.objects.update(started_at=timezone.now() - timedelta(days=32))
        self.send()
        Subscription.objects.filter(user=self.user).update(plan=Plan.objects.get(slug="gratis"))
        self.send(status=403)

    def test_stuck_correction_is_released(self):
        essay = Essay.objects.create(user=self.user, kind="redacao", prompt="p" * 30, text=TEXT, started_at=timezone.now())
        self.send(status=409)
        Essay.objects.filter(pk=essay.pk).update(started_at=timezone.now() - essays.STALE - timedelta(seconds=1))
        self.assertEqual(self.client.get(f"{URL}{essay.pk}/").data["status"], "failed")
        with patch.object(essays, "ask_model", return_value=answer()):
            essays.correct(essay.pk, 1)  # A tarefa atrasada não grava por cima.
        essay.refresh_from_db()
        self.assertEqual(essay.status, "failed")

    def test_validation_privacy_and_availability(self):
        for data in ({"kind": "x"}, {"text": "curto"}, {"prompt": ""}, {"text": "a" * 8001}, {"text": ["lista"]}):
            self.send(status=400, **data)
        essay = self.send()
        other = APIClient()
        self.assertIn(other.get(URL).status_code, (401, 403))
        other.force_authenticate(get_user_model().objects.create_user("outra", "outra@example.test", "x"))
        self.assertEqual(other.get(f"{URL}{essay['id']}/").status_code, 404)
        self.assertEqual(other.delete(f"{URL}{essay['id']}/").status_code, 404)
        self.assertTrue(self.client.get("/api/study-alerts/").data["essays"])
        with override_settings(ESSAY_MODEL=""):
            self.assertFalse(self.client.get("/api/study-alerts/").data["essays"])
            self.send(status=503)

    def test_request_forbids_training_on_the_text(self):
        with patch.object(essays.requests, "post") as post:
            post.return_value.json.return_value = {"model": "teste/modelo", "choices": [{"message": {"content": "x"}}]}
            self.assertEqual(essays.ask_model([]), ("x", "teste/modelo"))
            self.assertEqual((post.call_args.kwargs["json"]["model"], post.call_args.kwargs["json"]["provider"]["data_collection"]), ("teste/modelo", "deny"))
            post.return_value.json.return_value = {"error": {}}
            with self.assertRaises(essays.EssayUnavailable):
                essays.ask_model([])

    def test_question_kind_uses_its_own_criteria(self):
        reply = json.dumps({"criterios": {"conteudo": {"nota": 40}, "comando": {"nota": 15}, "organizacao": {"nota": 10}, "norma": {"nota": 12.4}}})
        essay = self.send(kind="discursiva", reply=(reply, "m"))
        self.assertEqual((essay["score"], essay["result"]["improvements"]), (77, []))
