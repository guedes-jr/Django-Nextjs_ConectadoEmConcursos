from rest_framework import serializers
from apps.billing.models import Plan, Subscription
from apps.billing.services import plan_capabilities


class PlanSerializer(serializers.ModelSerializer):
    prices = serializers.SerializerMethodField()
    class Meta:
        model = Plan
        fields = ["id", "slug", "name", "prices", "features", "capabilities", "trial_days"]
    capabilities = serializers.SerializerMethodField()
    def get_prices(self, plan):
        return {"mensal": plan.monthly_price, "semestral": plan.semiannual_price, "anual": plan.annual_price}

    def get_capabilities(self, plan):
        return plan_capabilities(plan)


class SubscriptionSerializer(serializers.ModelSerializer):
    plan = PlanSerializer(read_only=True)
    access_active = serializers.SerializerMethodField()
    activated_at = serializers.SerializerMethodField()

    asaas_pending = serializers.SerializerMethodField()
    on_trial = serializers.SerializerMethodField()
    trial_available = serializers.SerializerMethodField()

    can_renew = serializers.SerializerMethodField()
    next = serializers.SerializerMethodField()

    def get_next(self, sub):
        """Plano do próximo período. `starts_at` só vem quando ele já está pago."""
        from .changes import in_paid_period
        if not sub.next_plan_id or sub.gateway != "efi" or not in_paid_period(sub):
            return None
        return {"plan": sub.next_plan.slug, "name": sub.next_plan.name, "cycle": sub.next_cycle, "starts_at": sub.next_starts_at}

    def get_can_renew(self, sub):
        from .changes import renewable
        return renewable(sub)

    def get_on_trial(self, sub):
        from .trials import on_trial
        return on_trial(sub)

    def get_trial_available(self, sub):
        from .trials import trial_available
        return trial_available(sub.user, sub)

    def get_asaas_pending(self, sub):
        from .models import BillingCheckout
        return bool(sub.gateway == "asaas" and sub.current_period_end and BillingCheckout.objects.filter(
            user_id=sub.user_id, gateway="asaas", plan=sub.plan, renewal_for=sub.current_period_end,
            status__in=["open", "expired", "creating"]).exists())

    def get_access_active(self, sub):
        from django.utils import timezone
        return sub.status == "active" and (sub.current_period_end > timezone.now() if sub.current_period_end else sub.gateway == "local")

    def get_activated_at(self, sub):
        if sub.gateway == sub.Gateway.LOCAL:
            return (sub.trial_used_at or sub.updated_at) if sub.provider_status == "trialing" else sub.created_at
        paid_at = sub.events.filter(type="payment.succeeded").order_by("paid_at").values_list("paid_at", flat=True).first()
        return paid_at or (sub.created_at if sub.status == sub.Status.ACTIVE else None)

    class Meta:
        model = Subscription
        fields = ["id", "plan", "cycle", "status", "gateway", "provider_status", "current_period_end", "cancel_at_period_end", "access_active", "asaas_pending", "can_renew", "next", "on_trial", "trial_available", "created_at", "updated_at", "activated_at"]


class SubscribeSerializer(serializers.Serializer):
    plan = serializers.SlugField()
    cycle = serializers.ChoiceField(choices=Subscription.Cycle.choices)
