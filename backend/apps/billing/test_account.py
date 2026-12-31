from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.billing import efi_checkout, efi_gateway as gateway
from apps.billing.models import BillingCheckout, Cancellation, PaymentConfiguration, PaymentEvent, SavedCard, Subscription
from apps.billing.services import plan_ending, user_plan_slug
from apps.billing.stripe_gateway import ChargeRefused, GatewayUnavailable
from apps.billing.test_native import CUSTOMER, TOKEN, NativeBase
from apps.notifications.models import Notification

URL = "/api/subscription/"


@override_settings(DEBUG=False)
class AccountTests(NativeBase):
    def setUp(self):
        super().setUp()
        self.refund_error = None

    def efi(self, method, path, *, data=None, attempt=None):
        if path.endswith("/refund"):
            self.sent.append((method, path, data))
            if self.refund_error:
                raise self.refund_error
            return "Reembolso em processamento"
        return super().efi(method, path, data=data, attempt=attempt)

    def buy(self, plan="padrao", cycle="mensal", status=201, **extra):
        self.answer = {"status": "approved"}
        return self.card(status, plan=plan, cycle=cycle, **extra)

    @property
    def sub(self):
        return Subscription.objects.get(user=self.user)

    def move(self, start, end):
        now = timezone.now()
        Subscription.objects.filter(user=self.user).update(period_start=now + timedelta(days=start), current_period_end=now + timedelta(days=end))

    def overview(self):
        return self.client.get(URL + "overview/").data

    def send(self, path, status=200, method="post", **data):
        response = getattr(self.client, method)(URL + path, data, format="json")
        self.assertEqual(response.status_code, status, response.data)
        return response.data

    def option(self, plan, cycle="mensal"):
        return next(item for item in self.overview()["options"] if (item["plan"], item["cycle"]) == (plan, cycle))

    def admin(self):
        client = APIClient()
        client.force_authenticate(get_user_model().objects.create_superuser("chefe", "chefe@example.test", "x"))
        return client

    def test_upgrade_now_charges_only_the_difference(self):
        self.buy()
        self.move(-15, 15)
        advanced = self.option("avancado")
        full = round(advanced["price"] * 100)
        self.assertEqual(advanced["now"], {"kind": "upgrade", "credit": 19.95, "amount": (full - 1995) / 100})
        self.buy("avancado", status=409, amount=full)  # A tela mostrava outro valor: nada é cobrado.
        self.assertEqual(len(self.sent), 1)
        self.buy("avancado", amount=full - 1995)
        self.assertEqual(self.sent[-1][2]["items"][0]["value"], full - 1995)
        self.assertEqual((self.plan(), self.sub.period_value_minor), ("avancado", full))
        self.assertGreater(self.sub.current_period_end, timezone.now() + timedelta(days=27))
        # Reembolso da diferença: volta ao plano anterior, até a data anterior.
        self.assertTrue(self.overview()["withdrawal"]["returns_to_previous"])
        self.send("cancel/", when="now")
        self.assertEqual(self.plan(), "padrao")
        self.assertAlmostEqual((self.sub.current_period_end - timezone.now()).days, 14, delta=1)

    def test_late_upgrade_payment_after_refund_never_grants_the_discount(self):
        self.buy()
        self.answer = {}
        self.pay("pix", plan="avancado")
        upgrade = BillingCheckout.objects.get(kind="upgrade")
        self.send("cancel/", when="now")
        upgrade.refresh_from_db()
        self.assertEqual((upgrade.status, self.sub.status), ("expired", "canceled"))
        efi_checkout.apply_prepaid(upgrade, "paid")
        self.assertEqual((self.sub.status, user_plan_slug(self.user)), ("canceled", "gratis"))
        self.assertIsNone(PaymentEvent.objects.get(invoice_id__endswith=upgrade.session_id).period_end)

    def test_downgrade_is_scheduled_and_starts_only_after_the_current_period(self):
        self.buy("avancado")
        self.buy("padrao", status=409)
        self.assertEqual(self.option("padrao")["schedule"], True)
        self.assertEqual(self.send("change/", plan="padrao", cycle="mensal")["subscription"]["next"]["plan"], "padrao")
        self.assertEqual(self.plan(), "avancado")
        self.move(-26, 4)
        self.buy("padrao")
        end = self.sub.current_period_end
        self.assertEqual(self.plan(), "avancado")
        self.assertIsNotNone(self.overview()["subscription"]["next"]["starts_at"])
        self.assertIsNone(plan_ending(self.user))
        self.send("change/", 409, plan="avancado", cycle="anual")
        self.send("cancel/", 409)
        Subscription.objects.filter(user=self.user).update(next_starts_at=timezone.now() - timedelta(minutes=1))
        self.assertEqual(user_plan_slug(self.user), "padrao")
        self.assertEqual((self.sub.current_period_end, self.sub.next_plan, self.sub.period_value_minor), (end, None, 3990))

    def test_routine_starts_the_paid_change_and_refund_undoes_it(self):
        self.buy("avancado")
        self.move(-26, 4)
        before = self.sub
        self.buy("padrao")
        self.send("cancel/", when="now")
        self.assertEqual((self.sub.plan_id, self.sub.current_period_end, self.sub.next_starts_at), (before.plan_id, before.current_period_end, None))
        self.buy("padrao")
        Subscription.objects.filter(user=self.user).update(next_starts_at=timezone.now() - timedelta(minutes=1))
        call_command("reconcile_payments")
        self.assertEqual(self.sub.plan.slug, "padrao")

    def test_schedule_rules(self):
        self.send("change/", 409, plan="padrao", cycle="mensal")
        self.buy()
        self.send("change/", 400, plan="gratis", cycle="mensal")
        self.send("change/", plan="avancado", cycle="mensal")
        self.assertIsNone(self.send("change/", method="delete")["subscription"]["next"])

    def test_cancel_at_the_end_keeps_access_stops_reminders_and_can_be_undone(self):
        self.send("cancel/", 409)
        self.buy()
        self.move(-27, 3)
        self.assertIsNotNone(plan_ending(self.user))
        data = self.send("cancel/", reason="price", comment="Caro para mim")
        self.assertTrue(data["subscription"]["cancel_at_period_end"] and data["subscription"]["access_active"])
        self.assertIsNone(plan_ending(self.user))
        self.send("cancel/")
        item = Cancellation.objects.get()
        self.assertEqual((item.reason, item.comment, item.refund_status), ("price", "Caro para mim", ""))
        self.assertFalse(self.send("reactivate/")["subscription"]["cancel_at_period_end"])
        item.refresh_from_db()
        self.assertIsNotNone(item.undone_at)
        self.send("reactivate/", 409)
        self.send("cancel/", 400, reason="inventado")

    def test_refund_within_seven_days_waits_for_an_admin(self):
        self.buy()
        admin = self.admin()
        data = self.send("cancel/", when="now", reason="other")
        self.assertEqual((data["subscription"]["access_active"], data["refund"]["amount"], data["history"][0]["status"]), (False, 39.9, "refunding"))
        self.assertEqual(sum(call[1].endswith("/refund") for call in self.sent), 0)
        self.assertEqual(Notification.objects.filter(user__username="chefe", link="/admin/assinaturas").count(), 1)
        self.send("cancel/", 409, when="now")
        item = admin.get("/api/backoffice/cancellations/").data["refunds"][0]
        url = f"/api/backoffice/cancellations/{item['id']}/refund/"
        self.assertEqual(self.client.post(url, {"action": "done"}).status_code, 403)
        self.refund_error = ChargeRefused({"error": "recusada"})
        self.assertEqual(admin.post(url, {"action": "efi"}).status_code, 409)
        self.refund_error = GatewayUnavailable()
        self.assertEqual(admin.post(url, {"action": "efi"}).status_code, 503)
        # Resposta perdida: não envia um segundo estorno sozinho.
        self.refund_error = None
        self.assertEqual(admin.post(url, {"action": "efi"}).status_code, 409)
        self.assertEqual(sum(call[1].endswith("/refund") for call in self.sent), 2)
        efi_checkout.apply_prepaid(BillingCheckout.objects.get(), "refunded")
        self.assertEqual((Cancellation.objects.get().refund_status, self.overview()["history"][0]["status"]), ("done", "refunded"))

    def test_pix_refund_is_recorded_by_hand_and_does_not_touch_a_new_purchase(self):
        self.pay()
        next(iter(self.charges.values()))["status"] = "paid"
        self.plan()
        self.send("cancel/", when="now")
        self.buy("avancado")
        admin, url = self.admin(), f"/api/backoffice/cancellations/{Cancellation.objects.get().pk}/refund/"
        self.assertEqual(admin.post(url, {"action": "efi"}).status_code, 409)
        self.assertEqual(admin.post(url, {"action": "done"}).data["refund_status"], "done")
        self.assertEqual(admin.post(url, {"action": "done"}).status_code, 409)
        self.assertEqual(self.plan(), "avancado")
        self.assertEqual({row["status"] for row in self.overview()["history"]}, {"paid", "refunded"})

    def test_refund_window_closes_after_seven_days(self):
        self.buy()
        PaymentEvent.objects.update(paid_at=timezone.now() - timedelta(days=7, minutes=1))
        self.assertIsNone(self.overview()["withdrawal"])
        self.send("cancel/", 409, when="now")
        self.assertEqual(self.sub.status, "active")

    def test_admin_without_finance_permission_sees_no_refunds(self):
        from django.contrib.auth.models import Group
        staff = get_user_model().objects.create_user("apoio", "apoio@example.test", "x", is_staff=True)
        staff.groups.add(Group.objects.get(name="Administrador"))
        client = APIClient()
        client.force_authenticate(staff)
        self.assertEqual(client.get("/api/backoffice/cancellations/").status_code, 403)

    def test_card_is_registered_without_charging(self):
        body = {"payment_token": TOKEN, "brand": "visa", "last4": "0087", "customer": CUSTOMER}
        self.assertEqual(self.client.post(URL + "card/", body, format="json").status_code, 201)
        self.assertEqual((self.sent, self.overview()["saved_card"]["last4"]), ([], "0087"))
        self.assertNotIn(TOKEN, SavedCard.objects.get().vault_encrypted)
        self.pay("card", use_saved=True, tds_identifier=str(uuid4()))
        self.assertEqual(self.sent[0][2]["payment_token"], TOKEN)
        self.assertEqual(self.client.post(URL + "card/", {**body, "payment_token": "4111111111111111"}, format="json").status_code, 400)
        PaymentConfiguration.objects.update(efi_payee_code="")
        self.assertEqual(self.client.post(URL + "card/", body, format="json").status_code, 503)

    def test_history_is_private(self):
        self.buy()
        other = APIClient()
        other.force_authenticate(get_user_model().objects.create_user("bia", "bia@example.test", "x"))
        self.assertEqual(other.get(URL + "overview/").data["history"], [])
        self.assertEqual(APIClient().get(URL + "overview/").status_code, 403)
        self.assertEqual((self.overview()["history"][0]["method"], self.overview()["history"][0]["amount"]), ("card", 39.9))

    def test_new_period_after_expiry_is_full_price(self):
        self.buy()
        self.move(-31, -1)
        self.assertEqual(self.option("avancado")["now"]["kind"], "new")
        self.assertFalse(self.option("avancado")["schedule"])
        self.buy("avancado")
        self.assertEqual(self.plan(), "avancado")
