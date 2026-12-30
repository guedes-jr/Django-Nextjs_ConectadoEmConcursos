from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.billing.models import BillingCheckout, Plan, Referral, ReferralProgram, Subscription
from apps.billing.referrals import code_for, settle
from apps.billing.services import user_plan_slug
from apps.questions.models import Question, UserAnswer

User = get_user_model()


class ReferralTests(TestCase):
    def setUp(self):
        self.plan = Plan.objects.get(slug="padrao")
        self.rules = ReferralProgram.objects.create(enabled=True, plan=self.plan, reward_days=7, questions_required=2, days_required=2, monthly_limit=2)
        self.owner, self.friend = User.objects.create_user("dono-do-convite"), User.objects.create_user("amigo-novo")
        self.questions = [Question.objects.create(discipline="Português", year=2026, statement=f"Q{i}", options=["a", "b"], correct_answer=0, status="approved") for i in range(3)]

    def api(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def claim(self, user=None, code=None):
        return self.api(user or self.friend).post("/api/referrals/claim/", {"code": code or code_for(self.owner)}, format="json").data["accepted"]

    def answer(self, question, days=0, user=None):
        item = UserAnswer.objects.create(user=user or self.friend, question=self.questions[question], selected_answer=0, is_correct=True)
        UserAnswer.objects.filter(pk=item.pk).update(created_at=timezone.now() - timedelta(days=days))

    def study(self, user=None):
        self.answer(0, 1, user)
        self.answer(1, 0, user)

    def days_left(self, user):
        return round((Subscription.objects.get(user=user).current_period_end - timezone.now()).total_seconds() / 86400)

    def test_both_win_only_after_the_friend_really_studies(self):
        self.assertTrue(self.claim())
        self.answer(0)
        self.answer(1)
        settle(self.friend)  # Bastante questão, mas em um dia só.
        self.assertEqual((user_plan_slug(self.owner), user_plan_slug(self.friend)), ("gratis", "gratis"))
        self.answer(2, 1)
        settle(self.friend)
        for user in (self.owner, self.friend):
            self.assertEqual((user_plan_slug(user), self.days_left(user)), ("padrao", 7))
        settle(self.friend)
        settle(self.owner)
        self.assertEqual(self.days_left(self.owner), 7)

    def test_answering_triggers_the_reward(self):
        self.claim()
        self.answer(0, 1)
        with self.captureOnCommitCallbacks(execute=True):
            self.api(self.friend).post(f"/api/questions/{self.questions[1].id}/answer/", {"selected_answer": 0}, format="json")
        self.assertEqual(user_plan_slug(self.owner), "padrao")

    def test_invalid_claims(self):
        self.assertFalse(self.claim(self.owner))  # O próprio código.
        self.assertFalse(self.claim(code="naoexiste"))
        old = User.objects.create_user("antigo")
        User.objects.filter(pk=old.pk).update(date_joined=timezone.now() - timedelta(days=3))
        self.assertFalse(self.claim(User.objects.get(pk=old.pk)))
        self.assertTrue(self.claim())
        self.assertFalse(self.claim(code=code_for(User.objects.create_user("outro"))))
        self.assertEqual(Referral.objects.get().referrer, self.owner)

    def test_paid_period_is_extended_and_open_ended_or_busy_accounts_wait(self):
        self.claim()
        sub = Subscription.objects.filter(user=self.owner)
        advanced = Plan.objects.get(slug="avancado")
        sub.update(plan=advanced, gateway="efi", current_period_end=timezone.now() + timedelta(days=20))
        checkout = BillingCheckout.objects.create(user=self.owner, plan=advanced, cycle="mensal", amount_minor=1, price_id="x", gateway="efi", status="open")
        self.study()
        settle(self.friend)
        self.assertEqual(self.days_left(self.owner), 20)  # Compra em andamento: espera.
        checkout.status = "expired"
        checkout.save()
        settle(self.owner)
        self.assertEqual((user_plan_slug(self.owner), self.days_left(self.owner)), ("avancado", 27))
        self.assertEqual(Subscription.objects.get(user=self.owner).gateway, "efi")

    def test_open_ended_access_is_never_shortened(self):
        self.claim()
        Subscription.objects.filter(user=self.owner).update(plan=self.plan, current_period_end=None)
        self.study()
        settle(self.friend)
        self.assertIsNone(Subscription.objects.get(user=self.owner).current_period_end)
        self.assertEqual(user_plan_slug(self.friend), "padrao")

    def test_monthly_limit_holds_the_referrer_reward(self):
        for index in range(3):
            friend = User.objects.create_user(f"amigo{index}")
            self.claim(friend)
            self.study(friend)
            settle(friend)
            self.assertEqual(user_plan_slug(friend), "padrao")
        self.assertEqual(self.days_left(self.owner), 14)
        Referral.objects.filter(referrer_rewarded_at__isnull=False).update(referrer_rewarded_at=timezone.now() - timedelta(days=31))
        settle(self.owner)
        self.assertEqual(self.days_left(self.owner), 21)

    def test_reward_keeps_the_free_trial_and_allows_buying(self):
        self.claim()
        self.study()
        settle(self.friend)
        data = self.api(self.friend).get("/api/subscription/").data
        self.assertTrue(data["on_trial"])
        self.assertIsNone(Subscription.objects.get(user=self.friend).trial_used_at)

    def test_disabled_program_shows_and_grants_nothing(self):
        self.claim()
        self.study()
        self.assertTrue(self.api(self.owner).get("/api/study-alerts/").data["referrals"])
        ReferralProgram.objects.update(enabled=False)
        self.assertFalse(self.api(self.owner).get("/api/study-alerts/").data["referrals"])
        settle(self.friend)
        self.assertEqual(user_plan_slug(self.friend), "gratis")
        self.assertEqual(self.api(self.owner).get("/api/referrals/").data, {"enabled": False})
        self.assertFalse(self.claim(User.objects.create_user("mais-um")))

    def test_page_and_invitation_do_not_expose_people(self):
        self.claim()
        data = self.api(self.owner).get("/api/referrals/").data
        self.assertEqual((data["invited"][0]["name"], data["invited"][0]["status"]), ("ami•••", "studying"))
        body = APIClient().get(f"/api/referrals/invite/{data['code']}/")
        self.assertEqual(body.data, {"enabled": True, "plan": "Padrão", "days": 7, "questions_required": 2, "days_required": 2})
        self.assertEqual(APIClient().get("/api/referrals/invite/nada/").status_code, 404)

    def test_settings_are_restricted_and_validated(self):
        url = "/api/backoffice/settings/referrals/"
        self.assertEqual(self.api(self.owner).get(url).status_code, 403)
        admin = self.api(User.objects.create_superuser("chefe", "c@example.test", "x"))
        data = {"enabled": True, "plan": "avancado", "reward_days": 10, "questions_required": 5, "days_required": 3, "monthly_limit": 4}
        self.assertEqual(admin.put(url, data, format="json").status_code, 200)
        self.assertEqual(ReferralProgram.objects.get().plan.slug, "avancado")
        self.assertEqual(admin.put(url, {**data, "plan": "gratis"}, format="json").status_code, 400)
        self.assertEqual(admin.put(url, {**data, "reward_days": 0}, format="json").status_code, 400)
        ReferralProgram.objects.all().delete()
        self.assertFalse(admin.get(url).data["enabled"])
