import base64
import json
import os
from datetime import timedelta
from unittest.mock import Mock, patch

import requests
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509.oid import NameOID
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.backoffice.models import AuditEvent
from apps.billing import configuration
from apps.billing.models import BillingCheckout, PaymentConfiguration, PaymentEvent, PixCharge, Plan, Subscription

BASE = "/api/backoffice/settings/payments/"
CODE = "00020101021226830014BR.GOV.BCB.PIX2561qrcodespix.example.test/v2/41e0badf5204000053039865802BR6304E62B"
ASAAS_KEY, TOKEN, STRIPE_KEY = "$aact_prod_chave-ficticia-123", "senha-do-webhook-" + "w" * 30, "sk_live_ficticia123456"


def certificate(days=30, password=None, other_key=False):
    key, name = ec.generate_private_key(ec.SECP256R1()), x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "teste")])
    now = timezone.now()
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(1)
            .not_valid_before(now - timedelta(days=60)).not_valid_after(now + timedelta(days=days)).sign(key, hashes.SHA256()))
    if other_key:
        pem = ec.generate_private_key(ec.SECP256R1()).private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
        return base64.b64encode(pem + cert.public_bytes(serialization.Encoding.PEM)).decode()
    protection = serialization.BestAvailableEncryption(password) if password else serialization.NoEncryption()
    return base64.b64encode(pkcs12.serialize_key_and_certificates(b"t", key, cert, None, protection)).decode()


def reply(data, status=200):
    return Mock(status_code=status, content=b"x", json=lambda: data)


@override_settings(ASAAS_API_KEY="", ASAAS_WEBHOOK_TOKEN="", STRIPE_SECRET_KEY="", STRIPE_WEBHOOK_SECRET="", EFI_CLIENT_ID="cliente-efi",
                   EFI_CLIENT_SECRET="segredo-efi", EFI_SANDBOX=False, DEBUG=False, FRONTEND_URL="https://example.test")
class PixTests(TestCase):
    def setUp(self):
        self.admin = get_user_model().objects.create_superuser("chefe", "chefe@example.test", "x")
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.sent = []
        self.paid = {}
        self.enterContext(patch("requests.request", side_effect=self.provider))

    def provider(self, method, url, **kwargs):
        """Provedores de mentira: guardam o pedido e devolvem o formato documentado."""
        self.sent.append((method, url, kwargs))
        if url.endswith("/oauth/token"):
            self.assertTrue(os.path.exists(kwargs["cert"]))
            self.assertEqual(os.stat(kwargs["cert"]).st_mode & 0o077, 0)
            return reply({"access_token": "t"})
        if "efipay" in url:
            if method == "PUT":
                return reply({"txid": url.rsplit("/", 1)[1], "status": "ATIVA", "valor": kwargs["json"]["valor"], "pixCopiaECola": CODE}, 201)
            return reply(self.paid.get("efi", {"status": "ATIVA"}))
        if "asaas" in url:
            if method == "POST":
                return reply({"id": "qr123", "payload": CODE})
            return reply({"data": self.paid.get("asaas", [])})
        if method == "POST" and url.endswith("payment_intents"):
            return reply({"id": "pi_123", "livemode": True, "amount": int(kwargs["data"]["amount"]), "status": "requires_action",
                          "next_action": {"pix_display_qr_code": {"data": CODE}}})
        return reply({"livemode": True, **self.paid.get("stripe", {"status": "requires_action"})})

    def configure(self):
        for gateway, data in (("efi", {"pix_key": "chave-efi", "certificate": certificate()}),
                              ("asaas", {"pix_key": "chave-asaas", "sandbox": False, "api_key": ASAAS_KEY, "webhook_token": TOKEN}),
                              ("stripe", {"secret_key": STRIPE_KEY, "webhook_secret": "whsec_ficticio1"})):
            response = self.client.put(f"{BASE}providers/{gateway}/", data, format="json")
            self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def generate(self, gateway, status=201, **data):
        response = self.client.post(f"{BASE}pix/", {"gateway": gateway, "amount": "12.34", "description": "Aula avulsa", "hours": 24, **data}, format="json")
        self.assertEqual(response.status_code, status, response.data)
        return response.data

    def act(self, pix, action="refresh"):
        return self.client.post(f"{BASE}pix/{pix['id']}/{action}/")

    def test_credentials_are_encrypted_and_never_returned(self):
        data = self.configure()
        self.assertEqual([data[name]["pix_missing"] for name in ("efi", "asaas", "stripe")], [[], [], []])
        stored = json.dumps(list(PaymentConfiguration.objects.values()), default=str)
        audit = json.dumps(list(AuditEvent.objects.values()), default=str)
        for secret in (ASAAS_KEY, TOKEN, STRIPE_KEY, "whsec_ficticio1", "PRIVATE KEY", "segredo-efi"):
            for place in (stored, json.dumps(data), audit):
                self.assertNotIn(secret, place)
        # As credenciais da Efí que vinham do ambiente continuam valendo.
        self.assertEqual((configuration.current()["client_id"], configuration.stripe()["live"]), ("cliente-efi", True))

    def test_each_provider_generates_and_confirms(self):
        self.configure()
        paid = {"efi": {"status": "CONCLUIDA", "valor": {"original": "12.34"}},
                "asaas": [{"pixQrCodeId": "outro", "status": "RECEIVED", "value": 1}, {"pixQrCodeId": "qr123", "status": "RECEIVED", "value": 12.34}],
                "stripe": {"status": "succeeded", "amount_received": 1234, "latest_charge": {"refunded": False}}}
        for gateway, result in paid.items():
            with self.subTest(gateway):
                pix = self.generate(gateway)
                self.assertEqual((pix["code"], pix["status"]), (CODE, "open"))
                self.assertTrue(pix["qr"].startswith("data:image/svg+xml"))
                self.assertEqual(self.act(pix).data["status"], "open")
                self.paid[gateway] = result
                data = self.act(pix).data
                self.assertEqual((data["status"], data["code"]), ("paid", ""))
                self.assertIsNotNone(data["paid_at"])
                self.assertEqual(self.act(pix, "cancel").status_code, 409)
        # Pix avulso não libera plano nem entra nas vendas.
        self.assertFalse(PaymentEvent.objects.exists() or BillingCheckout.objects.exists())
        self.assertFalse(any(os.path.exists(call[2]["cert"]) for call in self.sent if "cert" in call[2]))

    def test_requests_follow_each_provider_contract(self):
        self.configure()
        self.generate("efi")
        self.assertEqual(self.sent[-1][2]["json"]["valor"], {"original": "12.34"})
        self.assertEqual(self.sent[-1][2]["json"]["chave"], "chave-efi")
        self.generate("asaas")
        body = self.sent[-1][2]["json"]
        self.assertEqual((body["value"], body["addressKey"], body["allowsMultiplePayments"]), (12.34, "chave-asaas", False))
        self.generate("stripe", name="Ana", tax_id="123.456.789-09")
        body = self.sent[-1][2]["data"]
        self.assertEqual((body["amount"], body["payment_method_data[billing_details][tax_id]"]), ("1234", "12345678909"))
        self.assertNotIn("12345678909", json.dumps(list(PixCharge.objects.values()) + list(AuditEvent.objects.values()), default=str))

    def test_wrong_amount_is_never_confirmed(self):
        self.configure()
        pix = self.generate("asaas")
        self.paid["asaas"] = [{"pixQrCodeId": "qr123", "status": "RECEIVED", "value": 1.0}]
        self.assertEqual(self.act(pix).status_code, 503)
        self.assertEqual(PixCharge.objects.get().status, "open")

    def test_refund_expiry_and_cancel(self):
        self.configure()
        pix = self.generate("stripe")
        self.paid["stripe"] = {"status": "succeeded", "amount_received": 1234, "latest_charge": {"refunded": False}}
        self.act(pix)
        self.paid["stripe"] = {"status": "requires_action"}
        self.assertEqual(self.act(pix).data["status"], "paid")
        self.paid["stripe"] = {"status": "succeeded", "amount_received": 1234, "latest_charge": {"refunded": True}}
        self.assertEqual(self.act(pix).data["status"], "refunded")
        late = self.generate("efi")
        PixCharge.objects.filter(pk=late["id"]).update(expires_at=timezone.now() - timedelta(minutes=1))
        self.assertEqual(self.act(late).data["status"], "expired")
        self.paid["efi"] = {"status": "CONCLUIDA", "valor": {"original": "12.34"}}
        self.assertEqual(self.act(late).data["status"], "paid")
        self.assertEqual(self.act(self.generate("asaas"), "cancel").data["status"], "canceled")
        self.assertEqual(self.sent[-1][0], "DELETE")

    def test_refusal_and_outage_close_the_attempt_without_leaking(self):
        self.configure()
        with patch("requests.request", return_value=reply({"errors": [{"description": f"Chave {ASAAS_KEY} inválida"}]}, 401)):
            detail = self.generate("asaas", status=409)["detail"]
        self.assertIn("inválida", detail)
        self.assertNotIn(ASAAS_KEY, detail)
        with patch("requests.request", side_effect=requests.ConnectionError):
            for gateway in ("efi", "asaas", "stripe"):
                self.generate(gateway, status=503)
        with patch("requests.request", return_value=reply({"id": "qr1", "payload": "<script>"})):
            self.generate("asaas", status=503)
        self.assertEqual(set(PixCharge.objects.values_list("status", "code")), {("failed", "")})

    def test_validation_missing_setup_and_permission(self):
        self.assertIn("chave Pix", self.generate("asaas", status=409)["detail"])
        self.assertFalse(PixCharge.objects.exists())
        self.configure()
        for bad in ({"amount": "0.50"}, {"amount": "10000.01"}, {"amount": "abc"}, {"description": ""}, {"hours": 5}, {"tax_id": "123"}):
            self.generate("stripe", status=400, **bad)
        self.generate("paypal", status=400)
        self.client.force_authenticate(get_user_model().objects.create_user("equipe", "e@example.test", "x", is_staff=True))
        self.generate("efi", status=403)
        for url in ("pix/", "providers/"):
            self.assertEqual(self.client.get(BASE + url).status_code, 403)
        self.assertEqual(self.client.put(f"{BASE}providers/stripe/", {}, format="json").status_code, 403)

    def test_certificate_problems_are_explained(self):
        for data in ({"certificate": certificate(days=-1)}, {"certificate": certificate(password=b"certa"), "certificate_password": "errada"},
                     {"certificate": certificate(other_key=True)}, {"certificate": "bm9wZQ=="}, {"certificate": "%%%"}):
            self.assertEqual(self.client.put(f"{BASE}providers/efi/", {"pix_key": "k", **data}, format="json").status_code, 400)
        good = self.client.put(f"{BASE}providers/efi/", {"pix_key": "k", "certificate": certificate(password=b"certa"), "certificate_password": "certa"}, format="json")
        self.assertTrue(good.data["efi"]["has_certificate"])
        self.assertTrue(self.client.put(f"{BASE}providers/efi/", {"pix_key": "nova"}, format="json").data["efi"]["has_certificate"])

    def test_account_cannot_change_with_open_pix(self):
        self.configure()
        pix = self.generate("asaas")
        change = {"pix_key": "k", "sandbox": True, "api_key": "outra-chave-ficticia-999"}
        self.assertEqual(self.client.put(f"{BASE}providers/asaas/", change, format="json").status_code, 400)
        self.act(pix, "cancel")
        self.assertEqual(self.client.put(f"{BASE}providers/asaas/", {"pix_key": "k", "sandbox": True}, format="json").status_code, 400)
        self.assertTrue(self.client.put(f"{BASE}providers/asaas/", change, format="json").data["asaas"]["sandbox"])

    def test_webhook_and_routine_confirm_without_the_page_open(self):
        self.configure()
        self.generate("asaas")
        self.paid["asaas"] = [{"pixQrCodeId": "qr123", "status": "RECEIVED", "value": 12.34}]
        event = {"event": "PAYMENT_RECEIVED", "payment": {"id": "pay_1", "pixQrCodeId": "qr123"}}
        hook = lambda token: APIClient().post("/api/billing/asaas/webhook/", event, format="json", HTTP_ASAAS_ACCESS_TOKEN=token).status_code
        self.assertEqual((hook("errada"), hook(TOKEN)), (403, 200))
        self.assertEqual(PixCharge.objects.get().status, "paid")
        self.generate("efi")
        self.paid["efi"] = {"status": "CONCLUIDA", "valor": {"original": "12.34"}}
        call_command("reconcile_payments")
        self.assertEqual(PixCharge.objects.filter(status="paid").count(), 2)

    def test_connection_test_creates_nothing(self):
        self.assertEqual(self.client.post(f"{BASE}providers/stripe/test/").status_code, 409)
        self.configure()
        self.sent.clear()
        for gateway in ("efi", "asaas", "stripe"):
            self.assertEqual(self.client.post(f"{BASE}providers/{gateway}/test/").status_code, 200)
        self.assertEqual([call[0] for call in self.sent], ["POST", "GET", "GET"])
        self.assertFalse(PixCharge.objects.exists())
