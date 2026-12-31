from django.shortcuts import get_object_or_404
from rest_framework import permissions, status
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from .checkout import cancel_subscription, expire_checkout, select_plan
from .efi_checkout import NotificationThrottle
from .models import Plan, Subscription
from .serializers import PlanSerializer, SubscribeSerializer, SubscriptionSerializer
from .stripe_gateway import GatewayUnavailable, verify_event
from .webhooks import process_event


@api_view(["POST"])
@authentication_classes([])
@permission_classes([permissions.AllowAny])
def asaas_webhook(request):
    from secrets import compare_digest
    from .asaas import notify
    from .configuration import asaas as asaas_config
    config = asaas_config()
    token = config["webhook_token"]
    if len(token) < 32 or token == config["api_key"] or not compare_digest(
            token.encode(), request.headers.get("asaas-access-token", "").encode()):
        return Response(status=403)
    if len(request.body) > 262144:
        return Response(status=413)
    if not isinstance(request.data, dict):
        raise ValidationError("Evento inválido.")
    notify(request.data)
    return Response({"received": True})


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def plans(request):
    return Response(PlanSerializer(Plan.objects.filter(is_active=True, status=Plan.Status.PUBLISHED), many=True).data)


@api_view(["GET", "POST"])
@permission_classes([permissions.IsAuthenticated])
def subscription(request):
    if request.method == "GET":
        from .checkout import pending_checkout
        attempt = pending_checkout(request.user.pk)
        if attempt and attempt.gateway == "efi" and attempt.session_id:
            from .efi_checkout import refresh
            try:
                refresh(attempt)
            except (GatewayUnavailable, ValidationError):
                pass  # A consulta é um extra: sem a Efí, o aluno ainda vê a assinatura salva.
        current = Subscription.objects.filter(user=request.user).select_related("plan").first()
        return Response(SubscriptionSerializer(current).data if current else None)
    serializer = SubscribeSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    plan = get_object_or_404(Plan, slug=serializer.validated_data["plan"], is_active=True, status=Plan.Status.PUBLISHED)
    sub, attempt = select_plan(request.user, plan, serializer.validated_data["cycle"], request=request)
    detail = "Plano gratuito ativado."
    if attempt:
        detail = "Checkout expirado. Selecione o plano novamente." if attempt.status == "expired" else "Aguarde a confirmação do pagamento. O retorno do checkout não ativa o plano."
    return Response({"subscription": SubscriptionSerializer(sub).data if sub else None,
                     "checkout_required": bool(attempt), "checkout_url": attempt.checkout_url if attempt and attempt.status == "open" else None,
                     "checkout_status": attempt.status if attempt else None,
                     "checkout_gateway": attempt.gateway if attempt else None,
                     "detail": detail},
                    status=status.HTTP_202_ACCEPTED if attempt else status.HTTP_200_OK)


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def trial(request):
    from .trials import start_trial
    plan = get_object_or_404(Plan, slug=str(request.data.get("plan", "")), is_active=True, status=Plan.Status.PUBLISHED)
    return Response(SubscriptionSerializer(start_trial(request.user, plan, request=request)).data)


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def cancel(request):
    return Response(SubscriptionSerializer(cancel_subscription(request.user, request=request)).data)


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def expire(request):
    expire_checkout(request.user, request=request)
    return Response({"detail": "Checkout pendente encerrado."})


@api_view(["POST"])
@authentication_classes([])
@permission_classes([permissions.AllowAny])
def stripe_webhook(request):
    try:
        length = int(request.META.get("CONTENT_LENGTH") or 0)
    except ValueError as exc:
        raise ValidationError("Tamanho de evento inválido.") from exc
    if length > 262144:
        return Response({"detail": "Evento excede o limite."}, status=413)
    body = request.body
    if len(body) > 262144:
        return Response({"detail": "Evento excede o limite."}, status=413)
    event = verify_event(body, request.headers.get("Stripe-Signature", ""))
    return Response({"outcome": process_event(event)})


@api_view(["POST"])
@authentication_classes([])
@permission_classes([permissions.AllowAny])
@throttle_classes([NotificationThrottle])
def efi_notification(request):
    from .efi_checkout import process_notification
    if len(request.body) > 4096:
        return Response({"detail": "Notificação excede o limite."}, status=413)
    if not hasattr(request.data, "get"):
        raise ValidationError("Notificação inválida.")
    return Response({"outcome": process_notification(request.data.get("notification"))})
