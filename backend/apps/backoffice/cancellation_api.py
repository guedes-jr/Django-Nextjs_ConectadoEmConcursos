"""Cancelamentos e reembolsos. Nenhum dinheiro é devolvido sem a confirmação de um administrador."""
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.billing import efi_checkout, efi_gateway
from apps.billing.models import Cancellation
from apps.billing.stripe_gateway import BillingConflict, ChargeRefused, GatewayUnavailable
from .audit import log
from .permissions import Administrator
from .views import _finance_access


class FinanceAdministrator(Administrator):
    def has_permission(self, request, view):
        return super().has_permission(request, view) and _finance_access(request.user)


def row(item):
    return {"id": item.pk, "user_id": item.user_id, "username": item.user.username, "plan": item.plan_name,
            "reason": item.get_reason_display() if item.reason else "", "comment": item.comment, "created_at": item.created_at,
            "undone": bool(item.undone_at), "refund_status": item.refund_status, "resolved_at": item.resolved_at,
            "amount": item.amount_minor / 100 if item.amount_minor is not None else None,
            "method": item.checkout.method if item.checkout else "", "charge": item.checkout.session_id if item.checkout else ""}


@api_view(["GET"])
@permission_classes([FinanceAdministrator])
def cancellations(request):
    rows = Cancellation.objects.select_related("user", "checkout")
    return Response({"refunds": [row(item) for item in rows.filter(refund_status__in=["pending", "sent"]).order_by("id")],
                     "recent": [row(item) for item in rows.exclude(refund_status__in=["pending", "sent"]).order_by("-id")[:20]]})


@api_view(["POST"])
@permission_classes([FinanceAdministrator])
def refund(request, pk):
    """`efi`: pede o estorno do cartão à Efí. `done`: registra o que já foi devolvido no painel da Efí."""
    action = request.data.get("action")
    if action not in ("efi", "done"):
        return Response({"detail": "Ação inválida."}, status=400)
    with transaction.atomic():
        item = get_object_or_404(Cancellation.objects.select_for_update(), pk=pk)
        attempt = item.checkout
        if item.refund_status not in ("pending", "sent") or not attempt:
            raise BillingConflict("Este reembolso já foi concluído.")
        if action == "efi":
            if attempt.method != "card" or item.refund_status != "pending":
                raise BillingConflict("A Efí só devolve pelo sistema pagamentos com cartão, uma vez por cobrança.")
            # Marcado antes do envio: uma resposta perdida nunca provoca um segundo estorno.
            item.refund_status = "sent"
            item.save(update_fields=["refund_status"])
    if action == "efi":
        try:
            efi_gateway.request("POST", f"charge/card/{efi_gateway.charge_id(attempt.session_id)}/refund", attempt=attempt, data={})
        except ChargeRefused as exc:
            Cancellation.objects.filter(pk=pk, refund_status="sent").update(refund_status="pending")
            log(request, action="billing.refund_refused", resource_type="cancellation", resource_id=pk, after=exc.reason)
            raise BillingConflict("A Efí recusou o estorno. Um cartão aprovado há pouco pode ainda não constar como pago; tente mais tarde ou devolva pelo painel da Efí.")
        except GatewayUnavailable:
            log(request, action="billing.refund_uncertain", resource_type="cancellation", resource_id=pk)
            raise GatewayUnavailable("Não recebemos a resposta da Efí. Confira no painel dela antes de qualquer nova ação.")
        log(request, action="billing.refund_sent", resource_type="cancellation", resource_id=pk, after={"amount_minor": item.amount_minor})
    else:
        efi_checkout.apply_prepaid(attempt, "refunded")
        Cancellation.objects.filter(pk=pk).update(refund_status="done", resolved_at=timezone.now(), resolved_by=request.user)
        log(request, action="billing.refund_recorded", resource_type="cancellation", resource_id=pk, after={"amount_minor": item.amount_minor})
    return Response(row(Cancellation.objects.select_related("user", "checkout").get(pk=pk)))
