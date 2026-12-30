import base64
import json
from datetime import timedelta
from io import StringIO
from unittest import mock

import http_ece
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import CommandError, call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.backoffice.models import RoutineSchedule
from apps.concursos.models import Concurso, ConcursoFollow
from apps.questions.models import Question, QuestionReview, UserAnswer

from . import push
from .models import Notification, NotificationPreference, PushSubscription


def b64(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def new_key():
    return b64(ec.generate_private_key(ec.SECP256R1()).private_numbers().private_value.to_bytes(32, "big"))


DEVICE = ec.generate_private_key(ec.SECP256R1())
P256DH = b64(DEVICE.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint))
AUTH = b"0123456789abcdef"
ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc"
POST = "pywebpush.requests.post"


def reply(code):
    return mock.Mock(status_code=code, reason="", text="", headers={})


@override_settings(WEBPUSH_PRIVATE_KEY=new_key(), FRONTEND_URL="https://example.test")
class PushTestCase(TestCase):
    def setUp(self):
        cache.clear()
        self.user = get_user_model().objects.create_user("aluno", password="x")
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def device(self, user=None, endpoint=ENDPOINT):
        return PushSubscription.objects.create(user=user or self.user, endpoint=endpoint, p256dh=P256DH, auth=b64(AUTH))

    def payload(self, **values):
        return {"endpoint": ENDPOINT, "p256dh": P256DH, "auth": b64(AUTH), **values}


class PushApiTests(PushTestCase):
    def test_public_key_matches_and_is_empty_when_disabled(self):
        self.assertEqual(len(base64.urlsafe_b64decode(self.client.get("/api/push/").data["public_key"] + "=")), 65)
        with override_settings(WEBPUSH_PRIVATE_KEY=""):
            self.assertEqual(self.client.get("/api/push/").data["public_key"], "")
        self.assertIn(APIClient().get("/api/push/").status_code, (401, 403))

    def test_subscribe_is_idempotent_and_follows_the_current_user(self):
        for _ in range(2):
            self.assertEqual(self.client.post("/api/push/subscription/", self.payload(), format="json").status_code, 200)
        other = get_user_model().objects.create_user("outra", password="x")
        client = APIClient()
        client.force_authenticate(other)
        client.post("/api/push/subscription/", self.payload(), format="json")
        self.assertEqual(PushSubscription.objects.get().user, other)
        self.client.delete("/api/push/subscription/", {"endpoint": ENDPOINT}, format="json")
        self.assertEqual(PushSubscription.objects.count(), 1)
        client.delete("/api/push/subscription/", {"endpoint": ENDPOINT}, format="json")
        self.assertEqual(PushSubscription.objects.count(), 0)

    def test_rejects_unknown_services_and_invalid_keys(self):
        bad = [{"endpoint": url} for url in ("http://fcm.googleapis.com/x", "https://localhost/x", "https://evil.test/fcm.googleapis.com",
               "https://fcm.googleapis.com.evil.test/x", "https://a@fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://fcm.googleapis.com:x/")]
        bad += [{"p256dh": "abc"}, {"p256dh": b64(b"\x04" + b"\x01" * 64)}, {"auth": "abc"}, {"auth": "é"}]
        for values in bad:
            self.assertEqual(self.client.post("/api/push/subscription/", self.payload(**values), format="json").status_code, 400, values)
        for url in ("https://updates.push.services.mozilla.com/x", "https://web.push.apple.com/x", "https://wns2-by3p.notify.windows.com/w/?t=1"):
            self.assertTrue(push.allowed_endpoint(url))

    def test_keeps_the_ten_most_recent_devices(self):
        for number in range(12):
            self.client.post("/api/push/subscription/", self.payload(endpoint=f"{ENDPOINT}{number}"), format="json")
        self.assertEqual(PushSubscription.objects.count(), 10)
        self.assertFalse(PushSubscription.objects.filter(endpoint=f"{ENDPOINT}0").exists())

    def test_follow_and_unfollow(self):
        item = Concurso.objects.create(source="t", external_id="1", title="Concurso")
        url = f"/api/concursos/{item.pk}/"
        self.assertFalse(self.client.get(url).data["is_following"])
        for _ in range(2):
            self.assertTrue(self.client.put(f"{url}follow/").data["is_following"])
        self.assertTrue(self.client.get(url).data["is_following"])
        self.assertFalse(self.client.delete(f"{url}follow/").data["is_following"])
        Concurso.objects.update(editorial_status="archived")
        self.assertEqual(self.client.put(f"{url}follow/").status_code, 404)

    def test_test_button_reports_delivery(self):
        self.assertEqual(self.client.post("/api/push/test/").status_code, 409)
        self.device()
        with mock.patch(POST, return_value=reply(201)):
            self.assertEqual(self.client.post("/api/push/test/").data, {"delivered": 1})


class PushDeliveryTests(PushTestCase):
    def test_message_can_be_decrypted_by_the_device(self):
        self.device()
        with mock.patch(POST, return_value=reply(201)) as post:
            self.assertEqual(push.send(self.user, "Título é", "Corpo", "/x", "t"), 1)
        message = json.loads(http_ece.decrypt(post.call_args.kwargs["data"], private_key=DEVICE, auth_secret=AUTH, version="aes128gcm"))
        self.assertEqual(message, {"title": "Título é", "body": "Corpo", "url": "/x", "tag": "t"})
        self.assertEqual(post.call_args.kwargs["timeout"], push.TIMEOUT)

    def test_revoked_device_is_removed_and_others_still_receive(self):
        self.device()
        self.device(endpoint=ENDPOINT + "2")
        self.device(endpoint=ENDPOINT + "3")
        PushSubscription.objects.update(created_at=timezone.now() - timedelta(days=1))
        with mock.patch(POST, side_effect=[reply(410), reply(500), reply(201)]):
            self.assertEqual(push.send(self.user, "a", "b", "/", "t"), 1)
        self.assertEqual(PushSubscription.objects.count(), 2)


    def test_new_device_survives_a_temporary_gone_response(self):
        self.device()
        with mock.patch(POST, side_effect=[reply(410), reply(201)]), mock.patch("apps.notifications.push_views.time.sleep"):
            self.assertEqual(self.client.post("/api/push/test/").data, {"delivered": 1})
        self.assertEqual(PushSubscription.objects.count(), 1)


class ReminderTests(PushTestCase):
    def setUp(self):
        super().setUp()
        self.device()
        self.now = timezone.now()

    def run_command(self, code=201):
        out = StringIO()
        with mock.patch(POST, return_value=reply(code)) as post:
            call_command("send_push_reminders", stdout=out)
        return post.call_count, out.getvalue()

    def review(self, due=True, marked=False):
        question = Question.objects.create(discipline="Português", year=2026, statement=f"Q{Question.objects.count()}", options=["a", "b"], correct_answer=0, status="approved")
        QuestionReview.objects.create(user=self.user, question=question, is_marked=marked,
                                      next_review_at=self.now + timedelta(days=-1 if due else 5))
        return question

    def follow(self, days, **values):
        item = Concurso.objects.create(source="t", external_id=str(Concurso.objects.count()), title="Concurso", deadline=timezone.localdate() + timedelta(days=days), **values)
        ConcursoFollow.objects.create(user=self.user, concurso=item)
        return item

    def test_review_reminder_once_a_day(self):
        self.review()
        self.review(due=False, marked=True)
        self.assertEqual(self.run_command()[0], 1)
        self.assertEqual(Notification.objects.get().body, "Você tem 2 questões para revisar hoje.")
        self.assertEqual(self.run_command()[0], 0)

    def test_plan_ending_is_announced_once_per_stage(self):
        from apps.billing.models import Plan, Subscription
        sub, _ = Subscription.objects.update_or_create(user=self.user, defaults={
            "plan": Plan.objects.get(slug="padrao"), "status": "active", "gateway": "efi", "current_period_end": self.now + timedelta(days=10)})
        self.assertEqual(self.run_command()[0], 0)
        Subscription.objects.filter(pk=sub.pk).update(current_period_end=self.now + timedelta(days=3))
        self.assertEqual(self.run_command()[0], 1)
        self.assertEqual(Notification.objects.get().title, "Seu plano Padrão termina em 3 dias")
        self.assertEqual(self.run_command()[0], 0)
        Subscription.objects.filter(pk=sub.pk).update(current_period_end=self.now + timedelta(days=40))  # Renovou.
        self.assertEqual(self.run_command()[0], 0)
        Subscription.objects.filter(pk=sub.pk).update(gateway="local", current_period_end=self.now + timedelta(days=2))
        self.assertEqual(self.run_command()[0], 0)  # Plano concedido pela equipe não pede renovação.

    def test_marked_or_future_reviews_alone_do_not_notify(self):
        self.review(due=False, marked=True)
        self.review(due=False)
        self.assertEqual(self.run_command()[0], 0)

    def test_ignored_reminders_become_weekly(self):
        question = self.review()
        for days in (1, 2, 3):
            item = Notification.objects.create(user=self.user, category="studies", title="x", metadata={"kind": "review"})
            Notification.objects.filter(pk=item.pk).update(created_at=self.now - timedelta(days=days))
        self.assertEqual(self.run_command()[0], 0)
        UserAnswer.objects.create(user=self.user, question=question, selected_answer=0, is_correct=True)
        self.assertEqual(self.run_command()[0], 1)

    def test_weekly_reminder_after_seven_days(self):
        self.review()
        for days in (8, 9, 10):
            item = Notification.objects.create(user=self.user, category="studies", title="x", metadata={"kind": "review"})
            Notification.objects.filter(pk=item.pk).update(created_at=self.now - timedelta(days=days))
        self.assertEqual(self.run_command()[0], 1)

    def test_deadline_stages_and_extension(self):
        item = self.follow(3)
        self.follow(4)
        self.follow(-1)
        self.follow(1, status="closed")
        self.follow(1, editorial_status="archived")
        self.assertEqual(self.run_command()[0], 1)
        self.assertEqual(Notification.objects.get().title, "Inscrições terminam em 3 dias")
        self.assertEqual(self.run_command()[0], 0)
        Concurso.objects.filter(pk=item.pk).update(deadline=timezone.localdate())
        self.assertEqual(self.run_command()[0], 1)
        self.assertEqual(Notification.objects.first().title, "Último dia de inscrição")
        Concurso.objects.filter(pk=item.pk).update(deadline=timezone.localdate() + timedelta(days=2))
        self.assertEqual(self.run_command()[0], 1)

    def test_disabled_category_and_users_without_device(self):
        self.review()
        self.follow(1)
        NotificationPreference.objects.create(user=self.user, category="studies", enabled=False)
        self.assertEqual(self.run_command()[0], 1)
        self.assertEqual(Notification.objects.get().category, "concursos")
        PushSubscription.objects.all().delete()
        Notification.objects.all().delete()
        self.assertEqual(self.run_command()[0], 0)
        self.assertEqual(Notification.objects.count(), 0)

    def test_failed_delivery_is_reported_and_retried(self):
        self.follow(2)
        with self.assertRaises(CommandError):
            self.run_command(500)
        self.assertEqual(Notification.objects.count(), 0)
        self.assertEqual(self.run_command()[0], 1)

    def test_disabled_feature_does_nothing(self):
        self.review()
        with override_settings(WEBPUSH_PRIVATE_KEY=""):
            self.assertIn("desligados", self.run_command()[1])

    def test_routine_is_scheduled_daily(self):
        schedule = RoutineSchedule.objects.get(routine_id="send_push_reminders")
        self.assertEqual((schedule.frequency, schedule.time_of_day.hour, schedule.enabled), ("daily", 9, True))
