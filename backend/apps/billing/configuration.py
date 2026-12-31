"""Runtime payment settings. Credentials never leave the backend."""
from django.conf import settings
from apps.core.email_delivery import decrypt_password
from .models import PaymentConfiguration


def notification_address(url):
    """Com a barra final: sem ela o servidor redireciona e o aviso de pagamento se perde."""
    return url.strip().rstrip("/") + "/" if url.strip() else ""


def current():
    row = PaymentConfiguration.objects.filter(pk=1).first()
    if row:
        return {"source": "admin", "gateway": row.gateway, "enabled": row.enabled,
                "sandbox": row.sandbox, "client_id": decrypt_password(row.client_id_encrypted) if row.client_id_encrypted else "",
                "client_secret": decrypt_password(row.client_secret_encrypted) if row.client_secret_encrypted else "",
                "notification_url": notification_address(row.notification_url)}
    return {"source": "environment", "gateway": settings.BILLING_GATEWAY, "enabled": True,
            "sandbox": settings.EFI_SANDBOX, "client_id": settings.EFI_CLIENT_ID,
            "client_secret": settings.EFI_CLIENT_SECRET, "notification_url": notification_address(settings.EFI_NOTIFICATION_URL)}


def _open(value):
    return decrypt_password(value) if value else ""


def efi_pix():
    """API Pix da Efí: mesmas credenciais da aplicação, mais certificado e chave Pix."""
    row = PaymentConfiguration.objects.filter(pk=1).first()
    return {"certificate": _open(row.efi_certificate_encrypted) if row else "", "pix_key": row.efi_pix_key if row else "",
            "payee_code": row.efi_payee_code if row else ""}


def asaas():
    row = PaymentConfiguration.objects.filter(pk=1).first()
    pix_key = row.asaas_pix_key if row else ""
    if row and row.asaas_api_key_encrypted:
        return {"source": "admin", "api_key": _open(row.asaas_api_key_encrypted), "webhook_token": _open(row.asaas_webhook_token_encrypted),
                "sandbox": row.asaas_sandbox, "pix_key": pix_key}
    return {"source": "environment", "api_key": settings.ASAAS_API_KEY, "webhook_token": settings.ASAAS_WEBHOOK_TOKEN,
            "sandbox": settings.ASAAS_SANDBOX, "pix_key": pix_key}


def stripe():
    row = PaymentConfiguration.objects.filter(pk=1).first()
    if row and row.stripe_secret_key_encrypted:
        key = _open(row.stripe_secret_key_encrypted)
        return {"source": "admin", "secret_key": key, "webhook_secret": _open(row.stripe_webhook_secret_encrypted),
                "live": key.startswith(("sk_live_", "rk_live_"))}
    return {"source": "environment", "secret_key": settings.STRIPE_SECRET_KEY, "webhook_secret": settings.STRIPE_WEBHOOK_SECRET,
            "live": settings.STRIPE_LIVE_MODE}
