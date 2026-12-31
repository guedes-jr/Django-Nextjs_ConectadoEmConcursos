"""Minha assinatura: histórico, troca de plano, cartão, cancelamento e reembolso."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, serializers
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.backoffice.audit import log
from . import changes, efi_checkout
from .checkout import cancel_subscription, expire_checkout, lock_user, managed, pending_checkout
from .configuration import current, efi_pix
from .efi_native import CustomerInput, PayThrottle, available, save_card, usable_card
from .models import BillingCheckout, Cancellation, PaymentEvent, Plan, Subscription
from .serializers import SubscriptionSerializer
from .stripe_gateway import BillingConflict, GatewayUnavailable

PAID = ("payment.succeeded", "subscription.renewed")
# Direito de arrependimento: art. 49 do Código de Defesa do Consumidor.
WITHDRAWAL = timedelta(days=7)
OPEN_REFUND = ("pending", "sent")


def money(minor):
    return None if minor is None else minor / 100


def withdrawal(sub):
    """Compra que ainda pode ser desfeita com reembolso, ou None."""
    if not changes.in_paid_period(sub) or sub.gateway != "efi" or not sub.checkout_id:
        return None
    attempt = BillingCheckout.objects.filter(pk=sub.checkout_id, gateway="efi", status="complete").select_related("plan").first()
    if not attempt or attempt.cancellations.exists():
        return None
    invoice = efi_checkout.invoice_of(attempt)
    paid_at = PaymentEvent.objects.filter(invoice_id=invoice, type__in=PAID).values_list("paid_at", flat=True).first()
    if not paid_at or paid_at + WITHDRAWAL <= timezone.now() or PaymentEvent.objects.filter(event_id=invoice + ":reversed").exists():
        return None
    return attempt, paid_at + WITHDRAWAL


def history(user):
    attempts = {efi_checkout.invoice_of(item): item for item in
                BillingCheckout.objects.filter(user=user).exclude(session_id="").prefetch_related("cancellations")}
    events = list(PaymentEvent.objects.filter(user=user, processed=True).order_by("-paid_at", "-id"))
    undone = {event.event_id for event in events if event.type == "subscription.canceled"}
    rows = []
    for event in events:
        if event.type not in PAID:
            continue
        attempt = attempts.get(event.invoice_id)
        refunding = attempt and any(item.refund_status in OPEN_REFUND for item in attempt.cancellations.all())
        rows.append({"id": event.pk, "paid_at": event.paid_at or event.created_at, "plan": event.plan_name, "cycle": event.billing_cycle,
                     "amount": money(event.amount_minor), "method": attempt.method if attempt else "",
                     "credit": money(attempt.credit_minor) if attempt and attempt.credit_minor else None,
                     "period_start": event.period_start, "period_end": event.period_end,
                     "status": "refunded" if event.invoice_id + ":reversed" in undone else "refunding" if refunding else "paid"})
    return rows


def options(sub):
    """Cada plano e ciclo à venda: preço, quanto custa trocar já e se dá para agendar."""
    active = changes.in_paid_period(sub)
    rows = []
    for plan in Plan.objects.filter(is_active=True, status=Plan.Status.PUBLISHED, monthly_price__gt=0).order_by("monthly_price", "id"):
        for cycle, price in (("mensal", plan.monthly_price), ("semestral", plan.semiannual_price), ("anual", plan.annual_price)):
            if not price:
                continue
            same = bool(active and sub.plan_id == plan.pk and sub.cycle == cycle)
            try:
                now = changes.quote(sub, plan, cycle)
            except BillingConflict:
                now = None
            rows.append({"plan": plan.slug, "name": plan.name, "cycle": cycle, "price": float(price), "current": same,
                         "now": {"kind": now["kind"], "amount": money(now["amount"]), "credit": money(now["credit"])} if now else None,
                         "schedule": bool(active and sub.gateway == "efi" and not same and not sub.next_starts_at)})
    return rows


def payload(user):
    sub, config = changes.subscription_of(user), current()
    native = available(config)
    code, card, undo = efi_pix()["payee_code"], usable_card(user, config) if native else None, withdrawal(sub)
    refund = Cancellation.objects.filter(user=user, refund_status__in=OPEN_REFUND).order_by("-id").first()
    return {"subscription": SubscriptionSerializer(sub).data if sub else None, "enabled": config["enabled"],
            "options": options(sub), "history": history(user),
            "withdrawal": {"amount": money(undo[0].amount_minor), "until": undo[1], "returns_to_previous": changes_back(undo[0])} if undo else None,
            "refund": {"amount": money(refund.amount_minor), "requested_at": refund.created_at} if refund else None,
            "saved_card": {"brand": card.brand, "last4": card.last4} if card else None,
            "card": {"account": code, "environment": "sandbox" if config["sandbox"] else "production"} if native and code else None,
            "name": user.get_full_name()}


def changes_back(attempt):
    end = attempt.previous.get("current_period_end")
    return bool(end and end > timezone.now().isoformat())


@api_view(["GET"])
@permission_classes([permissions.IsAuthenticated])
def overview(request):
    attempt = pending_checkout(request.user.pk)
    if attempt and attempt.gateway == "efi" and attempt.session_id:
        try:
            efi_checkout.refresh(attempt)
        except (GatewayUnavailable, ValidationError):
            pass  # A consulta é um extra: sem a Efí, a página ainda mostra o que está salvo.
    return Response(payload(request.user))


class CancelInput(serializers.Serializer):
    when = serializers.ChoiceField(choices=["end", "now"], default="end")
    reason = serializers.ChoiceField(choices=Cancellation.Reason.choices, default="", allow_blank=True)
    comment = serializers.CharField(max_length=500, default="", allow_blank=True)


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def cancel(request):
    serializer = CancelInput(data=request.data)
    serializer.is_valid(raise_exception=True)
    data, user = serializer.validated_data, request.user
    note = {"reason": data["reason"], "comment": data["comment"].strip()}
    sub = changes.subscription_of(user)
    if data["when"] == "now":
        _withdraw(request, note)
    elif managed(sub):
        cancel_subscription(user, request=request)
        Cancellation.objects.create(user=user, plan_name=sub.plan.name, **note)
    else:
        with transaction.atomic():
            lock_user(user.pk)
            sub = Subscription.objects.filter(user=user).select_related("plan").first()
            if not changes.in_paid_period(sub) or sub.gateway not in ("efi", "asaas"):
                raise BillingConflict("Não há assinatura paga para cancelar.")
            if sub.next_starts_at:
                raise BillingConflict("Seu próximo período já está pago. Você pode cancelar quando ele começar.")
            if not sub.cancel_at_period_end:
                sub.cancel_at_period_end, sub.next_plan, sub.next_cycle = True, None, ""
                sub.save()
                Cancellation.objects.create(user=user, plan_name=sub.plan.name, **note)
                log(request, actor=user, action="subscription.cancellation_scheduled", resource_type="subscription",
                    resource_id=sub.pk, after={"current_period_end": sub.current_period_end, "reason": note["reason"]})
    return Response(payload(user))


def _withdraw(request, note):
    user = request.user
    if not withdrawal(changes.subscription_of(user)):
        raise BillingConflict("O prazo de 7 dias para cancelar com reembolso terminou ou já houve um pedido para esta compra.")
    # Uma cobrança aberta poderia ser paga depois, com desconto sobre um valor devolvido.
    expire_checkout(user, request=request)
    with transaction.atomic():
        lock_user(user.pk)
        found = withdrawal(Subscription.objects.filter(user=user).select_related("plan").first())
        if not found:
            raise BillingConflict("Sua assinatura mudou. Atualize a página e confira antes de continuar.")
        attempt, sub = found[0], Subscription.objects.get(user=user)
        item = Cancellation.objects.create(user=user, plan_name=attempt.plan.name, checkout=attempt,
            amount_minor=attempt.amount_minor, refund_status="pending", **note)
        changes.undo(sub, attempt, "withdrawn")
        log(request, actor=user, action="subscription.withdrawn", resource_type="subscription", resource_id=sub.pk,
            after={"cancellation": item.pk, "amount_minor": attempt.amount_minor, "status": sub.status})
        from apps.notifications.models import Notification, NotificationCategory
        Notification.objects.bulk_create([Notification(user=admin, category=NotificationCategory.BILLING, title="Pedido de reembolso",
            body=f"Um aluno cancelou o plano {attempt.plan.name} dentro de 7 dias. Confira em Assinaturas.", link="/admin/assinaturas")
            for admin in get_user_model().objects.filter(is_active=True, is_staff=True, is_superuser=True)])


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def reactivate(request):
    with transaction.atomic():
        lock_user(request.user.pk)
        sub = Subscription.objects.filter(user=request.user).first()
        if not changes.in_paid_period(sub) or not sub.cancel_at_period_end or sub.gateway not in ("efi", "asaas"):
            raise BillingConflict("Não há cancelamento para desfazer.")
        sub.cancel_at_period_end = False
        sub.save(update_fields=["cancel_at_period_end", "updated_at"])
        Cancellation.objects.filter(user=request.user, checkout=None, undone_at=None).update(undone_at=timezone.now())
        log(request, actor=request.user, action="subscription.reactivated", resource_type="subscription", resource_id=sub.pk)
    return Response(payload(request.user))


@api_view(["POST", "DELETE"])
@permission_classes([permissions.IsAuthenticated])
def schedule(request):
    """Escolhe o plano do próximo período. Nada é cobrado aqui: o aluno paga ao renovar."""
    user = request.user
    plan, cycle = None, ""
    if request.method == "POST":
        plan = get_object_or_404(Plan, slug=str(request.data.get("plan", "")), is_active=True, status=Plan.Status.PUBLISHED)
        cycle = request.data.get("cycle")
        if cycle not in Subscription.Cycle.values or not changes.price_minor(plan, cycle):
            raise ValidationError({"detail": "Escolha um plano pago e um período disponível."})
    with transaction.atomic():
        lock_user(user.pk)
        sub = Subscription.objects.filter(user=user).first()
        if not changes.in_paid_period(sub) or sub.gateway != "efi" or sub.next_starts_at:
            raise BillingConflict("Não é possível agendar uma troca agora.")
        if plan and (plan.pk, cycle) == (sub.plan_id, sub.cycle):
            plan, cycle = None, ""
        sub.next_plan, sub.next_cycle = plan, cycle
        if plan:
            sub.cancel_at_period_end = False
        sub.save()
        log(request, actor=user, action="subscription.change_scheduled" if plan else "subscription.change_unscheduled",
            resource_type="subscription", resource_id=sub.pk, after={"plan": plan.slug, "cycle": cycle} if plan else {})
    return Response(payload(user))


class CardInput(serializers.Serializer):
    payment_token = serializers.RegexField(r"^[A-Za-z0-9_-]{20,128}$")
    brand = serializers.ChoiceField(choices=["visa", "mastercard", "amex", "elo"])
    last4 = serializers.RegexField(r"^\d{4}$")
    customer = CustomerInput()


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
@throttle_classes([PayThrottle])
def register_card(request):
    """Guarda o cartão sem cobrar. O banco só o confere na primeira compra."""
    config = current()
    if not available(config) or not efi_pix()["payee_code"]:
        raise GatewayUnavailable("O cadastro de cartão ainda não está disponível.")
    serializer = CardInput(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    save_card(request.user, config, data, {key: data["customer"][key] for key in ("name", "cpf", "phone")})
    return Response({"brand": data["brand"], "last4": data["last4"]}, status=201)
