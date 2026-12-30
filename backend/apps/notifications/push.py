"""Entrega de avisos no celular (Web Push)."""
import base64
import json
import logging
from datetime import timedelta
from functools import lru_cache
from urllib.parse import urlsplit

import requests
from cryptography.hazmat.primitives import serialization
from django.conf import settings
from django.utils import timezone
from py_vapid import Vapid
from pywebpush import WebPushException, webpush

from .models import PushSubscription

logger = logging.getLogger(__name__)

# O navegador informa o endereço de entrega: só aceitamos os serviços oficiais, para
# que ninguém use o servidor para acessar outros endereços.
PUSH_HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com", ".push.apple.com", ".notify.windows.com")
TIMEOUT = 10
# Logo após a ativação, o serviço do Google às vezes responde 410 por alguns segundos.
SETTLING = timedelta(minutes=10)


def allowed_endpoint(url: str) -> bool:
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        return False
    host = (parts.hostname or "").lower()
    return (parts.scheme == "https" and port in (None, 443) and not parts.username and not parts.password
            and any(host.endswith(name) if name.startswith(".") else host == name for name in PUSH_HOSTS))


@lru_cache(maxsize=2)
def _public_key(private_key: str) -> str:
    raw = Vapid.from_string(private_key).public_key.public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def public_key() -> str:
    """Chave que o navegador usa para se inscrever; vazia quando o recurso está desligado."""
    return _public_key(settings.WEBPUSH_PRIVATE_KEY) if settings.WEBPUSH_PRIVATE_KEY else ""


def send(user, title, body, url, tag, ttl=12 * 3600) -> int:
    """Envia a todos os aparelhos do aluno e devolve quantos receberam."""
    if not settings.WEBPUSH_PRIVATE_KEY:
        return 0
    data = json.dumps({"title": title, "body": body, "url": url, "tag": tag})
    delivered = 0
    for item in PushSubscription.objects.filter(user=user):
        try:
            webpush({"endpoint": item.endpoint, "keys": {"p256dh": item.p256dh, "auth": item.auth}}, data,
                    vapid_private_key=settings.WEBPUSH_PRIVATE_KEY, vapid_claims={"sub": settings.FRONTEND_URL},
                    ttl=ttl, timeout=TIMEOUT)
            delivered += 1
        except WebPushException as exc:
            code = getattr(exc.response, "status_code", None)
            if code in (404, 410) and timezone.now() - item.created_at > SETTLING:  # O aluno desinstalou ou revogou a permissão.
                item.delete()
            else:
                logger.warning("Aviso não entregue ao aparelho %s (HTTP %s).", item.pk, code)
        except requests.RequestException as exc:
            logger.warning("Aviso não entregue ao aparelho %s (%s).", item.pk, type(exc).__name__)
    return delivered
