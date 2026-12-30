from django.urls import path
from .views import asaas_webhook, cancel, expire, plans, stripe_webhook, subscription, efi_notification, trial

urlpatterns = [
    path("billing/asaas/webhook/", asaas_webhook),
    path("billing/efi/notifications/", efi_notification),
    path("plans/", plans),
    path("subscription/", subscription),
    path("subscription/trial/", trial),
    path("subscription/cancel/", cancel),
    path("subscription/checkout/expire/", expire),
    path("billing/stripe/webhook/", stripe_webhook),
]
