"""Pagamento dentro do site pela Efí: Pix, boleto e cartão.

O cartão é tokenizado no navegador, direto com a Efí. Aqui chega só o token.
"""
import hashlib
import json
import re
from datetime import timedelta
from urllib.parse import urlparse

import segno
from django.conf import settings
from django.db import transaction
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.clickjacking import xframe_options_exempt
from django.views.decorators.csrf import csrf_exempt
from rest_framework import permissions, serializers
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

from apps.backoffice.audit import log
from apps.core.email_delivery import decrypt_password, encrypt_password
from . import changes, efi_checkout, efi_gateway as gateway
from .checkout import lock_user, pending_checkout, price_minor
from .configuration import current, efi_pix
from .models import BillingCheckout, Plan, SavedCard, Subscription
from .serializers import SubscriptionSerializer
from .stripe_gateway import BillingConflict, ChargeRefused, GatewayUnavailable

BILLET_DAYS = 3
PIX_CODE = re.compile(r"000201[ -~\u00a0-\u00ff]{20,994}")


class PayThrottle(UserRateThrottle):
    """Também dificulta o uso do site para testar cartões roubados."""
    scope = "billing_pay"
    rate = "12/hour"


def valid_cpf(cpf):
    if len(cpf) != 11 or len(set(cpf)) == 1:
        return False
    for size in (9, 10):
        total = sum(int(digit) * weight for digit, weight in zip(cpf, range(size + 1, 1, -1)))
        if total * 10 % 11 % 10 != int(cpf[size]):
            return False
    return True


class DigitsField(serializers.CharField):
    def to_internal_value(self, data):
        return re.sub(r"\D", "", super().to_internal_value(data))


class AddressInput(serializers.Serializer):
    street = serializers.CharField(max_length=200)
    number = serializers.CharField(max_length=20)
    neighborhood = serializers.CharField(max_length=100)
    zipcode = DigitsField(max_length=10)
    city = serializers.CharField(max_length=100)
    state = serializers.RegexField(r"^[A-Z]{2}$", error_messages={"invalid": "Informe a sigla do estado, como SP."})

    def validate_zipcode(self, value):
        if len(value) != 8:
            raise serializers.ValidationError("Informe um CEP com 8 números.")
        return value


class CustomerInput(serializers.Serializer):
    name = serializers.RegexField(r"^\s*\S+(\s+\S+)+\s*$", max_length=120, error_messages={"invalid": "Informe nome e sobrenome."})
    cpf = DigitsField(max_length=14)
    phone = DigitsField(max_length=20)
    address = AddressInput(required=False)

    def validate_cpf(self, value):
        if not valid_cpf(value):
            raise serializers.ValidationError("Confira o CPF.")
        return value

    def validate_phone(self, value):
        if not re.fullmatch(r"[1-9][1-9]9?\d{8}", value):
            raise serializers.ValidationError("Informe o telefone com DDD.")
        return value


class PayInput(serializers.Serializer):
    plan = serializers.SlugField()
    cycle = serializers.ChoiceField(choices=Subscription.Cycle.choices)
    # Valor em centavos que o aluno viu na tela.
    amount = serializers.IntegerField(required=False)
    method = serializers.ChoiceField(choices=["pix", "boleto", "card"])
    customer = CustomerInput(required=False)
    payment_token = serializers.RegexField(r"^[A-Za-z0-9_-]{20,128}$", required=False)
    tds_identifier = serializers.UUIDField(required=False)
    brand = serializers.ChoiceField(choices=["visa", "mastercard", "amex", "elo"], required=False)
    last4 = serializers.RegexField(r"^\d{4}$", required=False)
    save_card = serializers.BooleanField(default=False)
    use_saved = serializers.BooleanField(default=False)

    def validate(self, data):
        if data["method"] == "card":
            if not data.get("tds_identifier") or not (data["use_saved"] or (data.get("payment_token") and data.get("brand") and data.get("last4"))):
                raise serializers.ValidationError({"detail": "Não foi possível ler o cartão. Confira os dados e tente de novo."})
        if not data.get("customer") and not (data["method"] == "card" and data["use_saved"]):
            raise serializers.ValidationError({"detail": "Informe os dados de quem vai pagar."})
        if data["method"] == "boleto" and not data["customer"].get("address"):
            raise serializers.ValidationError({"detail": "Informe o endereço para emitir o boleto."})
        return data


# --- Configuração e cartão salvo ---------------------------------------------------

def available(config):
    return bool(config["gateway"] == "efi" and config["enabled"] and config["client_id"] and config["client_secret"]
                and config["notification_url"].startswith("https://") and (settings.DEBUG or not config["sandbox"]))


def card_account(config):
    code = efi_pix()["payee_code"]
    return hashlib.sha256(f"{code}:{config['sandbox']}".encode()).hexdigest() if code else ""


def usable_card(user, config):
    account = card_account(config)
    return SavedCard.objects.filter(user=user, account=account).first() if account else None


def save_card(user, config, data, customer):
    SavedCard.objects.update_or_create(user=user, defaults={
        "brand": data["brand"], "last4": data["last4"], "account": card_account(config), "last_used_at": timezone.now(),
        "vault_encrypted": encrypt_password(json.dumps({"token": data["payment_token"], "customer": customer}))})
    log(actor=user, action="billing.card_saved", resource_type="saved_card", resource_id=user.pk)


# --- Cobranças ---------------------------------------------------------------------

def pending_payload(attempt):
    if not attempt or not attempt.method or attempt.status not in ("open", "processing"):
        return None
    details = attempt.details if attempt.method != "card" else {}
    code = details.get("pix", "")
    return {"plan": attempt.plan.slug, "cycle": attempt.cycle, "method": attempt.method, "amount": attempt.amount_minor / 100,
            "pix": code, "qr": segno.make(code, error="m", micro=False).svg_data_uri(scale=5, border=4, light="#fff") if code else "",
            "barcode": details.get("barcode", ""), "pdf": details.get("pdf", ""), "due": details.get("due", "")}


def _customer(customer, user):
    if not user.email:
        raise ValidationError({"detail": "Cadastre um e-mail no seu perfil antes de pagar."})
    data = {"name": " ".join(customer["name"].split()), "cpf": customer["cpf"], "email": user.email, "phone_number": customer["phone"]}
    if customer.get("address"):
        data["address"] = dict(customer["address"])
    return data


def _bind(attempt, result):
    """Grava a cobrança recém-criada, conferindo identificador e valor."""
    if not isinstance(result, dict):
        raise GatewayUnavailable()
    identifier = gateway.charge_id(result.get("charge_id"))
    if type(result.get("total")) is not int or result["total"] != attempt.amount_minor:
        raise ValidationError("A cobrança Efí não corresponde ao plano contratado.")
    with transaction.atomic():
        lock_user(attempt.user_id)
        attempt.refresh_from_db()
        if attempt.session_id and attempt.session_id != identifier:
            raise ValidationError("Identificador de cobrança divergente.")
        attempt.session_id = identifier
        if attempt.status == "creating":
            attempt.status = "processing"
        attempt.save(update_fields=["session_id", "status"])


def _send(attempt, path, data):
    # Nunca repetir sozinho: a API não garante que a segunda chamada não cobre de novo.
    try:
        result = gateway.request("POST", path, attempt=attempt, data=data)
    except ChargeRefused as exc:
        efi_checkout.release(attempt, reason=exc.reason)
        raise
    except GatewayUnavailable:
        log(action="billing.efi_checkout_uncertain", resource_type="billing_checkout", resource_id=attempt.pk)
        raise
    _bind(attempt, result)
    log(action="billing.efi_checkout_prepared", resource_type="billing_checkout", resource_id=attempt.pk,
        after={"plan": attempt.plan.slug, "cycle": attempt.cycle, "sandbox": attempt.sandbox, "method": attempt.method})
    return result


def _base(attempt, url):
    return {"items": [{"name": f"{attempt.plan.name} - {attempt.cycle}"[:255], "value": attempt.amount_minor, "amount": 1}],
            "metadata": {"custom_id": str(attempt.pk), "notification_url": url}}


def charge_billet(attempt, url, customer):
    """Bolix: um boleto que também pode ser pago por Pix."""
    due = timezone.localdate() + timedelta(days=BILLET_DAYS)
    result = _send(attempt, "charge/one-step", {**_base(attempt, url),
        "payment": {"banking_billet": {"customer": customer, "expire_at": due.isoformat()}}})
    pix, pdf = result.get("pix"), result.get("pdf")
    code = pix.get("qrcode") if isinstance(pix, dict) else ""
    link = (pdf.get("charge") if isinstance(pdf, dict) else "") or result.get("link")
    barcode = result.get("barcode")
    attempt.details = {"pix": code if isinstance(code, str) and PIX_CODE.fullmatch(code) else "",
                       "barcode": barcode if isinstance(barcode, str) and re.fullmatch(r"[\d. ]{44,60}", barcode) else "",
                       "pdf": link if gateway.valid_url(link) else "", "due": due.isoformat()}
    if not attempt.details["pix" if attempt.method == "pix" else "barcode"]:
        efi_checkout.expire(attempt)
        raise GatewayUnavailable("A Efí não devolveu o código de pagamento. Nada foi cobrado; escolha outra forma de pagamento.")
    attempt.save(update_fields=["details"])


def charge_card(attempt, url, customer, token, tds_identifier):
    result = _send(attempt, "charge/card", {**_base(attempt, url), "customer": customer, "installments": 1, "payment_token": token,
        "tds_info": {"tds_identifier": str(tds_identifier), "challenge_callback_url": url.replace("/notifications/", "/3ds/")}})
    state = result.get("status")
    if state == "unpaid":
        efi_checkout.apply_prepaid(attempt, "unpaid")
        refusal = result.get("refusal")
        reason = str(refusal.get("reason") or "")[:240] if isinstance(refusal, dict) else ""
        return {"refused": reason or "O banco não autorizou o pagamento."}
    if state in ("approved", "paid"):
        efi_checkout.apply_prepaid(attempt, state)
        return {}
    form = (result.get("tds_challenge") or {}).get("form_data") if isinstance(result.get("tds_challenge"), dict) else None
    if isinstance(form, dict):
        target = urlparse(str(form.get("action_url") or ""))
        if target.scheme == "https" and target.hostname and not target.username:
            return {"challenge": {"url": target.geturl(), "creq": str(form.get("creq") or ""), "session": str(form.get("threeDSSessionData") or "")}}
    return {}


# --- Rotas -------------------------------------------------------------------------

def _quote(request, sub):
    """Valor do plano pedido na tela, já com o desconto da troca."""
    plan = Plan.objects.filter(slug=request.query_params.get("plan", ""), is_active=True, status=Plan.Status.PUBLISHED).first()
    cycle = request.query_params.get("cycle")
    if not plan or cycle not in Subscription.Cycle.values:
        return None
    try:
        return changes.quote(sub, plan, cycle)
    except BillingConflict as exc:
        return {"detail": str(exc.detail)}


@api_view(["GET"])
@permission_classes([permissions.IsAuthenticated])
def checkout(request):
    config = current()
    native = available(config)
    code = efi_pix()["payee_code"]
    attempt = pending_checkout(request.user.pk)
    if native and attempt and attempt.gateway == "efi" and attempt.session_id:
        try:
            efi_checkout.refresh(attempt)
        except (GatewayUnavailable, BillingConflict, ValidationError):
            pass
    sub = changes.subscription_of(request.user)
    card = usable_card(request.user, config) if native else None
    return Response({"native": native,
        "card": {"account": code, "environment": "sandbox" if config["sandbox"] else "production"} if native and code else None,
        "saved_card": {"brand": card.brand, "last4": card.last4} if card else None,
        "quote": _quote(request, sub),
        "last_status": BillingCheckout.objects.filter(user=request.user).order_by("-created_at").values_list("status", flat=True).first(),
        "name": request.user.get_full_name(), "status": attempt.status if attempt else None,
        "pending": pending_payload(attempt) if native else None,
        "subscription": SubscriptionSerializer(sub).data if sub else None})


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
@throttle_classes([PayThrottle])
def pay(request):
    serializer = PayInput(data=request.data)
    serializer.is_valid(raise_exception=True)
    data, user, config = serializer.validated_data, request.user, current()
    if not available(config):
        raise GatewayUnavailable("Novas cobranças estão desativadas.")
    plan = get_object_or_404(Plan, slug=data["plan"], is_active=True, status=Plan.Status.PUBLISHED)
    cycle, method = data["cycle"], data["method"]
    if not price_minor(plan, cycle):
        raise ValidationError("Este plano é gratuito.")
    minor = changes.quote(changes.subscription_of(user), plan, cycle)["amount"]
    if data.get("amount", minor) != minor:
        raise BillingConflict("O valor mudou. Atualize a página e confira antes de pagar.")
    token, vault = data.get("payment_token"), None
    if method == "card":
        if not efi_pix()["payee_code"]:
            raise GatewayUnavailable("O pagamento com cartão ainda não está disponível.")
        if data["use_saved"]:
            card = usable_card(user, config)
            if not card:
                raise ValidationError({"detail": "Cartão salvo não encontrado. Informe o cartão novamente."})
            vault = json.loads(decrypt_password(card.vault_encrypted))
            token = vault["token"]
    customer = _customer(vault["customer"] if vault else data["customer"], user)

    pending = pending_checkout(user.pk)
    if pending and pending.gateway == "efi" and pending.session_id:
        efi_checkout.refresh(pending)
        if pending.status == "complete":
            raise BillingConflict("Seu pagamento anterior acabou de ser confirmado.")
        if pending.status != "expired":
            same = pending.plan_id == plan.pk and pending.cycle == cycle and pending.amount_minor == minor
            # Pix e boleto são a mesma cobrança: trocar entre eles não gera outra.
            if same and method != "card" and pending.details.get("pix" if method == "pix" else "barcode"):
                BillingCheckout.objects.filter(pk=pending.pk).update(method=method)
                pending.method = method
                return Response({"status": pending.status, "pending": pending_payload(pending)})
            efi_checkout.expire(pending)

    attempt, created, url = efi_checkout.prepare(user, plan, cycle, minor, method)
    if not created:
        raise BillingConflict("Já existe um pagamento sendo criado. Aguarde alguns minutos e tente de novo.")
    outcome = {}
    try:
        if method == "card":
            outcome = charge_card(attempt, url, customer, token, data["tds_identifier"])
        else:
            charge_billet(attempt, url, customer)
    except ChargeRefused as exc:
        if "address" in str(exc.reason.get("field", "")) and "address" not in customer:
            return Response({"detail": "Para este pagamento, a Efí também pede o endereço.", "code": "address_required"}, status=409)
        return Response({"detail": "Não foi possível criar a cobrança. Nada foi cobrado. Confira seus dados ou escolha outra forma de pagamento."}, status=409)
    if outcome.get("refused"):
        return Response({"detail": f"Pagamento não autorizado: {outcome['refused']}", "code": "refused"}, status=402)
    if method == "card":
        if vault:
            SavedCard.objects.filter(user=user).update(last_used_at=timezone.now())
        elif data["save_card"]:
            save_card(user, config, data, {key: data["customer"][key] for key in ("name", "cpf", "phone")})
    attempt.refresh_from_db()
    return Response({"status": attempt.status, "pending": pending_payload(attempt), "challenge": outcome.get("challenge")}, status=201)


@api_view(["POST", "DELETE"])
@permission_classes([permissions.IsAuthenticated])
def saved_card(request):
    """POST: token para a biblioteca da Efí refazer a verificação do banco. DELETE: esquece o cartão."""
    if request.method == "DELETE":
        if SavedCard.objects.filter(user=request.user).delete()[0]:
            log(request, action="billing.card_removed", resource_type="saved_card", resource_id=request.user.pk)
        return Response(status=204)
    card = usable_card(request.user, current())
    if not card:
        raise ValidationError({"detail": "Cartão salvo não encontrado. Informe o cartão novamente."})
    response = Response({"payment_token": json.loads(decrypt_password(card.vault_encrypted))["token"]})
    response["Cache-Control"] = "no-store"
    return response


@csrf_exempt
@xframe_options_exempt
def tds_return(request):
    """Fim da verificação do banco, dentro do quadro. Não confirma nada: a página consulta a Efí."""
    return HttpResponse('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Verificação concluída</title>'
                        '<p style="font:16px system-ui;text-align:center;padding:2rem">Verificação concluída. Aguarde a confirmação.</p></html>')
