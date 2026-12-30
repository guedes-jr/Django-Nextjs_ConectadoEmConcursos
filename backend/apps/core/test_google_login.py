from copy import deepcopy
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from allauth.socialaccount.models import SocialAccount
from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

PROVIDERS = deepcopy(settings.SOCIALACCOUNT_PROVIDERS)
PROVIDERS["google"]["APPS"] = [{"client_id": "id-sintetico", "secret": "segredo-sintetico", "key": ""}]
VIEWS = "allauth.socialaccount.providers"


class GoogleUnconfiguredTests(TestCase):
    def test_missing_credentials_return_to_login_instead_of_500(self):
        self.assertEqual(self.client.get("/api/auth/providers/").json(), {"google": False})
        response = self.client.get("/accounts/google/login/?next=/dashboard")
        self.assertRedirects(response, f"{settings.FRONTEND_URL}/login?error=google_unavailable", fetch_redirect_response=False)


@override_settings(SOCIALACCOUNT_PROVIDERS=PROVIDERS)
class GoogleLoginTests(TestCase):
    def finish(self, **claims):
        """Percorre ida e volta; só as chamadas de rede ao Google são substituídas."""
        start = self.client.get("/accounts/google/login/?next=/questions")
        target = urlsplit(start["Location"])
        query = parse_qs(target.query)
        self.assertEqual(target.netloc, "accounts.google.com")
        self.assertEqual(query["redirect_uri"], ["http://testserver/accounts/google/login/callback/"])
        data = {"sub": "g-1", "email": "aluno@example.test", "email_verified": True, "name": "Aluno", **claims}
        with patch(f"{VIEWS}.oauth2.client.OAuth2Client.get_access_token", return_value={"access_token": "t", "id_token": "j"}), \
                patch(f"{VIEWS}.google.views._verify_and_decode", return_value=data):
            return self.client.get("/accounts/google/login/callback/", {"code": "c", "state": query["state"][0]})

    def logged_user(self):
        return self.client.get("/api/me/")

    def test_new_student_enters_and_returns_to_the_requested_page(self):
        self.assertEqual(self.client.get("/api/auth/providers/").json(), {"google": True})
        response = self.finish()
        self.assertRedirects(response, "/questions", fetch_redirect_response=False)
        user = get_user_model().objects.get(email="aluno@example.test")
        self.assertEqual(self.client.session["_auth_user_id"], str(user.pk))
        self.assertEqual(self.logged_user().status_code, 200)

    def test_existing_account_is_linked_ignoring_case_and_keeps_password(self):
        user = get_user_model().objects.create_user("aluno", "Aluno@Example.test", "Senha-sintetica-1")
        for _ in range(2):
            self.assertRedirects(self.finish(), "/questions", fetch_redirect_response=False)
            self.client.logout()
        self.assertEqual(get_user_model().objects.count(), 1)
        self.assertEqual(SocialAccount.objects.get().user, user)
        user.refresh_from_db()
        self.assertTrue(user.check_password("Senha-sintetica-1"))

    def test_unverified_email_cannot_take_over_an_account(self):
        get_user_model().objects.create_user("aluno", "aluno@example.test", "x")
        self.assertIn("/login?error=google", self.finish(email_verified=False)["Location"])
        self.assertFalse(SocialAccount.objects.exists())
        self.assertNotIn("_auth_user_id", self.client.session)

    def test_blocked_account_is_refused(self):
        self.finish()
        self.client.logout()
        get_user_model().objects.update(is_active=False)
        self.assertIn("/login?error=blocked", self.finish()["Location"])
        self.assertNotIn("_auth_user_id", self.client.session)

    def test_cancelling_on_google_returns_to_login(self):
        start = self.client.get("/accounts/google/login/")
        state = parse_qs(urlsplit(start["Location"]).query)["state"][0]
        response = self.client.get("/accounts/google/login/callback/", {"error": "access_denied", "state": state})
        self.assertIn("/login?error=google_cancelled", response["Location"])
