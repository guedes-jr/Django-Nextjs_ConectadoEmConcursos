"""Saldo do OpenRouter para as discursivas: avisa a equipe e pausa novos envios quando acaba."""
from decimal import Decimal, InvalidOperation

import requests
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from .models import AiBalance

API_URL = "https://openrouter.ai/api/v1"
# Abaixo disso, uma correção já pode ser recusada.
EMPTY_BELOW = Decimal("0.05")
State = AiBalance.State
PAUSED = (State.EMPTY, State.REFUSED)
MESSAGES = {
    State.LOW: ("Saldo baixo no OpenRouter", "Compre créditos para a correção de discursivas não parar."),
    State.EMPTY: ("Acabou o saldo do OpenRouter", "Novas correções de discursivas estão pausadas. Elas voltam sozinhas depois da compra de créditos."),
    State.REFUSED: ("O OpenRouter recusou a chave", "Novas correções de discursivas estão pausadas. Confira a chave configurada no servidor."),
}


class BalanceUnavailable(Exception):
    pass


class KeyRefused(Exception):
    pass


def _get(path) -> dict:
    try:
        response = requests.get(f"{API_URL}/{path}", timeout=20, headers={"Authorization": f"Bearer {settings.OPENROUTER_API_KEY}"})
        if response.status_code in (401, 403):
            raise KeyRefused
        response.raise_for_status()
        data = response.json()["data"]
        if not isinstance(data, dict):
            raise ValueError
        return data
    except (requests.RequestException, ValueError, KeyError, TypeError):
        raise BalanceUnavailable from None


def fetch_remaining() -> Decimal:
    """O menor entre os créditos da conta e o que resta do teto de gasto da chave."""
    key, account = _get("key"), _get("credits")
    try:
        remaining = Decimal(str(account["total_credits"])) - Decimal(str(account["total_usage"]))
        if key.get("limit_remaining") is not None:
            remaining = min(remaining, Decimal(str(key["limit_remaining"])))
        if not remaining.is_finite():
            raise ValueError
    except (KeyError, InvalidOperation, ValueError):
        raise BalanceUnavailable from None
    return max(remaining, Decimal(0))


def needs_balance() -> bool:
    from .essays import configured
    return configured() and not settings.ESSAY_MODEL.endswith(":free")


def current() -> AiBalance:
    return AiBalance.objects.get_or_create(pk=1)[0]


def paused() -> bool:
    return needs_balance() and AiBalance.objects.filter(pk=1, state__in=PAUSED).exists()


def _notify(state):
    from apps.notifications.services import notify
    title, body = MESSAGES[state]
    staff = get_user_model().objects.filter(is_active=True, is_staff=True).filter(Q(is_superuser=True) | Q(groups__name="Administrador")).distinct()
    for user in staff:
        notify(user, "billing", title, body, link="/admin")


def save_state(state, remaining=None) -> AiBalance:
    """Avisa só quando a situação muda, para não repetir o aviso a cada verificação."""
    current()
    with transaction.atomic():
        row = AiBalance.objects.select_for_update().get(pk=1)
        changed = row.state != state
        row.state, row.remaining, row.checked_at = state, remaining, timezone.now()
        row.save()
    if changed and state in MESSAGES:
        _notify(state)
    return row


def check() -> AiBalance:
    """Falha de rede não muda a situação: levanta BalanceUnavailable."""
    try:
        remaining = fetch_remaining()
    except KeyRefused:
        return save_state(State.REFUSED)
    if remaining < EMPTY_BELOW:
        state = State.EMPTY
    else:
        state = State.LOW if remaining < settings.AI_BALANCE_ALERT_USD else State.OK
    return save_state(state, remaining)
