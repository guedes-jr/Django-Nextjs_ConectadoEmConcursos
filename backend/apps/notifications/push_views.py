import base64
import binascii
import time

from cryptography.hazmat.primitives.asymmetric import ec
from django.db import transaction
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

from . import push
from .models import PushSubscription

MAX_DEVICES = 10


class PushTestThrottle(UserRateThrottle):
    scope = "push_test"
    rate = "5/hour"


def _key(value, size):
    try:
        raw = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    except (binascii.Error, ValueError):
        raw = b""
    if len(raw) != size:
        raise serializers.ValidationError("Chave inválida.")
    return value


class SubscriptionSerializer(serializers.Serializer):
    endpoint = serializers.CharField(max_length=1000)
    p256dh = serializers.CharField(max_length=120)
    auth = serializers.CharField(max_length=40)

    def validate_endpoint(self, value):
        if not push.allowed_endpoint(value):
            raise serializers.ValidationError("Este navegador usa um serviço de avisos não aceito.")
        return value

    def validate_p256dh(self, value):
        _key(value, 65)
        try:
            ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)))
        except ValueError:
            raise serializers.ValidationError("Chave inválida.")
        return value

    def validate_auth(self, value):
        return _key(value, 16)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def push_status(request):
    return Response({"public_key": push.public_key()})


@api_view(["POST", "DELETE"])
@permission_classes([IsAuthenticated])
def push_subscription(request):
    if request.method == "DELETE":
        PushSubscription.objects.filter(user=request.user, endpoint=str(request.data.get("endpoint", ""))).delete()
        return Response({"active": False})
    serializer = SubscriptionSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    with transaction.atomic():
        # O mesmo aparelho passa a ser de quem está usando agora.
        PushSubscription.objects.update_or_create(endpoint=data["endpoint"], defaults={
            "user": request.user, "p256dh": data["p256dh"], "auth": data["auth"]})
        keep = list(PushSubscription.objects.filter(user=request.user).order_by("-updated_at").values_list("pk", flat=True)[:MAX_DEVICES])
        PushSubscription.objects.filter(user=request.user).exclude(pk__in=keep).delete()
    return Response({"active": True})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([PushTestThrottle])
def push_test(request):
    for wait in (0, 3):  # Um aparelho recém-ativado pode levar alguns segundos para ser aceito.
        time.sleep(wait)
        delivered = push.send(request.user, "Avisos ativados", "É assim que seus lembretes vão aparecer.", "/profile", "test", ttl=300)
        if delivered or not request.user.push_subscriptions.exists():
            break
    if not delivered:
        return Response({"detail": "Não foi possível entregar o aviso. Desative e ative de novo neste aparelho."}, status=409)
    return Response({"delivered": delivered})
