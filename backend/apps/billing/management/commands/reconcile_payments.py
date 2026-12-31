from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.billing import asaas, efi_checkout, stripe_gateway
from apps.billing.models import BillingCheckout, PaymentEvent, PixCharge, Subscription
from apps.billing.webhooks import process_event


def sync(kind, identifier):
    process_event({"id": f"poll:{kind}:{identifier}:{timezone.now().timestamp()}", "type": kind,
                   "created": int(timezone.now().timestamp()), "data": {"object": {"id": identifier}}})


def stripe_subscription(identifier):
    provider = stripe_gateway.request("GET", "subscriptions/" + stripe_gateway.stripe_id(identifier, "sub_"))
    invoice = provider.get("latest_invoice")
    if invoice:
        invoice = stripe_gateway.stripe_id(invoice, "in_")
        if not PaymentEvent.objects.filter(invoice_id=invoice, type__in=["payment.succeeded", "subscription.renewed"]).exists() and stripe_gateway.request("GET", "invoices/" + invoice).get("status") == "paid":
            sync("invoice.paid", invoice)
    sync("customer.subscription.updated", identifier)


def reconcile(attempt):
    if attempt.gateway == "asaas":
        return asaas.refresh(attempt)
    if attempt.gateway == "efi":
        return efi_checkout.refresh(attempt)
    session = stripe_gateway.request("GET", "checkout/sessions/" + stripe_gateway.stripe_id(attempt.session_id, "cs_"))
    if session.get("status") in ("complete", "expired"):
        sync("checkout.session.completed" if session["status"] == "complete" else "checkout.session.expired", attempt.session_id)
        if session.get("subscription"):
            stripe_subscription(session["subscription"])


class Command(BaseCommand):
    def handle(self, **options):
        pending = BillingCheckout.objects.filter(status__in=["creating", "open", "processing"])
        recurring = Subscription.objects.filter(gateway="stripe").exclude(provider_subscription_id="").exclude(
            provider_status__in=["canceled", "incomplete_expired"])
        from apps.billing.changes import promote
        for sub in Subscription.objects.filter(next_starts_at__lte=timezone.now(), status="active"):
            promote(sub)
        failures = 0
        for rows, action in [(pending, reconcile), (recurring, lambda sub: stripe_subscription(sub.provider_subscription_id))]:
            for row in rows.iterator():
                try:
                    action(row)
                except Exception as exc:
                    failures += 1
                    self.stderr.write(f"{row.gateway} {row.pk}: {type(exc).__name__}")
        from apps.billing import pix
        for charge in PixCharge.objects.filter(status="open").iterator():
            try:
                pix.refresh(charge)
            except Exception as exc:
                failures += 1
                self.stderr.write(f"pix {charge.gateway} {charge.pk}: {type(exc).__name__}")
        if failures:
            raise CommandError(f"{failures} consultas exigem revisão.")
