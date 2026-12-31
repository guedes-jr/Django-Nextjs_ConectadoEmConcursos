"""Detached hosted checkout. Only canonical payment records grant access."""
import re
from datetime import timedelta
from decimal import Decimal
from uuid import UUID

import requests
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .checkout import lock_user, managed, pending_checkout
from .efi_checkout import apply_prepaid
from .models import BillingCheckout, Subscription
from .configuration import asaas as asaas_config
from .stripe_gateway import BillingConflict, ChargeRefused, GatewayUnavailable
from .trials import on_trial


def check_config():
    config = asaas_config()
    token = config["webhook_token"]
    if (not config["api_key"] or not re.fullmatch(r"\S{32,255}", token)
            or token == config["api_key"] or (config["sandbox"] and not settings.DEBUG)
            or not settings.FRONTEND_URL.startswith("https://")):
        raise GatewayUnavailable("Verifique as credenciais Asaas, o ambiente e a URL HTTPS do frontend.")


def api(method, path, **kwargs):
    check_config()
    return call(asaas_config(), method, path, **kwargs)


def refusal(response, secret):
    """Motivo informado pelo Asaas, sem a chave da conta."""
    try:
        detail = str(response.json()["errors"][0]["description"])[:240]
    except (ValueError, KeyError, IndexError, TypeError):
        detail = ""
    return {"http_status": response.status_code, "message": detail.replace(secret, "[redigido]")}


def call(config, method, path, **kwargs):
    host = "api-sandbox" if config["sandbox"] else "api"
    try:
        response = requests.request(method, f"https://{host}.asaas.com/v3/{path}",
            headers={"access_token": config["api_key"], "User-Agent": "ConectadoEmConcursos/1"},
            timeout=(5, 20), allow_redirects=False, **kwargs)
        if path == "checkouts" and response.status_code in (400, 401, 403, 422):
            BillingCheckout.objects.filter(pk=kwargs["json"]["externalReference"], gateway="asaas",
                status="creating", session_id="").update(status="expired")
        if response.status_code in (400, 401, 403, 404, 422, 429):
            raise ChargeRefused(refusal(response, config["api_key"]))
        if not 200 <= response.status_code < 300:
            raise GatewayUnavailable("O Asaas recusou a solicitação.")
        data = response.json() if response.content else {}
        if not isinstance(data, dict):
            raise ValueError
        return data
    except (requests.RequestException, ValueError):
        raise GatewayUnavailable("Falha na comunicação com o Asaas.") from None


def select_plan(user, plan, cycle, minor, *, renewal=None):
    check_config()
    previous = pending_checkout(user.pk)
    if previous and previous.gateway == "asaas" and previous.expires_at and previous.expires_at <= timezone.now():
        refresh(previous)
    now = timezone.now()
    with transaction.atomic():
        lock_user(user.pk)
        sub = Subscription.objects.filter(user=user).first()
        attempt = pending_checkout(user.pk)
        active = sub and not on_trial(sub) and sub.status == "active" and sub.current_period_end and sub.current_period_end > now
        if managed(sub) or (active and not (sub.gateway == "asaas" and sub.plan_id == plan.pk
                and sub.cycle == cycle and timezone.localdate(sub.current_period_end) <= timezone.localdate() + timedelta(days=3))):
            raise BillingConflict("Aguarde o período de renovação.")
        if renewal and (not active or sub.current_period_end != renewal or sub.cancel_at_period_end):
            return sub, None
        if attempt:
            if (attempt.gateway, attempt.plan_id, attempt.cycle, attempt.sandbox) != ("asaas", plan.pk, cycle, asaas_config()["sandbox"]):
                raise BillingConflict("Há outro checkout pendente.")
            if attempt.expires_at and attempt.expires_at <= now:
                raise BillingConflict("Pagamento aguardando confirmação.")
            return sub, attempt
        attempt = BillingCheckout.objects.create(user=user, plan=plan, cycle=cycle, gateway="asaas",
            sandbox=asaas_config()["sandbox"], price_id="detached", amount_minor=minor,
            renewal_for=sub.current_period_end if active else None, expires_at=now + timedelta(hours=24))
    base = settings.FRONTEND_URL + "/plans?checkout="
    result = api("POST", "checkouts", json={
        "billingTypes": ["PIX", "CREDIT_CARD"], "chargeTypes": ["DETACHED"],
        "minutesToExpire": 1440, "externalReference": str(attempt.pk),
        "callback": {"successUrl": base+"success", "cancelUrl": base+"canceled", "expiredUrl": base+"expired"},
        "items": [{"name": plan.name, "description": cycle, "quantity": 1, "value": minor / 100}],
    })
    bind(attempt, result.get("id"))
    return sub, attempt


def bind(attempt, identifier):
    try:
        identifier = str(UUID(str(identifier)))
    except ValueError:
        raise ValidationError("Checkout Asaas inválido.") from None
    host = "sandbox.asaas.com" if attempt.sandbox else "asaas.com"
    BillingCheckout.objects.filter(pk=attempt.pk, status="creating", session_id="").update(
        session_id=identifier, status="open", checkout_url=f"https://{host}/checkoutSession/show?id={identifier}")
    attempt.refresh_from_db()
    if attempt.session_id != identifier:
        raise ValidationError("Checkout divergente.")


def apply_payment(attempt, payment):
    if (payment.get("checkoutSession") != attempt.session_id or not attempt.session_id
            or payment.get("billingType") not in ("PIX", "CREDIT_CARD")
            or not isinstance(payment.get("value"), (int, float)) or isinstance(payment["value"], bool)
            or Decimal(str(payment["value"])) * 100 != attempt.amount_minor):
        raise ValidationError("Pagamento Asaas divergente.")
    state = payment.get("status")
    if state in ("RECEIVED", "CONFIRMED"):
        apply_prepaid(attempt, "paid")
    elif state in ("REFUNDED", "CHARGEBACK_REQUESTED", "CHARGEBACK_DISPUTE"):
        apply_prepaid(attempt, "refunded")


def refresh(attempt):
    if attempt.sandbox != asaas_config()["sandbox"]:
        raise GatewayUnavailable()
    if attempt.session_id:
        result = api("GET", "payments", params={"checkoutSession": attempt.session_id})
        rows = result.get("data")
        if not isinstance(rows, list) or result.get("hasMore"):
            raise GatewayUnavailable()
        for row in rows:
            apply_payment(attempt, row)
        if any(row.get("status") not in ("CANCELED", "REFUSED", "DELETED") for row in rows):
            return
    if attempt.expires_at and attempt.expires_at < timezone.now():
        BillingCheckout.objects.filter(pk=attempt.pk, status__in=["open", "creating"]).update(status="expired", checkout_url="")


def expire(attempt):
    if not attempt.session_id or attempt.sandbox != asaas_config()["sandbox"]:
        raise BillingConflict("Aguarde a confirmação do Asaas.")
    api("POST", f"checkouts/{attempt.session_id}/cancel")
    apply_prepaid(attempt, "canceled")


def notify(data):
    event = data.get("event")
    if event in ("CHECKOUT_CREATED", "CHECKOUT_PAID", "CHECKOUT_EXPIRED", "CHECKOUT_CANCELED"):
        obj = data.get("checkout") or {}
        if not isinstance(obj, dict) or not obj.get("id"):
            raise ValidationError("Checkout inválido.")
        attempts = BillingCheckout.objects.filter(gateway="asaas", sandbox=asaas_config()["sandbox"])
        attempt = attempts.filter(session_id=obj["id"]).first()
        if not attempt:
            try:
                ref = UUID(str(obj.get("externalReference")))
            except ValueError:
                return
            attempt = attempts.filter(pk=ref, status="creating").first()
        if attempt:
            bind(attempt, obj.get("id"))
            if event in ("CHECKOUT_EXPIRED", "CHECKOUT_CANCELED"):
                apply_prepaid(attempt, "expired")
            elif event == "CHECKOUT_PAID":
                refresh(attempt)
    elif event in ("PAYMENT_RECEIVED", "PAYMENT_CONFIRMED", "PAYMENT_REFUNDED", "PAYMENT_CHARGEBACK_REQUESTED"):
        if not isinstance(data.get("payment"), dict):
            raise ValidationError("Pagamento inválido.")
        identifier = data["payment"].get("id")
        if not re.fullmatch(r"pay_[a-zA-Z0-9_-]+", str(identifier)):
            raise ValidationError("Pagamento inválido.")
        if data["payment"].get("pixQrCodeId"):
            from .pix import refresh_by_provider
            if refresh_by_provider("asaas", str(data["payment"]["pixQrCodeId"])):
                return
        payment = api("GET", "payments/" + identifier)
        if payment.get("checkoutSession"):
            attempt = BillingCheckout.objects.filter(gateway="asaas", sandbox=asaas_config()["sandbox"],
                session_id=payment["checkoutSession"]).first()
            if attempt:
                apply_payment(attempt, payment)
