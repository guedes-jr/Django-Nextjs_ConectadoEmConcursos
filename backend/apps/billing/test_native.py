import json
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.backoffice.models import AuditEvent
from apps.billing import efi_checkout, efi_gateway as gateway
from apps.billing.models import BillingCheckout, PaymentConfiguration, PaymentEvent, Plan, SavedCard, Subscription
from apps.core.email_delivery import encrypt_password

URL = "/api/subscription/checkout/"
CODE = "00020101021226830014BR.GOV.BCB.PIX2561qrcodespix.example.test/v2/41e0badf5204000053039865802BR6304E62B"
BARCODE = "00000.00000 00000.000000 00000.000000 0 00000000000000"
CUSTOMER = {"name": "Ana Souza", "cpf": "529.982.247-25", "phone": "(79) 99999-1234"}
ADDRESS = {"street": "Rua A", "number": "10", "neighborhood": "Centro", "zipcode": "49000-000", "city": "Aracaju", "state": "SE"}
TOKEN = "47f13d72c883c1547ae4a0df11eb46194f333f85"


@override_settings(DEBUG=False)
class NativeBase(TestCase):
    def setUp(self):
        cache.clear()
        self.user = get_user_model().objects.create_user("ana", "ana@example.test", "x")
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        PaymentConfiguration.objects.create(pk=1, gateway="efi", enabled=True, sandbox=False, efi_payee_code="a" * 32,
            client_id_encrypted=encrypt_password("id"), client_secret_encrypted=encrypt_password("segredo"),
            notification_url="https://example.test/api/billing/efi/notifications/")
        self.sent, self.charges, self.answer = [], {}, {}
        self.enterContext(patch.object(gateway, "request", side_effect=self.efi))

    def efi(self, method, path, *, data=None, attempt=None):
        self.sent.append((method, path, data))
        if method == "POST":
            number = 1000 + len(self.sent)
            charge = {"charge_id": number, "total": data["items"][0]["value"], "status": "waiting"}
            if path == "charge/one-step":
                charge |= {"pix": {"qrcode": CODE}, "barcode": BARCODE, "pdf": {"charge": "https://download.sejaefi.com.br/a.pdf"}}
            charge |= self.answer
            self.charges[str(number)] = {**charge, "custom_id": data["metadata"]["custom_id"]}
            return charge
        number = path.split("/")[1]
        if method == "PUT":
            self.charges[number]["status"] = "canceled"
            return None
        return self.charges[number]

    def pay(self, method="pix", status=201, **data):
        body = {"plan": "padrao", "cycle": "mensal", "method": method, "customer": CUSTOMER, **data}
        response = self.client.post(URL + "pay/", body, format="json")
        self.assertEqual(response.status_code, status, response.data)
        return response.data

    def card(self, status=201, **data):
        return self.pay("card", status, **{"payment_token": TOKEN, "tds_identifier": str(uuid4()), "brand": "visa", "last4": "0087", **data})

    def plan(self):
        return self.client.get(URL).data["subscription"]["plan"]["slug"]


@override_settings(DEBUG=False)
class NativeCheckoutTests(NativeBase):
    def test_pix_shows_code_and_releases_only_after_payment(self):
        data = self.pay()
        self.assertEqual(data["pending"]["pix"], CODE)
        self.assertTrue(data["pending"]["qr"].startswith("data:image/svg+xml"))
        self.assertEqual(self.plan(), "gratis")
        next(iter(self.charges.values()))["status"] = "paid"
        self.assertEqual(self.plan(), "padrao")
        self.assertEqual(PaymentEvent.objects.get().amount_minor, 3990)
        self.assertEqual(BillingCheckout.objects.get().details, {})

    def test_pix_and_boleto_share_one_charge_and_card_replaces_it(self):
        self.pay()
        data = self.pay("boleto", 200, customer={**CUSTOMER, "address": ADDRESS})
        self.assertEqual((data["pending"]["barcode"], data["pending"]["method"]), (BARCODE, "boleto"))
        self.assertEqual(sum(call[0] == "POST" for call in self.sent), 1)
        self.answer = {"status": "approved"}
        self.assertEqual(self.card()["status"], "complete")
        self.assertEqual([call[0] for call in self.sent].count("PUT"), 1)
        self.assertEqual((self.plan(), PaymentEvent.objects.count()), ("padrao", 1))

    def test_paid_pix_is_never_charged_again_by_card(self):
        self.pay()
        next(iter(self.charges.values()))["status"] = "paid"
        self.card(status=409)
        self.assertEqual(sum(call[0] == "POST" for call in self.sent), 1)

    def test_card_request_and_saved_card(self):
        self.answer = {"status": "approved"}
        self.card(save_card=True)
        body = self.sent[0][2]
        self.assertEqual((body["installments"], body["customer"]["cpf"], body["customer"]["phone_number"]), (1, "52998224725", "79999991234"))
        self.assertEqual(body["tds_info"]["challenge_callback_url"], "https://example.test/api/billing/efi/3ds/")
        self.assertEqual(self.client.get(URL).data["saved_card"], {"brand": "visa", "last4": "0087"})
        stored = json.dumps(list(SavedCard.objects.values()) + list(AuditEvent.objects.values()) + list(BillingCheckout.objects.values()), default=str)
        for secret in (TOKEN, "52998224725", "Ana Souza", "79999991234"):
            self.assertNotIn(secret, stored)
        # Próximo pagamento: sem redigitar nada, e somado ao período vigente.
        self.assertEqual(self.client.post(URL + "card/").data, {"payment_token": TOKEN})
        sub = Subscription.objects.get(user=self.user)
        sub.current_period_end = efi_checkout.timezone.now() + efi_checkout.timedelta(days=3)
        sub.save()
        response = self.client.post(URL + "pay/", {"plan": "padrao", "cycle": "mensal", "method": "card", "use_saved": True, "tds_identifier": str(uuid4())}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual((self.sent[-1][2]["payment_token"], self.sent[-1][2]["customer"]["name"]), (TOKEN, "Ana Souza"))
        self.assertGreater(Subscription.objects.get(user=self.user).current_period_end, sub.current_period_end + efi_checkout.timedelta(days=27))
        self.assertEqual(self.client.delete(URL + "card/").status_code, 204)
        self.assertEqual(self.client.post(URL + "card/").status_code, 400)

    def test_saved_card_is_private_and_bound_to_the_account(self):
        self.answer = {"status": "approved"}
        self.card(save_card=True)
        other = APIClient()
        other.force_authenticate(get_user_model().objects.create_user("bia", "bia@example.test", "x"))
        self.assertEqual(other.post(URL + "card/").status_code, 400)
        PaymentConfiguration.objects.update(efi_payee_code="b" * 32)
        self.assertIsNone(self.client.get(URL).data["saved_card"])
        self.assertEqual(self.client.post(URL + "card/").status_code, 400)

    def test_card_is_not_saved_without_consent_or_when_refused(self):
        self.answer = {"status": "unpaid", "refusal": {"reason": "Cartão sem limite.", "retry": True}}
        data = self.card(status=402, save_card=True)
        self.assertIn("Cartão sem limite", data["detail"])
        self.assertEqual((self.plan(), BillingCheckout.objects.get().status), ("gratis", "expired"))
        self.answer = {"status": "approved"}
        self.card()
        self.assertFalse(SavedCard.objects.exists())

    def test_bank_challenge_waits_for_efi(self):
        form = {"action_url": "https://acs.example.test/x", "creq": "abc", "threeDSSessionData": "s"}
        self.answer = {"status": "waiting", "tds_challenge": {"form_data": form, "html_template": "<html>"}}
        data = self.card()
        self.assertEqual(data["challenge"], {"url": form["action_url"], "creq": "abc", "session": "s"})
        self.assertEqual(APIClient().post("/api/billing/efi/3ds/").status_code, 200)
        self.assertEqual(self.plan(), "gratis")
        next(iter(self.charges.values()))["status"] = "approved"
        self.assertEqual(self.plan(), "padrao")

    def test_approved_card_later_denied_loses_access(self):
        self.answer = {"status": "approved"}
        self.card()
        attempt = BillingCheckout.objects.get()
        efi_checkout.apply_prepaid(attempt, "unpaid")
        self.assertNotEqual(Subscription.objects.get(user=self.user).status, "active")
        efi_checkout.apply_prepaid(attempt, "approved")
        self.assertNotEqual(Subscription.objects.get(user=self.user).status, "active")

    def test_provider_problems(self):
        with patch.object(gateway, "request", side_effect=gateway.ChargeRefused({"field": "/payment/banking_billet/customer/address"})):
            self.assertEqual(self.pay(status=409)["code"], "address_required")
        self.answer = {"pix": None}
        self.pay(status=503)
        self.assertEqual(self.sent[-2][0], "PUT")
        self.answer = {"total": 1}
        self.pay(status=400)
        BillingCheckout.objects.update(status="expired")
        with patch.object(gateway, "request", side_effect=gateway.GatewayUnavailable()):
            self.pay(status=503)
        self.pay(status=409)  # Resposta incerta: não cria outra cobrança em seguida.

    def test_validation_and_availability(self):
        for bad in ({"name": "Ana"}, {"cpf": "111.111.111-11"}, {"cpf": "529.982.247-24"}, {"phone": "123"}):
            self.pay(status=400, customer={**CUSTOMER, **bad})
        self.pay("boleto", 400)
        self.pay(status=400, plan="gratis")
        self.card(status=400, payment_token="4111111111111111")
        self.assertFalse(self.sent)
        PaymentConfiguration.objects.update(efi_payee_code="")
        self.assertIsNone(self.client.get(URL).data["card"])
        self.card(status=503)
        PaymentConfiguration.objects.update(enabled=False)
        self.assertFalse(self.client.get(URL).data["native"])
        self.pay(status=503)
        self.assertIn(APIClient().get(URL).status_code, (401, 403))

    def test_card_testing_is_throttled(self):
        self.answer = {"status": "unpaid"}
        codes = [self.client.post(URL + "pay/", {}, format="json").status_code for _ in range(13)]
        self.assertEqual((codes[0], codes[-1]), (400, 429))
