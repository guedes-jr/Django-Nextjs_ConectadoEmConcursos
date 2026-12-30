"""Indicação de amigos: quem convida e quem chega ganham dias de um plano pago."""
import secrets
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.db.models import Count, Q
from django.db.models.functions import TruncDate
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, serializers
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.backoffice.audit import log
from apps.backoffice.permissions import Administrator
from .checkout import lock_user, managed, pending_checkout
from .models import Plan, Referral, ReferralCode, ReferralProgram, Subscription
from .trials import TRIALING

# Só conta nova aceita convite: evita trocar convites entre alunos antigos.
CLAIM_WINDOW = timedelta(hours=24)
ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"


def program():
    rules = ReferralProgram.objects.select_related("plan").filter(pk=1).first() or ReferralProgram(pk=1)
    if rules.plan is None:
        rules.plan = Plan.objects.filter(slug="padrao").first()
    return rules


def is_open(rules):
    return bool(rules.enabled and rules.plan and rules.plan.is_active)


def code_for(user):
    for _ in range(5):
        found = ReferralCode.objects.filter(user=user).first()
        if found:
            return found.code
        try:
            with transaction.atomic():
                return ReferralCode.objects.create(user=user, code="".join(secrets.choice(ALPHABET) for _ in range(8))).code
        except IntegrityError:  # Código repetido ou criado por outra aba.
            continue
    raise RuntimeError("Não foi possível gerar o código de convite.")


def grant_days(user, plan, days):
    """Soma dias de acesso. Devolve False quando agora não dá; a próxima verificação tenta de novo."""
    now = timezone.now()
    sub = Subscription.objects.filter(user=user).select_related("plan").first()
    if managed(sub) or pending_checkout(user.pk):
        return False  # Mudar o período agora quebraria a renovação em andamento.
    has_plan = bool(sub and sub.status == "active" and sub.plan.monthly_price)
    if has_plan and sub.current_period_end is None:
        return False  # Já tem acesso sem prazo.
    if has_plan and sub.current_period_end > now:
        sub.current_period_end += timedelta(days=days)
        sub.save(update_fields=["current_period_end", "updated_at"])
        return True
    # Mesmo tratamento do teste grátis: termina sozinho e nunca impede uma compra.
    Subscription.objects.update_or_create(user=user, defaults={
        "plan": plan, "cycle": "mensal", "status": "active", "gateway": "local", "checkout_id": "",
        "provider_subscription_id": "", "provider_status": TRIALING, "provider_price_id": "",
        "price_amount_minor": 0, "currency": "brl", "cancel_at_period_end": False,
        "current_period_end": now + timedelta(days=days),
    })
    return True


def _progress(user):
    from apps.questions.models import UserAnswer
    return UserAnswer.objects.filter(user=user).aggregate(
        questions=Count("question", distinct=True), days=Count(TruncDate("created_at"), distinct=True))


def _reward(referral, side, rules):
    user = getattr(referral, side)
    field = f"{side}_rewarded_at"
    if getattr(referral, field) or not user.is_active:
        return
    now = timezone.now()
    if side == "referrer" and Referral.objects.filter(
            referrer=user, referrer_rewarded_at__gt=now - timedelta(days=30)).count() >= rules.monthly_limit:
        return
    if grant_days(user, rules.plan, rules.reward_days):
        setattr(referral, field, now)
        referral.save(update_fields=[field])
        log(actor=user, action="referral.rewarded", resource_type="referral", resource_id=referral.pk,
            after={"side": side, "days": rules.reward_days, "plan": rules.plan.slug})


def settle(user):
    """Confere os convites de que o aluno participa e entrega o que já foi conquistado."""
    waiting = Referral.objects.filter(
        Q(referred=user) & (Q(qualified_at=None) | Q(referred_rewarded_at=None) | Q(referrer_rewarded_at=None))
        | Q(referrer=user, referrer_rewarded_at=None, qualified_at__isnull=False))
    pairs = list(waiting.values_list("pk", "referrer_id", "referred_id"))
    if not pairs:
        return
    rules = program()
    if not is_open(rules):
        return
    for pk, *people in pairs:
        with transaction.atomic():
            for person in sorted(people):
                lock_user(person)
            referral = Referral.objects.select_related("referrer", "referred").select_for_update(of=("self",)).get(pk=pk)
            if not referral.qualified_at:
                done = _progress(referral.referred)
                if done["questions"] < rules.questions_required or done["days"] < rules.days_required:
                    continue
                referral.qualified_at = timezone.now()
                referral.save(update_fields=["qualified_at"])
            _reward(referral, "referred", rules)
            _reward(referral, "referrer", rules)


def _terms(rules):
    return {"enabled": is_open(rules), "plan": rules.plan.name if rules.plan else "", "days": rules.reward_days,
            "questions_required": rules.questions_required, "days_required": rules.days_required}


def _masked(user):
    name = user.get_username()
    return name[:3] + "•••"


@api_view(["GET"])
@permission_classes([permissions.IsAuthenticated])
def my_referrals(request):
    rules = program()
    if not is_open(rules):
        return Response({"enabled": False})
    settle(request.user)
    items = Referral.objects.filter(referrer=request.user).select_related("referred")
    return Response({**_terms(rules), "code": code_for(request.user), "monthly_limit": rules.monthly_limit,
        "rewarded": items.filter(referrer_rewarded_at__isnull=False).count(),
        "invited": [{"name": _masked(item.referred), "created_at": item.created_at,
                     "status": "rewarded" if item.referrer_rewarded_at else "qualified" if item.qualified_at else "studying"} for item in items[:50]]})


@api_view(["GET"])
@authentication_classes([])
@permission_classes([permissions.AllowAny])
def invitation(request, code):
    get_object_or_404(ReferralCode, code=code, user__is_active=True)
    return Response(_terms(program()))


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def claim(request):
    owner = ReferralCode.objects.filter(code=str(request.data.get("code", ""))[:12], user__is_active=True).first()
    if (not owner or owner.user_id == request.user.pk or not is_open(program())
            or request.user.date_joined < timezone.now() - CLAIM_WINDOW):
        return Response({"accepted": False})
    referral, created = Referral.objects.get_or_create(referred=request.user, defaults={"referrer_id": owner.user_id})
    if created:
        log(request, action="referral.accepted", resource_type="referral", resource_id=referral.pk)
    return Response({"accepted": created})


class ProgramSerializer(serializers.ModelSerializer):
    plan = serializers.SlugRelatedField(slug_field="slug", queryset=Plan.objects.filter(monthly_price__gt=0))
    reward_days = serializers.IntegerField(min_value=1, max_value=90)
    questions_required = serializers.IntegerField(min_value=1, max_value=500)
    days_required = serializers.IntegerField(min_value=1, max_value=30)
    monthly_limit = serializers.IntegerField(min_value=1, max_value=100)

    class Meta:
        model = ReferralProgram
        fields = ["enabled", "plan", "reward_days", "questions_required", "days_required", "monthly_limit"]


@api_view(["GET", "PUT"])
@permission_classes([Administrator])
def program_settings(request):
    rules = program()
    if request.method == "PUT":
        before = ProgramSerializer(rules).data
        serializer = ProgramSerializer(rules, data=request.data)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data["enabled"] and not serializer.validated_data["plan"].is_active:
            raise ValidationError({"plan": "Escolha um plano ativo."})
        rules = serializer.save()
        log(request, action="settings.referral_updated", resource_type="referral_program", resource_id=1,
            before=before, after=ProgramSerializer(rules).data)
    totals = Referral.objects.aggregate(invited=Count("id"), qualified=Count("qualified_at"), rewarded=Count("referrer_rewarded_at"))
    return Response({**ProgramSerializer(rules).data, "totals": totals,
                     "plans": list(Plan.objects.filter(monthly_price__gt=0, is_active=True).values("slug", "name"))})
