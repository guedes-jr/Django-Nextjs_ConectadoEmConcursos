"""Pix avulso nos três provedores. O código só é mostrado depois de o provedor confirmar a criação."""
import hashlib
import os
import re
import tempfile
from datetime import timedelta
from decimal import Decimal, InvalidOperation

import requests
from cryptography import x509
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.serialization import pkcs12
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.backoffice.audit import log
from . import asaas, configuration, stripe_gateway
from .models import PixCharge
from .stripe_gateway import BillingConflict, ChargeRefused, GatewayUnavailable

S = PixCharge.Status
FINAL = {S.REFUNDED, S.CANCELED, S.FAILED}


# --- Efí: API Pix, com certificado -------------------------------------------------

def read_certificate(content: bytes, password: str = "") -> str:
    """Converte o .p12 (ou .pem) em um PEM único e confere se chave e certificado combinam."""
    try:
        if b"-----BEGIN" in content:
            certificate = x509.load_pem_x509_certificate(content)
            key = serialization.load_pem_private_key(content, password.encode() or None)
        else:
            key, certificate, _ = pkcs12.load_key_and_certificates(content, password.encode() or None)
        public = lambda item: item.public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
        if not key or not certificate or public(key.public_key()) != public(certificate.public_key()):
            raise ValueError
    except (ValueError, TypeError):
        raise ValidationError({"detail": "Certificado inválido. Envie o arquivo .p12 baixado da Efí e, se houver, a senha dele."}) from None
    if certificate.not_valid_after_utc <= timezone.now():
        raise ValidationError({"detail": "Este certificado está vencido. Gere outro no painel da Efí."})
    return (key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
            + certificate.public_bytes(serialization.Encoding.PEM)).decode()


def certificate_expiry(pem: str):
    return x509.load_pem_x509_certificate(pem.encode()).not_valid_after_utc if pem else None


def _efi_http(config, certificate, method, path, **kwargs):
    base = "https://pix-h.api.efipay.com.br" if config["sandbox"] else "https://pix.api.efipay.com.br"
    try:
        response = requests.request(method, base + path, cert=certificate, timeout=(5, 20), allow_redirects=False, **kwargs)
        data = response.json() if response.content else {}
        if response.status_code in (400, 401, 403, 404, 409, 422, 429):
            data = data if isinstance(data, dict) else {}
            message = str(data.get("mensagem") or data.get("error_description") or data.get("detail") or "")[:240]
            for secret in (config["client_id"], config["client_secret"]):
                message = message.replace(secret, "[redigido]")
            raise ChargeRefused({"http_status": response.status_code, "message": message})
        if not 200 <= response.status_code < 300 or not isinstance(data, dict):
            raise GatewayUnavailable("A Efí não respondeu como esperado. Tente de novo em instantes.")
        return data
    except (requests.RequestException, ValueError, OSError):
        raise GatewayUnavailable("Não foi possível conectar à API Pix da Efí. Confira o certificado e o ambiente.") from None


def efi_request(method=None, path="", **kwargs):
    """Sem `method`, só autentica. O certificado fica em disco apenas durante o pedido."""
    config, extra = configuration.current(), configuration.efi_pix()
    if not (config["client_id"] and config["client_secret"] and extra["certificate"]):
        raise GatewayUnavailable("Informe as credenciais e o certificado da API Pix da Efí.")
    handle, name = tempfile.mkstemp(suffix=".pem")  # Criado com permissão só para o próprio usuário.
    try:
        with os.fdopen(handle, "w") as file:
            file.write(extra["certificate"])
        token = _efi_http(config, name, "POST", "/oauth/token", auth=(config["client_id"], config["client_secret"]),
                          json={"grant_type": "client_credentials"}).get("access_token")
        if not isinstance(token, str) or not token:
            raise GatewayUnavailable()
        return _efi_http(config, name, method, path, headers={"Authorization": f"Bearer {token}"}, **kwargs) if method else {}
    finally:
        os.unlink(name)


def _same(value, charge, *, minor=False):
    """O valor informado pelo provedor precisa ser o valor cobrado."""
    try:
        amount = Decimal(str(value)) if minor else Decimal(str(value)) * 100
    except InvalidOperation:
        amount = None
    if amount != charge.amount_minor:
        raise GatewayUnavailable("O provedor informou um valor diferente do cobrado. Confira no painel dele.")


def _efi_create(charge, payer):
    data = efi_request("PUT", f"/v2/cob/{charge.pk.hex}", json={
        "calendario": {"expiracao": _seconds(charge)}, "valor": {"original": f"{charge.amount_minor / 100:.2f}"},
        "chave": configuration.efi_pix()["pix_key"], "solicitacaoPagador": charge.description})
    if data.get("txid") != charge.pk.hex:
        raise GatewayUnavailable()
    _same((data.get("valor") or {}).get("original"), charge)
    return charge.pk.hex, data.get("pixCopiaECola")


def _efi_status(charge):
    data = efi_request("GET", f"/v2/cob/{charge.provider_id}")
    if data.get("status") == "CONCLUIDA":
        _same((data.get("valor") or {}).get("original"), charge)
        returned = sum(Decimal(str(item.get("valor", 0))) for pix in data.get("pix") or [] for item in pix.get("devolucoes") or [] if item.get("status") == "DEVOLVIDO")
        return S.REFUNDED if returned * 100 >= charge.amount_minor else S.PAID
    return S.CANCELED if str(data.get("status", "")).startswith("REMOVIDA") else S.OPEN


def _efi_cancel(charge):
    efi_request("PATCH", f"/v2/cob/{charge.provider_id}", json={"status": "REMOVIDA_PELO_USUARIO_RECEBEDOR"})


# --- Asaas: QR Code estático de uso único --------------------------------------------

def _asaas_config():
    config = configuration.asaas()
    if not config["api_key"]:
        raise GatewayUnavailable("Informe a chave da API do Asaas.")
    return config


def _asaas_create(charge, payer):
    config = _asaas_config()
    data = asaas.call(config, "POST", "pix/qrCodes/static", json={
        "addressKey": config["pix_key"], "description": charge.description, "value": charge.amount_minor / 100,
        "format": "ALL", "expirationSeconds": _seconds(charge), "allowsMultiplePayments": False, "externalReference": str(charge.pk)})
    return data.get("id"), data.get("payload")


def _asaas_status(charge):
    rows = asaas.call(_asaas_config(), "GET", "payments", params={"pixQrCodeId": charge.provider_id}).get("data")
    if not isinstance(rows, list):
        raise GatewayUnavailable()
    # O filtro é do provedor; a conferência é nossa.
    rows = [row for row in rows if row.get("pixQrCodeId") == charge.provider_id]
    for row in rows:
        if row.get("status") in ("RECEIVED", "CONFIRMED"):
            _same(row.get("value"), charge)
            return S.PAID
    return S.REFUNDED if any(row.get("status") == "REFUNDED" for row in rows) else S.OPEN


def _asaas_cancel(charge):
    asaas.call(_asaas_config(), "DELETE", f"pix/qrCodes/static/{charge.provider_id}")


# --- Stripe: PaymentIntent só com Pix --------------------------------------------------

def _stripe_config():
    config = configuration.stripe()
    if not stripe_gateway.valid_key(config):
        raise GatewayUnavailable("Informe a chave secreta da Stripe.")
    return config


def _stripe_create(charge, payer):
    data = {"amount": str(charge.amount_minor), "currency": "brl", "confirm": "true", "description": charge.description,
            "payment_method_types[]": "pix", "payment_method_data[type]": "pix", "metadata[pix_charge_id]": str(charge.pk),
            "payment_method_options[pix][expires_after_seconds]": str(_seconds(charge))}
    for field, key in (("name", "[name]"), ("email", "[email]"), ("tax_id", "[tax_id]")):
        if payer.get(field):
            data[f"payment_method_data[billing_details]{key}"] = payer[field]
    result = stripe_gateway.call(_stripe_config(), "POST", "payment_intents", data=data, key=f"pix-{charge.pk}")
    _same(result.get("amount"), charge, minor=True)
    return (stripe_gateway.stripe_id(result.get("id"), "pi_"),
            ((result.get("next_action") or {}).get("pix_display_qr_code") or {}).get("data"))


def _stripe_status(charge):
    data = stripe_gateway.call(_stripe_config(), "GET", f"payment_intents/{charge.provider_id}?expand[]=latest_charge")
    if data.get("status") == "succeeded":
        _same(data.get("amount_received"), charge, minor=True)
        latest = data.get("latest_charge")
        return S.REFUNDED if isinstance(latest, dict) and latest.get("refunded") is True else S.PAID
    # Sem pagamento no prazo, a Stripe devolve a intenção para "requires_payment_method".
    return {"canceled": S.CANCELED, "requires_payment_method": S.EXPIRED}.get(data.get("status"), S.OPEN)


def _stripe_cancel(charge):
    stripe_gateway.call(_stripe_config(), "POST", f"payment_intents/{charge.provider_id}/cancel")


PROVIDERS = {"efi": (_efi_create, _efi_status, _efi_cancel), "asaas": (_asaas_create, _asaas_status, _asaas_cancel),
             "stripe": (_stripe_create, _stripe_status, _stripe_cancel)}


# --- Comum aos três ----------------------------------------------------------------------

def _seconds(charge):
    return max(60, round((charge.expires_at - timezone.now()).total_seconds()))


def account(gateway):
    """(ambiente de teste?, identificação da conta sem revelar a credencial)"""
    if gateway == "efi":
        config = configuration.current()
        secret, sandbox = config["client_id"], config["sandbox"]
    elif gateway == "asaas":
        config = configuration.asaas()
        secret, sandbox = config["api_key"], config["sandbox"]
    else:
        config = configuration.stripe()
        secret, sandbox = config["secret_key"], not config["live"]
    return sandbox, hashlib.sha256(secret.encode()).hexdigest()


def missing(gateway) -> list[str]:
    """O que falta configurar para gerar Pix neste provedor."""
    if gateway == "efi":
        config, extra = configuration.current(), configuration.efi_pix()
        items = [("Client ID e Client Secret", config["client_id"] and config["client_secret"]),
                 ("certificado da API Pix", extra["certificate"]), ("chave Pix", extra["pix_key"])]
    elif gateway == "asaas":
        config = configuration.asaas()
        items = [("chave da API", config["api_key"]), ("chave Pix", config["pix_key"])]
    else:
        items = [("chave secreta", stripe_gateway.valid_key(configuration.stripe()))]
    return [label for label, value in items if not value]


def create(gateway, *, amount_minor, description, hours, payer=None, user=None, request=None):
    lacking = missing(gateway)
    if lacking:
        raise BillingConflict(f"Antes de gerar o Pix, salve: {', '.join(lacking)}.")
    sandbox, identity = account(gateway)
    charge = PixCharge.objects.create(gateway=gateway, sandbox=sandbox, account=identity, amount_minor=amount_minor,
        description=description, expires_at=timezone.now() + timedelta(hours=hours), created_by=user)
    try:
        provider_id, code = PROVIDERS[gateway][0](charge, payer or {})
        if not isinstance(code, str) or not re.fullmatch(r"000201[ -~\u00a0-\u00ff]{20,994}", code) or not re.fullmatch(r"[\w-]{1,255}", str(provider_id or "")):
            raise GatewayUnavailable("O provedor não devolveu um código Pix válido.")
    except Exception as exc:
        # Sem o código, ninguém consegue pagar: a tentativa é encerrada, e não repetida.
        charge.status = S.FAILED
        charge.save(update_fields=["status", "updated_at"])
        log(request, action="billing.pix_failed", resource_type="pix_charge", resource_id=charge.pk,
            after={"gateway": gateway, **getattr(exc, "reason", {})})
        raise
    charge.provider_id, charge.code, charge.status = provider_id, code, S.OPEN
    charge.save(update_fields=["provider_id", "code", "status", "updated_at"])
    log(request, action="billing.pix_created", resource_type="pix_charge", resource_id=charge.pk,
        after={"gateway": gateway, "sandbox": sandbox, "amount_minor": amount_minor, "description": description})
    return charge


def _same_account(charge):
    if account(charge.gateway) != (charge.sandbox, charge.account):
        raise BillingConflict("Este Pix foi gerado com outra conta ou ambiente. Consulte o painel do provedor.")


def refresh(charge, *, request=None):
    """Consulta o provedor. Só ele confirma pagamento."""
    if charge.status in FINAL or not charge.provider_id:
        return charge
    _same_account(charge)
    state = PROVIDERS[charge.gateway][1](charge)
    with transaction.atomic():
        charge = PixCharge.objects.select_for_update().get(pk=charge.pk)
        if state == S.OPEN and charge.expires_at <= timezone.now():
            state = S.EXPIRED
        # Resposta atrasada não desfaz um pagamento já confirmado; só a devolução muda isso.
        if state == charge.status or charge.status in FINAL or (charge.status == S.PAID and state != S.REFUNDED):
            return charge
        before, charge.status = charge.status, state
        if state == S.PAID:
            charge.paid_at = timezone.now()
        charge.save(update_fields=["status", "paid_at", "updated_at"])
        log(request, action="billing.pix_updated", resource_type="pix_charge", resource_id=charge.pk,
            before={"status": before}, after={"status": state, "gateway": charge.gateway})
    return charge


def refresh_by_provider(gateway, provider_id) -> bool:
    charge = PixCharge.objects.filter(gateway=gateway, provider_id=provider_id).first()
    if charge:
        refresh(charge)
    return bool(charge)


def cancel(charge, *, request=None):
    charge = refresh(charge, request=request)
    if charge.status != S.OPEN:
        raise BillingConflict(f"Este Pix não pode ser cancelado: {charge.get_status_display().lower()}.")
    PROVIDERS[charge.gateway][2](charge)
    with transaction.atomic():
        charge = PixCharge.objects.select_for_update().get(pk=charge.pk)
        if charge.status == S.OPEN:
            charge.status = S.CANCELED
            charge.save(update_fields=["status", "updated_at"])
            log(request, action="billing.pix_canceled", resource_type="pix_charge", resource_id=charge.pk, after={"gateway": charge.gateway})
    return charge


def check(gateway):
    """Autentica sem criar cobrança."""
    if gateway == "efi":
        efi_request()
    elif gateway == "asaas":
        asaas.call(_asaas_config(), "GET", "payments", params={"limit": 1})
    else:
        stripe_gateway.call(_stripe_config(), "GET", "balance")
