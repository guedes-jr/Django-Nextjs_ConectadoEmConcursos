from urllib.parse import urlencode

from allauth.core.exceptions import ImmediateHttpResponse
from allauth.socialaccount.adapter import DefaultSocialAccountAdapter
from django.conf import settings
from django.contrib.auth import get_user_model
from django.http import HttpResponseRedirect


def login_error_redirect(code):
    """Volta à tela de login, que traduz o código em uma mensagem."""
    return HttpResponseRedirect(f"{settings.FRONTEND_URL}/login?{urlencode({'error': code})}")


class CustomSocialAccountAdapter(DefaultSocialAccountAdapter):
    """Entrada com Google sem telas intermediárias, ligada à conta de mesmo e-mail."""

    def is_auto_signup_allowed(self, request, sociallogin):
        return True

    def pre_social_login(self, request, sociallogin):
        user = sociallogin.user
        if not sociallogin.is_existing:
            address = next(iter(sociallogin.email_addresses), None)
            email = address.email if address else user.email
            if not email:
                raise ImmediateHttpResponse(login_error_redirect("google"))
            user = get_user_model().objects.filter(email__iexact=email).order_by("id").first()
            if user is None:
                return  # Conta nova, criada automaticamente.
            # Só o e-mail confirmado pelo Google prova que a conta é da mesma pessoa.
            if not (address and address.verified):
                raise ImmediateHttpResponse(login_error_redirect("google"))
        if not user.is_active:
            raise ImmediateHttpResponse(login_error_redirect("blocked"))
        if not sociallogin.is_existing:
            sociallogin.connect(request, user)

    def on_authentication_error(self, request, provider, error=None, exception=None, extra_context=None):
        raise ImmediateHttpResponse(login_error_redirect("google_cancelled" if error == "cancelled" else "google"))
