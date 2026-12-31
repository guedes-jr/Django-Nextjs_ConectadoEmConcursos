"""Prepaid periods, provider-confirmed receipts and replay-safe Efí notifications."""
import calendar
import re
from datetime import timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import ValidationError
from rest_framework.throttling import AnonRateThrottle

from apps.backoffice.audit import log
from . import efi_gateway as gateway
from . import changes
from .changes import renewable
from .checkout import lock_user, pending_checkout
from .models import BillingCheckout, Cancellation, PaymentEvent, Subscription
from .stripe_gateway import BillingConflict, ChargeRefused, GatewayUnavailable
from .trials import on_trial

# Depois deste prazo, a criação sem resposta não está mais em andamento.
CREATION_LIMIT = timedelta(minutes=5)
TERMINAL = {"canceled", "expired", "refunded", "contested", "unpaid"}


class NotificationThrottle(AnonRateThrottle):
    rate = "120/min"


def period_end(start, cycle):
    months = {"mensal": 1, "semestral": 6, "anual": 12}[cycle]
    month = start.month - 1 + months
    year, month = start.year + month // 12, month % 12 + 1
    return start.replace(year=year, month=month, day=min(start.day, calendar.monthrange(year, month)[1]))


def invoice_of(attempt):
    return f"{attempt.gateway}:{'sandbox' if attempt.sandbox else 'live'}:{attempt.price_id}:{attempt.session_id}"


def validate_charge(attempt, charge):
    if (not isinstance(charge, dict) or gateway.charge_id(charge.get("charge_id")) != attempt.session_id
            or charge.get("custom_id") != str(attempt.pk)
            or type(charge.get("total")) is not int or charge["total"] != attempt.amount_minor):
        raise ValidationError("A cobrança Efí não corresponde ao plano contratado.")


def apply_charge(attempt, charge, *, paid_at=None):
    validate_charge(attempt, charge)
    apply_prepaid(attempt, charge.get("status"), paid_at=paid_at)


def apply_prepaid(attempt, state, *, paid_at=None):
    if attempt.sandbox and not settings.DEBUG:
        raise GatewayUnavailable("Uma cobrança de homologação não pode liberar acesso em produção.")
    provider = attempt.gateway
    with transaction.atomic():
        lock_user(attempt.user_id)
        attempt.refresh_from_db()
        sub = changes.promote(Subscription.objects.filter(user_id=attempt.user_id).first())
        invoice = invoice_of(attempt)
        # "approved" só existe no cartão: o banco autorizou e o crédito cai depois. O aluno já pode estudar.
        if state in {"paid", "approved"}:
            # A stale paid event must never undo a recorded reversal.
            if PaymentEvent.objects.filter(event_id=invoice + ":reversed").exists():
                return
            receipt = PaymentEvent.objects.filter(invoice_id=invoice, type__in=["payment.succeeded", "subscription.renewed"]).first()
            if not receipt:
                start = timezone.now()
                end = period_end(timezone.localtime(start), attempt.cycle)
                # A canceled boleto may still be paid later. Preserve newer access
                # and record the payment for support rather than replace its plan.
                overlap = bool(sub and not on_trial(sub) and sub.status == "active" and sub.current_period_end and sub.current_period_end > start)
                value = attempt.amount_minor + attempt.credit_minor
                extra = {}
                base = attempt.previous.get("checkout_id")
                if base:
                    # A troca ou renovação só vale sobre a mesma compra em que o preço foi calculado.
                    known = bool(sub and sub.gateway == provider and sub.checkout_id == base and sub.status == "active")
                else:
                    known = bool(overlap and attempt.renewal_for and sub.gateway == provider
                                 and sub.current_period_end == attempt.renewal_for
                                 and sub.plan_id == attempt.plan_id and sub.cycle == attempt.cycle)
                if attempt.kind == "upgrade":
                    overlap = not known
                    if known:
                        attempt.previous = changes.snapshot(sub)
                elif overlap and known:
                    overlap = False
                    attempt.previous = changes.snapshot(sub)
                    first, start = sub.period_start, sub.current_period_end
                    end = period_end(timezone.localtime(start), attempt.cycle)
                    if (sub.plan_id, sub.cycle) == (attempt.plan_id, attempt.cycle):
                        extra = {"period_start": first, "period_value_minor": None if sub.period_value_minor is None else sub.period_value_minor + value}
                    else:  # Já pago, mas o plano atual continua até o fim.
                        extra = {"plan_id": sub.plan_id, "cycle": sub.cycle, "price_amount_minor": sub.price_amount_minor,
                                 "period_start": first, "period_value_minor": sub.period_value_minor,
                                 "next_plan_id": attempt.plan_id, "next_cycle": attempt.cycle, "next_starts_at": start}
                if not overlap:
                    sub, _ = Subscription.objects.update_or_create(user_id=attempt.user_id, defaults={
                        "plan_id": attempt.plan_id, "cycle": attempt.cycle, "status": "active", "gateway": provider,
                        "checkout_id": str(attempt.pk), "provider_subscription_id": "", "provider_status": "paid",
                        "provider_price_id": "", "price_amount_minor": value, "currency": "brl",
                        "current_period_end": end, "cancel_at_period_end": False, "period_start": start, "period_value_minor": value,
                        "next_plan_id": None, "next_cycle": "", "next_starts_at": None, **extra,
                    })
                PaymentEvent.objects.create(event_id=invoice + ":paid", invoice_id=invoice,
                    type=PaymentEvent.Type.RENEWED if sub and sub.events.filter(type__in=["payment.succeeded", "subscription.renewed"]).exists() else PaymentEvent.Type.SUCCEEDED,
                    subscription=sub, user_id=attempt.user_id, amount_minor=attempt.amount_minor, currency="brl",
                    plan_slug=attempt.plan.slug, plan_name=attempt.plan.name, billing_cycle=attempt.cycle,
                    paid_at=paid_at or timezone.now(), period_start=None if overlap else start, period_end=None if overlap else end)
                log(action=f"billing.{provider}_payment_confirmed", resource_type="billing_checkout", resource_id=attempt.pk,
                    after={"amount_minor": attempt.amount_minor, "sandbox": attempt.sandbox, "requires_reconciliation": overlap})
            attempt.status = "complete"
            attempt.checkout_url, attempt.details = "", {}
        elif state in {"refunded", "contested"} or (attempt.status == "complete" and state in {"unpaid", "canceled"}):
            PaymentEvent.objects.get_or_create(event_id=invoice + ":reversed", defaults={
                "type": PaymentEvent.Type.CANCELED, "user_id": attempt.user_id, "subscription": sub})
            if sub and sub.gateway == provider and sub.checkout_id == str(attempt.pk):
                changes.undo(sub, attempt, state)
            Cancellation.objects.filter(checkout=attempt, refund_status__in=["pending", "sent"]).update(
                refund_status="done", resolved_at=timezone.now())
            attempt.status, attempt.checkout_url = "expired", ""
            log(action=f"billing.{provider}_payment_reversed", resource_type="billing_checkout", resource_id=attempt.pk, after={"status": state})
        elif attempt.status != "complete":
            if state in TERMINAL:
                attempt.status, attempt.checkout_url, attempt.details = "expired", "", {}
            elif state in {"waiting", "identified", "in_analysis", "settled"}:
                # settled is a manual mark, not confirmation of money received.
                attempt.status = "processing"
        attempt.save(update_fields=["status", "checkout_url", "details", "previous"])


def release(attempt, *, reason=None):
    """Encerra a tentativa que ficou sem cobrança conhecida.

    O link só chega ao aluno depois de gravado aqui; sem ele, ninguém pode pagar.
    Se um pagamento aparecer mesmo assim, a notificação o recupera pelo custom_id.
    """
    if not BillingCheckout.objects.filter(pk=attempt.pk, status="creating", session_id="").update(status="expired"):
        return False
    log(action="billing.efi_checkout_released", resource_type="billing_checkout", resource_id=attempt.pk,
        after=reason or {"error": "criação sem resposta"})
    attempt.refresh_from_db()
    return True


def abandoned(attempt):
    return (attempt.gateway == "efi" and attempt.status == "creating" and not attempt.session_id
            and attempt.created_at <= timezone.now() - CREATION_LIMIT)


def refresh(attempt):
    if not attempt.session_id:
        if abandoned(attempt) and release(attempt):
            return None
        raise BillingConflict("Sua cobrança ainda está sendo criada. Aguarde cinco minutos e tente de novo.")
    charge = gateway.request("GET", "charge/" + gateway.charge_id(attempt.session_id), attempt=attempt)
    apply_charge(attempt, charge)
    attempt.refresh_from_db()
    return charge


def prepare(user, plan, cycle, minor, method=""):
    """Tentativa de compra única por aluno. Devolve (tentativa, se é nova, endereço dos avisos)."""
    config = gateway.configuration()
    if not config["enabled"]:
        raise GatewayUnavailable("Novas cobranças estão desativadas.")
    if config["sandbox"] and not settings.DEBUG:
        raise GatewayUnavailable("Cobranças de homologação são permitidas apenas em ambiente de desenvolvimento.")
    url = config["notification_url"]
    if not url.startswith("https://"):
        raise GatewayUnavailable("Configure uma URL HTTPS pública para as notificações Efí.")
    with transaction.atomic():
        lock_user(user.pk)
        sub = changes.subscription_of(user)
        attempt = pending_checkout(user.pk)
        price = changes.quote(sub, plan, cycle)
        active = price["kind"] != "new"
        if attempt and abandoned(attempt) and release(attempt):
            attempt = None
        if attempt:
            if attempt.gateway != "efi" or attempt.plan_id != plan.pk or attempt.cycle != cycle:
                raise BillingConflict("Encerre a cobrança pendente antes de escolher outro plano.")
            created = False
        elif price["amount"] != minor:
            raise BillingConflict("O valor mudou. Atualize a página e confira antes de pagar.")
        else:
            attempt = BillingCheckout.objects.create(user=user, plan=plan, cycle=cycle, amount_minor=minor,
                gateway="efi", sandbox=config["sandbox"], price_id=gateway.fingerprint(config),
                renewal_for=sub.current_period_end if active else None, method=method,
                kind=price["kind"], credit_minor=price["credit"], previous={"checkout_id": sub.checkout_id} if active else {})
            created = True
    return attempt, created, url


def select_plan(user, plan, cycle, minor):
    minor = changes.quote(changes.subscription_of(user), plan, cycle)["amount"]
    attempt, created, url = prepare(user, plan, cycle, minor)
    if not created:
        refresh(attempt)
        return Subscription.objects.filter(user=user).first(), attempt
    # Never retry a creation automatically: this API does not promise idempotency.
    # A refusal frees the student at once; an uncertain answer, after CREATION_LIMIT.
    expiry = timezone.localdate() + timedelta(days=3)
    try:
        result = gateway.request("POST", "charge/one-step/link", attempt=attempt, data={
            "items": [{"name": f"{plan.name} - {cycle}"[:255], "value": minor, "amount": 1}],
            "metadata": {"custom_id": str(attempt.pk), "notification_url": url},
            "settings": {"payment_method": "all", "expire_at": expiry.isoformat(), "request_delivery_address": False},
        })
    except ChargeRefused as exc:
        release(attempt, reason=exc.reason)
        raise
    except GatewayUnavailable:
        log(action="billing.efi_checkout_uncertain", resource_type="billing_checkout", resource_id=attempt.pk)
        raise
    if not isinstance(result, dict):
        raise GatewayUnavailable()
    identifier = gateway.charge_id(result.get("charge_id"))
    payment_url = result.get("payment_url")
    if not gateway.valid_url(payment_url):
        log(action="billing.efi_checkout_uncertain", resource_type="billing_checkout", resource_id=attempt.pk,
            after={"error": "endereço de pagamento inesperado", "charge_id": identifier, "host": str(payment_url).split("/")[2:3]})
        raise GatewayUnavailable("A Efí retornou um endereço de pagamento inválido.")
    with transaction.atomic():
        lock_user(user.pk)
        attempt.refresh_from_db()
        if attempt.session_id and attempt.session_id != identifier:
            raise ValidationError("Identificador de cobrança divergente.")
        attempt.session_id = identifier
        validate_charge(attempt, result)
        if attempt.status == "creating":
            attempt.status, attempt.checkout_url = "open", payment_url
        attempt.save(update_fields=["session_id", "status", "checkout_url"])
        log(action="billing.efi_checkout_prepared", resource_type="billing_checkout", resource_id=attempt.pk,
            after={"plan": plan.slug, "cycle": cycle, "sandbox": attempt.sandbox})
    return Subscription.objects.filter(user=user).first(), attempt


def expire(attempt):
    charge = refresh(attempt)
    if charge is None:
        return
    if attempt.status == "complete":
        raise BillingConflict("Pagamento já confirmado. Seu período pago permanece ativo.")
    if charge["status"] in {"new", "link", "waiting", "unpaid"}:
        gateway.request("PUT", f"charge/{attempt.session_id}/cancel", attempt=attempt)
        refresh(attempt)
    if attempt.status != "expired":
        raise BillingConflict("Pagamento em processamento. Aguarde a confirmação da Efí.")


def process_notification(token):
    if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", token):
        raise ValidationError("Token de notificação inválido.")
    events = gateway.request("GET", "notification/" + token)
    if not isinstance(events, list) or not events or len(events) > 1000:
        raise ValidationError("Notificação Efí inválida.")
    # Fetch canonical charge, never trust the incoming POST or a historical status.
    latest = {}
    for event in events:
        if event.get("type") == "charge":
            identifier = gateway.charge_id(event.get("identifiers", {}).get("charge_id"))
            latest[identifier] = event
    for identifier, event in latest.items():
        try:
            attempt_id = UUID(str(event.get("custom_id")))
        except ValueError:
            continue
        attempt = BillingCheckout.objects.select_related("plan").filter(pk=attempt_id, gateway="efi").first()
        if not attempt:
            continue
        charge = gateway.request("GET", "charge/" + identifier, attempt=attempt)
        if not attempt.session_id:
            # Recovery of uncertain creation is bound by canonical custom_id and total.
            attempt.session_id = identifier
            validate_charge(attempt, charge)
            with transaction.atomic():
                lock_user(attempt.user_id)
                locked = BillingCheckout.objects.select_for_update().get(pk=attempt.pk)
                if locked.session_id and locked.session_id != identifier:
                    raise ValidationError("Identificador de cobrança divergente.")
                locked.session_id = identifier
                locked.save(update_fields=["session_id"])
        date = None
        for paid_event in events:
            if (paid_event.get("identifiers", {}).get("charge_id") == int(identifier)
                    and paid_event.get("status", {}).get("current") == "paid"):
                date = parse_datetime(paid_event.get("created_at", ""))
                if date and timezone.is_naive(date):
                    date = timezone.make_aware(date, ZoneInfo("America/Sao_Paulo"))
                break
        apply_charge(attempt, charge, paid_at=date)
    return "processed"
