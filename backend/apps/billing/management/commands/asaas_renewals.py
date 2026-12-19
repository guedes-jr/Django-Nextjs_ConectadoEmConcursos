from datetime import timedelta

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.billing.asaas import select_plan
from apps.billing.configuration import current
from apps.billing.models import BillingCheckout, Subscription


class Command(BaseCommand):
    def handle(self, **options):
        config = current()
        if not config["enabled"] or config["gateway"] != "asaas":
            return
        failures = 0
        due = Subscription.objects.filter(gateway="asaas", status="active", user__is_active=True,
            cancel_at_period_end=False, plan__is_active=True, plan__status="published",
            current_period_end__gt=timezone.now(), current_period_end__date__lte=timezone.localdate()+timedelta(days=3))
        for sub in due.select_related("plan", "user").iterator():
            if BillingCheckout.objects.filter(user=sub.user, gateway="asaas", renewal_for=sub.current_period_end).exists():
                continue
            try:
                amount = int(getattr(sub.plan, {"mensal": "monthly_price", "anual": "annual_price",
                    "semestral": "semiannual_price"}[sub.cycle]) * 100)
                if amount > 0:
                    select_plan(sub.user, sub.plan, sub.cycle, amount, renewal=sub.current_period_end)
            except Exception as exc:
                failures += 1
                self.stderr.write(f"Assinatura {sub.pk}: {type(exc).__name__}")
        if failures:
            raise CommandError(f"{failures} renovações exigem revisão.")
