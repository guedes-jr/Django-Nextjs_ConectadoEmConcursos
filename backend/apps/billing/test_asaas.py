from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from .models import BillingCheckout, PaymentEvent, Plan, Subscription
from .efi_checkout import period_end


@override_settings(DEBUG=True, BILLING_GATEWAY="asaas", ASAAS_API_KEY="fake",
                   ASAAS_WEBHOOK_TOKEN="x"*40, ASAAS_SANDBOX=True, FRONTEND_URL="https://example.test")
class AsaasTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user("asaas-reader")
        self.plan = Plan.objects.get(slug="padrao")
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.session = str(uuid4())
        self.api = self.enterContext(patch("apps.billing.asaas.api", return_value={"id": self.session}))

    def webhook(self, token="x"*40):
        return APIClient().post("/api/billing/asaas/webhook/",
            {"event": "PAYMENT_CONFIRMED", "payment": {"id": "pay_123"}},
            format="json", HTTP_ASAAS_ACCESS_TOKEN=token)

    def test_confirmation(self):
        response = self.client.post("/api/subscription/", {"plan": "padrao", "cycle": "mensal"})
        self.assertEqual(response.status_code, 202)
        self.assertEqual(self.api.call_args.kwargs["json"]["billingTypes"], ["PIX", "CREDIT_CARD"])
        self.assertEqual(self.webhook("wrong").status_code, 403)
        self.api.return_value = {"checkoutSession": self.session, "value": 0, "billingType": "PIX", "status": "RECEIVED"}
        self.assertEqual(self.webhook().status_code, 400)
        self.assertFalse(PaymentEvent.objects.exists())
        self.api.return_value["value"] = float(self.plan.monthly_price)
        for _ in range(2):
            self.assertEqual(self.webhook().status_code, 200)
        self.assertEqual(PaymentEvent.objects.count(), 1)
        self.assertEqual(Subscription.objects.get(user=self.user).gateway, "asaas")

    def test_annual_renewal_without_webhook(self):
        end = timezone.now()+timedelta(days=3)
        sub, _ = Subscription.objects.update_or_create(user=self.user, defaults=dict(plan=self.plan,
            gateway="asaas", cycle="anual", status="active", current_period_end=end+timedelta(days=1)))
        call_command("asaas_renewals")
        self.api.assert_not_called()
        sub.current_period_end = end
        sub.save()
        call_command("asaas_renewals")
        call_command("asaas_renewals")
        self.api.assert_called_once()
        self.assertEqual(BillingCheckout.objects.get().renewal_for, end)
        self.api.return_value = {"data": [{"checkoutSession": self.session, "value": float(self.plan.annual_price),
                                            "billingType": "CREDIT_CARD", "status": "CONFIRMED"}]}
        call_command("reconcile_payments")
        call_command("reconcile_payments")
        sub.refresh_from_db()
        self.assertEqual(sub.current_period_end, period_end(timezone.localtime(end), "anual"))
        self.assertEqual(PaymentEvent.objects.count(), 1)
