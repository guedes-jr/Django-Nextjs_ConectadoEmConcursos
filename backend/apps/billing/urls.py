from django.urls import path
from . import account
from .referrals import claim, invitation, my_referrals
from .efi_native import checkout, pay, saved_card, tds_return
from .views import asaas_webhook, expire, plans, stripe_webhook, subscription, efi_notification, trial

urlpatterns = [
    path("billing/asaas/webhook/", asaas_webhook),
    path("billing/efi/notifications/", efi_notification),
    path("referrals/", my_referrals),
    path("referrals/claim/", claim),
    path("referrals/invite/<slug:code>/", invitation),
    path("plans/", plans),
    path("subscription/", subscription),
    path("billing/efi/3ds/", tds_return),
    path("subscription/checkout/", checkout),
    path("subscription/checkout/pay/", pay),
    path("subscription/checkout/card/", saved_card),
    path("subscription/trial/", trial),
    path("subscription/overview/", account.overview),
    path("subscription/cancel/", account.cancel),
    path("subscription/reactivate/", account.reactivate),
    path("subscription/change/", account.schedule),
    path("subscription/card/", account.register_card),
    path("subscription/checkout/expire/", expire),
    path("billing/stripe/webhook/", stripe_webhook),
]
