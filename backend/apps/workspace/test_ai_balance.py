from decimal import Decimal
from unittest.mock import Mock, patch

import requests
from django.contrib.auth import get_user_model
from django.core.management import CommandError, call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.billing.models import Plan, Subscription
from apps.notifications.models import Notification
from apps.workspace import ai_balance, essays
from apps.workspace.models import AiBalance, Essay

ADMIN_URL = "/api/backoffice/ai-balance/"


def replies(credits=10, usage=0, limit=None, status=200):
    def get(url, **kwargs):
        data = {"limit_remaining": limit} if url.endswith("/key") else {"total_credits": credits, "total_usage": usage}
        return Mock(status_code=status, json=lambda: {"data": data}, raise_for_status=lambda: None)
    return patch.object(ai_balance.requests, "get", side_effect=get)


@override_settings(OPENROUTER_API_KEY="chave-de-teste", ESSAY_MODEL="teste/modelo", AI_BALANCE_ALERT_USD=Decimal("2"))
class AiBalanceTests(TestCase):
    def setUp(self):
        self.admin = get_user_model().objects.create_superuser("chefe", "chefe@example.test", "x")
        get_user_model().objects.create_user("editor", "editor@example.test", "x", is_staff=True)
        self.student = get_user_model().objects.create_user("aluna", "aluna@example.test", "x")
        Subscription.objects.update_or_create(user=self.student, defaults={"plan": Plan.objects.get(slug="avancado"), "status": "active", "gateway": "local"})
        self.client = APIClient()
        self.client.force_authenticate(self.student)

    def check(self, **kwargs):
        with replies(**kwargs):
            return ai_balance.check().state

    def send(self):
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post("/api/essays/", {"kind": "redacao", "prompt": "Redija um texto sobre mobilidade.", "text": "palavra " * 60}, format="json")

    def titles(self):
        return list(Notification.objects.order_by("id").values_list("user__username", "title"))

    def test_states_use_the_smaller_of_account_and_key_limit(self):
        for kwargs, state in (({}, "ok"), ({"usage": 8.5}, "low"), ({"limit": 1}, "low"), ({"credits": 0, "limit": 10}, "empty"),
                              ({"credits": 1, "usage": 3}, "empty"), ({"status": 401}, "refused")):
            self.assertEqual(self.check(**kwargs), state, kwargs)

    def test_admins_are_told_once_per_change(self):
        for usage in (0, 9, 9.1, 10, 10):
            self.check(usage=usage)
        self.assertEqual(self.titles(), [("chefe", "Saldo baixo no OpenRouter"), ("chefe", "Acabou o saldo do OpenRouter")])
        self.check()
        self.check(usage=9)
        self.assertEqual(len(self.titles()), 3)

    def test_empty_pauses_new_essays_and_buying_credits_resumes(self):
        self.check(credits=0)
        self.assertEqual(self.send().status_code, 503)
        self.assertFalse(Essay.objects.exists())
        self.assertFalse(self.client.get("/api/essays/").data["available"])
        self.assertTrue(self.client.get("/api/study-alerts/").data["essays"])  # As correções antigas seguem no menu.
        self.check()
        self.assertTrue(self.client.get("/api/essays/").data["available"])

    def test_refusal_during_a_correction_pauses_at_once_without_spending(self):
        refused = Mock(status_code=402)
        with patch.object(essays.requests, "post", return_value=refused) as post:
            essay = self.send()
        self.assertEqual((essay.status_code, post.call_count, Essay.objects.get().status), (201, 1, "failed"))
        self.assertEqual(self.client.get("/api/essays/").data["credits"]["used"], 0)
        self.assertEqual((ai_balance.current().state, self.titles()), ("empty", [("chefe", "Acabou o saldo do OpenRouter")]))

    def test_forbidden_answer_checks_the_real_reason(self):
        with patch.object(essays.requests, "post", return_value=Mock(status_code=403)), replies():
            self.send()
        self.assertEqual(ai_balance.current().state, "ok")

    def test_network_failure_keeps_the_previous_state(self):
        self.check(credits=0)
        with patch.object(ai_balance.requests, "get", side_effect=requests.ConnectionError), self.assertRaises(CommandError):
            call_command("check_ai_balance")
        self.assertEqual(ai_balance.current().state, "empty")

    def test_routine_does_nothing_while_the_feature_is_off(self):
        for settings in ({"ESSAY_MODEL": ""}, {"ESSAY_MODEL": "teste/modelo:free"}):
            with override_settings(**settings), patch.object(ai_balance.requests, "get") as get:
                call_command("check_ai_balance", stdout=Mock())
                self.assertFalse(ai_balance.paused())
            get.assert_not_called()
        self.assertFalse(AiBalance.objects.exists())

    def test_admin_endpoint(self):
        self.assertEqual(self.client.get(ADMIN_URL).status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get(ADMIN_URL).data["state"], "unknown")
        with replies(usage=9):
            data = self.client.post(ADMIN_URL).data
        self.assertEqual((data["state"], data["remaining"]), ("low", 1.0))
        self.assertNotIn("chave-de-teste", str(data))
        with patch.object(ai_balance.requests, "get", side_effect=requests.ConnectionError):
            self.assertEqual(self.client.post(ADMIN_URL).status_code, 502)
        with override_settings(ESSAY_MODEL=""):
            self.assertEqual(self.client.get(ADMIN_URL).data, {"enabled": False})
