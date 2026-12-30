from datetime import timedelta
from importlib import import_module

from django.apps import apps
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.backoffice.models import AuditEvent
from .efi_checkout import apply_prepaid
from .models import BillingCheckout, PaymentEvent, Plan, Subscription
from .services import capabilities_for, user_plan_slug


class PlanLimitTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user("limits")

    def test_free_plan_delivers_what_it_advertises(self):
        free = Plan.objects.get(slug="gratis")
        self.assertEqual(free.features[:2], ["20 questões por dia", "5 mensagens locais por dia"])
        limits = capabilities_for(self.user)
        self.assertEqual((limits["questions_daily"], limits["chat_daily"]), (20, 5))

    def test_plan_created_in_the_admin_applies_its_own_limits(self):
        plan = Plan.objects.create(slug="intensivo", name="Intensivo", monthly_price=50, questions_daily=None,
                                   chat_daily=80, full_exam=True, ai_provider=True)
        Subscription.objects.filter(user=self.user).update(plan=plan)
        limits = capabilities_for(self.user)
        self.assertEqual(limits["plan"], "intensivo")
        self.assertIsNone(limits["questions_daily"])
        self.assertEqual((limits["chat_daily"], limits["full_exam"], limits["ai_provider"]), (80, True, True))
        listed = {item["slug"]: item for item in APIClient().get("/api/plans/").data}
        self.assertEqual(listed["intensivo"]["capabilities"]["chat_daily"], 80)

    def test_blank_price_in_one_cycle_does_not_give_a_paid_plan_away(self):
        Plan.objects.create(slug="so-mensal", name="Só mensal", monthly_price=50)
        client = APIClient()
        client.force_authenticate(self.user)
        response = client.post("/api/subscription/", {"plan": "so-mensal", "cycle": "anual"}, format="json")
        self.assertEqual(user_plan_slug(self.user), "gratis")
        self.assertEqual(response.status_code, 400)

    def test_admin_edits_and_duplicates_limits(self):
        admin = get_user_model().objects.create_superuser("limits-admin", "limits-admin@example.test", "x")
        client = APIClient()
        client.force_authenticate(admin)
        plan = Plan.objects.get(slug="padrao")
        response = client.patch(f"/api/backoffice/plans/{plan.pk}/", {"questions_daily": 100, "chat_daily": 7}, format="json")
        self.assertEqual(response.status_code, 200)
        copy = client.post(f"/api/backoffice/plans/{plan.pk}/duplicate/")
        self.assertEqual(copy.status_code, 201)
        self.assertEqual((copy.data["questions_daily"], copy.data["chat_daily"], copy.data["full_exam"]), (100, 7, True))

    def test_migration_gives_existing_paid_plans_paid_limits(self):
        paid = Plan.objects.create(slug="antigo", name="Antigo", annual_price=300)
        advanced = Plan.objects.create(slug="avancado-copia", name="Cópia", monthly_price=80)
        free = Plan.objects.create(slug="cortesia", name="Cortesia")
        import_module("apps.billing.migrations.0010_plan_limits_and_trial").fill_limits(apps, None)
        for plan in (paid, advanced, free):
            plan.refresh_from_db()
        self.assertEqual((paid.questions_daily, paid.chat_daily, paid.advanced_tools), (None, 50, False))
        self.assertEqual((advanced.chat_daily, advanced.advanced_tools), (200, True))
        self.assertEqual((free.questions_daily, free.chat_daily, free.full_exam), (20, 5, False))


class TrialTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user("trial")
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.plan = Plan.objects.get(slug="padrao")
        self.plan.trial_days = 7
        self.plan.save()

    def start(self, slug="padrao"):
        return self.client.post("/api/subscription/trial/", {"plan": slug}, format="json")

    def end_trial(self):
        Subscription.objects.filter(user=self.user).update(current_period_end=timezone.now() - timedelta(minutes=1))

    def checkout(self, gateway="efi"):
        return BillingCheckout.objects.create(user=self.user, plan=self.plan, cycle="mensal", amount_minor=3990,
                                              gateway=gateway, price_id="x", session_id="1", status="open")

    def test_trial_grants_the_plan_for_the_configured_days_then_ends(self):
        self.assertTrue(self.client.get("/api/subscription/").data["trial_available"])
        response = self.start()
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["on_trial"])
        self.assertTrue(response.data["access_active"])
        self.assertFalse(response.data["trial_available"])
        sub = Subscription.objects.get(user=self.user)
        self.assertAlmostEqual(sub.current_period_end, timezone.now() + timedelta(days=7), delta=timedelta(minutes=1))
        self.assertEqual(user_plan_slug(self.user), "padrao")
        self.assertTrue(AuditEvent.objects.filter(action="subscription.trial_started").exists())
        self.end_trial()
        self.assertEqual(user_plan_slug(self.user), "gratis")
        self.assertEqual(capabilities_for(self.user)["questions_daily"], 20)
        self.assertFalse(self.client.get("/api/subscription/").data["access_active"])

    def test_trial_is_used_once_even_after_returning_to_the_free_plan(self):
        self.start()
        self.assertEqual(self.start().status_code, 409)
        self.assertEqual(self.client.post("/api/subscription/", {"plan": "gratis", "cycle": "mensal"}).status_code, 200)
        self.assertEqual(self.start().status_code, 409)
        self.assertEqual(user_plan_slug(self.user), "gratis")

    def test_trial_is_refused_when_not_offered_or_not_eligible(self):
        self.assertEqual(self.start("avancado").status_code, 409)
        self.assertEqual(self.start("inexistente").status_code, 404)
        attempt = self.checkout()
        self.assertEqual(self.start().status_code, 409)
        attempt.delete()
        PaymentEvent.objects.create(event_id="old", type="payment.succeeded", user=self.user)
        self.assertEqual(self.start().status_code, 409)
        self.assertEqual(self.client.get("/api/subscription/").data["trial_available"], False)

    def test_trial_never_replaces_granted_access(self):
        Subscription.objects.filter(user=self.user).update(plan=Plan.objects.get(slug="avancado"))
        self.assertEqual(self.start().status_code, 409)
        self.assertEqual(user_plan_slug(self.user), "avancado")

    def test_payment_during_trial_activates_the_purchase(self):
        for gateway in ("efi", "asaas"):
            with self.subTest(gateway=gateway):
                PaymentEvent.objects.all().delete()
                Subscription.objects.filter(user=self.user).update(
                    plan=Plan.objects.get(slug="gratis"), gateway="local", current_period_end=None, trial_used_at=None)
                self.assertEqual(self.start().status_code, 200)
                apply_prepaid(self.checkout(gateway), "paid")
                sub = Subscription.objects.get(user=self.user)
                self.assertEqual((sub.gateway, sub.provider_status, sub.price_amount_minor), (gateway, "paid", 3990))
                self.assertGreater(sub.current_period_end, timezone.now() + timedelta(days=27))
                self.assertIsNotNone(PaymentEvent.objects.get().period_end)
                self.assertIsNotNone(sub.trial_used_at)
