"""Troca de plano no modelo pré-pago: subir vale na hora, com desconto; o resto vale no próximo período."""
from datetime import timedelta

from django.utils import timezone
from django.utils.dateparse import parse_datetime

from .checkout import managed, price_minor
from .models import BillingCheckout, Subscription
from .stripe_gateway import BillingConflict
from .trials import on_trial

RENEWAL_WINDOW = timedelta(days=5)
MONTHS = {"mensal": 1, "semestral": 6, "anual": 12}
# Diferenças menores não compensam uma cobrança; a troca fica para o próximo período.
MINIMUM_MINOR = 500
SNAPSHOT = ("plan_id", "cycle", "checkout_id", "price_amount_minor", "period_value_minor", "cancel_at_period_end", "next_plan_id", "next_cycle")


def in_paid_period(sub):
    return bool(sub and not on_trial(sub) and sub.status == "active"
                and sub.current_period_end and sub.current_period_end > timezone.now())


def renewable(sub):
    return bool(sub and sub.gateway == "efi" and in_paid_period(sub) and not sub.next_starts_at
                and sub.current_period_end <= timezone.now() + RENEWAL_WINDOW)


def promote(sub):
    """Começa o período já pago de outro plano, quando chega a data dele."""
    if not (sub and sub.status == "active" and sub.next_starts_at and sub.next_starts_at <= timezone.now()):
        return sub
    amount = BillingCheckout.objects.filter(pk=sub.checkout_id).values_list("amount_minor", flat=True).first()
    Subscription.objects.filter(pk=sub.pk, next_starts_at=sub.next_starts_at).update(
        plan_id=sub.next_plan_id, cycle=sub.next_cycle, price_amount_minor=amount, period_value_minor=amount,
        period_start=sub.next_starts_at, next_plan=None, next_cycle="", next_starts_at=None, updated_at=timezone.now())
    sub.refresh_from_db()
    return sub


def subscription_of(user):
    return promote(Subscription.objects.filter(user=user).select_related("plan", "next_plan").first())


def credit(sub):
    """Parte não usada do que já foi pago, em dias inteiros para o valor não mudar durante o pagamento."""
    if sub.period_value_minor is None or not sub.period_start:
        return None
    end, today = timezone.localdate(sub.current_period_end), timezone.localdate()
    total = (end - timezone.localdate(sub.period_start)).days
    return sub.period_value_minor * max(0, min((end - today).days, total)) // total if total > 0 else 0


def is_upgrade(sub, plan, cycle):
    return bool(plan.monthly_price > sub.plan.monthly_price
                or (plan.pk == sub.plan_id and MONTHS[cycle] > MONTHS[sub.cycle]))


def quote(sub, plan, cycle):
    """O que esta compra faz e quanto custa agora."""
    full = price_minor(plan, cycle)
    if managed(sub):
        raise BillingConflict("A assinatura atual é gerenciada pelo provedor. Cancele a renovação antes de trocar.")
    if not in_paid_period(sub):
        return {"kind": "new", "full": full, "credit": 0, "amount": full}
    if sub.gateway != "efi":
        raise BillingConflict("Seu período pago ainda está vigente. Para trocar, aguarde o término.")
    if sub.next_starts_at:
        raise BillingConflict("Seu próximo período já está pago. Uma nova troca fica disponível quando ele começar.")
    following = (sub.next_plan_id or sub.plan_id, sub.next_cycle or sub.cycle)
    upgrade = is_upgrade(sub, plan, cycle)
    if renewable(sub) and (following == (plan.pk, cycle) or not upgrade):
        return {"kind": "renewal", "full": full, "credit": 0, "amount": full}
    if not upgrade:
        raise BillingConflict("Seu período pago ainda está vigente. Você pode renovar nos últimos cinco dias ou agendar uma troca em Minha assinatura.")
    discount = credit(sub)
    if discount is None or full - discount < MINIMUM_MINOR:
        raise BillingConflict("Esta troca só pode ser feita no fim do período. Agende em Minha assinatura.")
    return {"kind": "upgrade", "full": full, "credit": discount, "amount": full - discount}


def snapshot(sub):
    return {**{field: getattr(sub, field) for field in SNAPSHOT},
            "current_period_end": sub.current_period_end.isoformat(),
            "period_start": sub.period_start.isoformat() if sub.period_start else None}


def undo(sub, attempt, state):
    """Desfaz o que esta compra trouxe. Volta ao período anterior, se ele ainda valer."""
    before = attempt.previous
    end = parse_datetime(before.get("current_period_end") or "")
    if before.get("plan_id") and end and end > timezone.now():
        for field in SNAPSHOT:
            setattr(sub, field, before[field])
        sub.period_start = parse_datetime(before["period_start"]) if before["period_start"] else None
        sub.status, sub.provider_status, sub.current_period_end = "active", "paid", end
    elif attempt.renewal_for and attempt.renewal_for > timezone.now():
        sub.status, sub.provider_status, sub.current_period_end = "active", state, attempt.renewal_for
    else:
        sub.status, sub.provider_status = "canceled", state
        sub.next_plan, sub.next_cycle = None, ""
    sub.next_starts_at = None
    sub.save()
