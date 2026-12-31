"""Credenciais por provedor e Pix avulso. Só superadministradores; credenciais nunca voltam ao navegador."""
import base64
import binascii

import segno
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.billing import configuration, pix
from apps.billing.models import BillingCheckout, PaymentConfiguration, PixCharge, Subscription
from apps.billing.stripe_gateway import ChargeRefused
from apps.core.email_delivery import encrypt_password
from .audit import log
from .permissions import SuperuserAccess

NAMES = {"efi": "Efí", "asaas": "Asaas", "stripe": "Stripe"}
HOURS = (1, 24, 72, 168)


def editable_row():
    """Linha única, bloqueada. Ao nascer, copia o que estava valendo pelo ambiente."""
    row = PaymentConfiguration.objects.select_for_update().filter(pk=1).first()
    if row:
        return row
    config = configuration.current()
    return PaymentConfiguration.objects.create(pk=1, gateway=config["gateway"], enabled=config["enabled"], sandbox=config["sandbox"],
        notification_url=config["notification_url"],
        client_id_encrypted=encrypt_password(config["client_id"]) if config["client_id"] else "",
        client_secret_encrypted=encrypt_password(config["client_secret"]) if config["client_secret"] else "")


def providers():
    efi, extra, asaas, stripe = configuration.current(), configuration.efi_pix(), configuration.asaas(), configuration.stripe()
    expiry = pix.certificate_expiry(extra["certificate"])
    data = {
        "efi": {"sandbox": efi["sandbox"], "pix_key": extra["pix_key"], "payee_code": extra["payee_code"], "has_certificate": bool(extra["certificate"]),
                "certificate_expires": expiry.isoformat() if expiry else None},
        "asaas": {"sandbox": asaas["sandbox"], "pix_key": asaas["pix_key"], "source": asaas["source"],
                  "has_api_key": bool(asaas["api_key"]), "has_webhook_token": bool(asaas["webhook_token"])},
        "stripe": {"sandbox": not stripe["live"], "source": stripe["source"],
                   "has_secret_key": bool(stripe["secret_key"]), "has_webhook_secret": bool(stripe["webhook_secret"])},
    }
    return {name: {**item, "pix_missing": pix.missing(name)} for name, item in data.items()}


class EfiInput(serializers.Serializer):
    payee_code = serializers.RegexField(r"^[A-Za-z0-9]{16,64}$", required=False, allow_blank=True, error_messages={"invalid": "Copie o identificador de conta do painel da Efí, em API > Introdução."})
    pix_key = serializers.CharField(max_length=77, allow_blank=True)
    certificate = serializers.CharField(max_length=90000, required=False)
    certificate_password = serializers.CharField(max_length=256, required=False, allow_blank=True, trim_whitespace=False)


class AsaasInput(serializers.Serializer):
    sandbox = serializers.BooleanField()
    pix_key = serializers.CharField(max_length=77, allow_blank=True)
    api_key = serializers.RegexField(r"^\S{20,512}$", required=False)
    webhook_token = serializers.RegexField(r"^\S{32,255}$", required=False, error_messages={"invalid": "Use de 32 a 255 caracteres, sem espaços."})


class StripeInput(serializers.Serializer):
    secret_key = serializers.RegexField(r"^(sk|rk)_(live|test)_\S{8,500}$", required=False, error_messages={"invalid": "Use a chave secreta, que começa com sk_ ou rk_."})
    webhook_secret = serializers.RegexField(r"^whsec_\S{8,500}$", required=False, error_messages={"invalid": "O segredo do webhook começa com whsec_."})


INPUTS = {"efi": EfiInput, "asaas": AsaasInput, "stripe": StripeInput}


def _block_account_change(gateway):
    pending = BillingCheckout.objects.filter(gateway=gateway, status__in=["creating", "open", "processing"]).exists()
    recurring = gateway == "stripe" and Subscription.objects.filter(gateway="stripe", status="active").exists()
    if pending or recurring or PixCharge.objects.filter(gateway=gateway, status="open").exists():
        raise serializers.ValidationError({"detail": f"Não troque a conta ou o ambiente {NAMES[gateway]} com cobranças em aberto ou assinaturas vigentes."})


@api_view(["GET"])
@permission_classes([SuperuserAccess])
def provider_list(request):
    return Response(providers())


@api_view(["PUT"])
@permission_classes([SuperuserAccess])
def provider_detail(request, gateway):
    serializer = INPUTS[gateway](data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    with transaction.atomic():
        row = editable_row()
        if gateway == "efi":
            row.efi_pix_key = data["pix_key"].strip()
            row.efi_payee_code = data.get("payee_code", row.efi_payee_code)
            if data.get("certificate"):
                try:
                    content = base64.b64decode(data["certificate"], validate=True)
                except (binascii.Error, ValueError):
                    raise serializers.ValidationError({"detail": "Não foi possível ler o arquivo do certificado."}) from None
                row.efi_certificate_encrypted = encrypt_password(pix.read_certificate(content, data.get("certificate_password", "")))
        elif gateway == "asaas":
            old = configuration.asaas()
            key, token = data.get("api_key", old["api_key"]), data.get("webhook_token", old["webhook_token"])
            if key and token == key:
                raise serializers.ValidationError({"detail": "A senha do webhook precisa ser diferente da chave da API."})
            if old["api_key"] and (key, data["sandbox"]) != (old["api_key"], old["sandbox"]):
                if not data.get("api_key"):
                    raise serializers.ValidationError({"detail": "Ao trocar o ambiente, informe a chave da API correspondente."})
                _block_account_change("asaas")
            row.asaas_pix_key, row.asaas_sandbox = data["pix_key"].strip(), data["sandbox"]
            row.asaas_api_key_encrypted = encrypt_password(key) if key else ""
            row.asaas_webhook_token_encrypted = encrypt_password(token) if token else ""
        else:
            old = configuration.stripe()
            key, secret = data.get("secret_key", old["secret_key"]), data.get("webhook_secret", old["webhook_secret"])
            if old["secret_key"] and key != old["secret_key"]:
                _block_account_change("stripe")
            row.stripe_secret_key_encrypted = encrypt_password(key) if key else ""
            row.stripe_webhook_secret_encrypted = encrypt_password(secret) if secret else ""
        row.updated_by = request.user
        row.save()
        log(request, action="settings.payment_provider_updated", resource_type="payment_configuration", resource_id=row.pk,
            after={"gateway": gateway, "changed": sorted(set(data) - {"certificate_password"})})
    return Response(providers())


def refused(gateway, exc):
    reason = " — ".join(str(exc.reason[key]) for key in ("http_status", "message") if exc.reason.get(key))
    return Response({"detail": f"{NAMES[gateway]} recusou o pedido ({reason or 'sem detalhes'}). Nenhum Pix foi gerado."}, status=409)


@api_view(["POST"])
@permission_classes([SuperuserAccess])
def provider_test(request, gateway):
    lacking = [item for item in pix.missing(gateway) if item != "chave Pix"]
    if lacking:
        return Response({"detail": f"Antes de testar, salve: {', '.join(lacking)}."}, status=409)
    try:
        pix.check(gateway)
    except ChargeRefused as exc:
        return refused(gateway, exc)
    log(request, action="settings.payment_tested", resource_type="payment_configuration", resource_id=1, after={"gateway": gateway, "service": "pix"})
    return Response({"detail": f"Conexão com {NAMES[gateway]} validada. Nenhuma cobrança foi criada."})


class PixInput(serializers.Serializer):
    gateway = serializers.ChoiceField(choices=list(NAMES))
    amount = serializers.DecimalField(max_digits=8, decimal_places=2, min_value=1, max_value=10000)
    description = serializers.CharField(max_length=60)
    hours = serializers.ChoiceField(choices=HOURS)
    # Repassados à Stripe e nunca guardados.
    name = serializers.CharField(max_length=120, required=False, allow_blank=True)
    email = serializers.EmailField(required=False, allow_blank=True)
    tax_id = serializers.RegexField(r"^[\d./-]{0,18}$", required=False, allow_blank=True)

    def validate_tax_id(self, value):
        digits = "".join(filter(str.isdigit, value))
        if digits and len(digits) not in (11, 14):
            raise serializers.ValidationError("Informe um CPF ou CNPJ completo.")
        return digits


def payload(charge):
    live = charge.status == PixCharge.Status.OPEN
    return {"id": str(charge.pk), "gateway": charge.gateway, "sandbox": charge.sandbox, "amount": charge.amount_minor / 100,
            "description": charge.description, "status": charge.status, "status_label": charge.get_status_display(),
            "code": charge.code if live else "", "expires_at": charge.expires_at.isoformat(), "created_at": charge.created_at.isoformat(),
            "paid_at": charge.paid_at.isoformat() if charge.paid_at else None,
            # Fundo branco: o leitor do banco precisa do contraste também no tema escuro.
            "qr": segno.make(charge.code, error="m", micro=False).svg_data_uri(scale=5, border=4, light="#fff") if live else ""}


@api_view(["GET", "POST"])
@permission_classes([SuperuserAccess])
def pix_list(request):
    if request.method == "GET":
        gateway = request.query_params.get("gateway")
        rows = PixCharge.objects.filter(gateway=gateway) if gateway in NAMES else PixCharge.objects.all()
        return Response([payload(row) for row in rows[:20]])
    serializer = PixInput(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    try:
        charge = pix.create(data["gateway"], amount_minor=int(data["amount"] * 100), description=data["description"], hours=data["hours"],
                            payer={key: data.get(key, "") for key in ("name", "email", "tax_id")}, user=request.user, request=request)
    except ChargeRefused as exc:
        return refused(data["gateway"], exc)
    return Response(payload(charge), status=201)


@api_view(["POST"])
@permission_classes([SuperuserAccess])
def pix_action(request, pk, action):
    charge = get_object_or_404(PixCharge, pk=pk)
    try:
        return Response(payload((pix.refresh if action == "refresh" else pix.cancel)(charge, request=request)))
    except ChargeRefused as exc:
        reason = exc.reason.get("message") or exc.reason.get("http_status") or "sem detalhes"
        return Response({"detail": f"{NAMES[charge.gateway]} recusou a consulta ({reason}). A situação do Pix não mudou."}, status=409)
