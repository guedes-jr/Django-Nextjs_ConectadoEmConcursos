"""Disponibilidade do login social, para nunca oferecer um botão que falha."""
from allauth.socialaccount.adapter import get_adapter
from allauth.socialaccount.providers.google.views import oauth2_login
from django.http import JsonResponse
from django.views.decorators.http import require_safe

from .adapters import login_error_redirect


def google_enabled(request):
    return any(app.client_id and app.secret for app in get_adapter(request).list_apps(request, provider="google"))


@require_safe
def providers(request):
    response = JsonResponse({"google": google_enabled(request)})
    response["Cache-Control"] = "no-store"
    return response


def google_login(request):
    if not google_enabled(request):
        return login_error_redirect("google_unavailable")
    return oauth2_login(request)
