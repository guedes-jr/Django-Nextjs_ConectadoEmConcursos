import uuid

from django.conf import settings
from django.db import models


class Plan(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Rascunho"
        PUBLISHED = "published", "Publicado"
        ARCHIVED = "archived", "Arquivado"

    slug = models.SlugField(unique=True)
    name = models.CharField(max_length=80)
    monthly_price = models.DecimalField(max_digits=8, decimal_places=2, default=0)
    semiannual_price = models.DecimalField(max_digits=8, decimal_places=2, default=0)
    annual_price = models.DecimalField(max_digits=8, decimal_places=2, default=0)
    features = models.JSONField(default=list)
    description = models.CharField(max_length=240, blank=True, default="")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PUBLISHED)
    is_highlighted = models.BooleanField(default=False)
    trial_days = models.PositiveSmallIntegerField(default=0)
    # Limites aplicados pelo sistema. Vazio (null) significa sem limite; os
    # padrões são os do plano gratuito. `features` é só o texto exibido.
    questions_daily = models.PositiveIntegerField(null=True, blank=True, default=20)
    chat_daily = models.PositiveIntegerField(default=5)
    flashcards_max = models.PositiveIntegerField(null=True, blank=True, default=20)
    notebooks_max = models.PositiveIntegerField(null=True, blank=True, default=2)
    ai_provider = models.BooleanField(default=False)
    advanced_tools = models.BooleanField(default=False)
    full_exam = models.BooleanField(default=False)
    syllabus_progress = models.BooleanField(default=False)
    essays_monthly = models.PositiveIntegerField(default=0)  # Correções de discursivas por IA.
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "id"]


class Subscription(models.Model):
    class Gateway(models.TextChoices):
        LOCAL = "local", "Local"
        STRIPE = "stripe", "Stripe"
        EFI = "efi", "Efí"
        ASAAS = "asaas", "Asaas"
    class Cycle(models.TextChoices):
        MONTHLY = "mensal", "Mensal"
        SEMIANNUAL = "semestral", "Semestral"
        ANNUAL = "anual", "Anual"

    class Status(models.TextChoices):
        ACTIVE = "active", "Ativa"
        PENDING = "pending_payment", "Pagamento pendente"
        CANCELED = "canceled", "Cancelada"

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="subscription")
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT)
    cycle = models.CharField(max_length=10, choices=Cycle.choices, default=Cycle.MONTHLY)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    gateway = models.CharField(max_length=20, choices=Gateway.choices, default=Gateway.LOCAL)
    checkout_id = models.CharField(max_length=255, blank=True, default="")
    provider_subscription_id = models.CharField(max_length=255, blank=True, default="")
    current_period_end = models.DateTimeField(null=True, blank=True)
    provider_status = models.CharField(max_length=32, blank=True, default="")
    provider_price_id = models.CharField(max_length=255, blank=True, default="")
    price_amount_minor = models.PositiveBigIntegerField(null=True, blank=True)
    currency = models.CharField(max_length=3, default="brl")
    cancel_at_period_end = models.BooleanField(default=False)
    # Permanece após o fim do teste e após uma compra: cada aluno testa uma vez.
    trial_used_at = models.DateTimeField(null=True, blank=True)
    # Início e valor do período pago: base do desconto ao subir de plano.
    period_start = models.DateTimeField(null=True, blank=True)
    period_value_minor = models.PositiveBigIntegerField(null=True, blank=True)
    # Troca para o próximo período. `next_starts_at` só existe quando ele já foi pago.
    next_plan = models.ForeignKey(Plan, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    next_cycle = models.CharField(max_length=10, blank=True, default="", choices=Cycle.choices)
    next_starts_at = models.DateTimeField(null=True, blank=True)


class PaymentEvent(models.Model):
    class Type(models.TextChoices):
        SUCCEEDED = "payment.succeeded", "Pagamento confirmado"
        FAILED = "payment.failed", "Pagamento recusado"
        CANCELED = "subscription.canceled", "Assinatura cancelada"
        RENEWED = "subscription.renewed", "Subscricao renovada"

    event_id = models.CharField(max_length=255, unique=True)
    type = models.CharField(max_length=40, choices=Type.choices)
    subscription = models.ForeignKey(
        Subscription, null=True, blank=True, on_delete=models.SET_NULL, related_name="events"
    )
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    invoice_id = models.CharField(max_length=255, blank=True, default="", db_index=True)
    amount_minor = models.PositiveBigIntegerField(null=True, blank=True)
    currency = models.CharField(max_length=3, blank=True, default="")
    plan_slug = models.SlugField(blank=True, default="")
    plan_name = models.CharField(max_length=80, blank=True, default="")
    billing_cycle = models.CharField(max_length=10, blank=True, default="", choices=Subscription.Cycle.choices)
    paid_at = models.DateTimeField(null=True, blank=True)
    period_start = models.DateTimeField(null=True, blank=True)
    period_end = models.DateTimeField(null=True, blank=True)
    provider_created_at = models.DateTimeField(null=True, blank=True)
    payload = models.JSONField(default=dict)
    processed = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["type", "processed", "paid_at"], name="billing_paid_report_idx")]
        constraints = [
            models.UniqueConstraint(
                fields=["invoice_id"],
                condition=models.Q(type__in=["payment.succeeded", "subscription.renewed"]) & ~models.Q(invoice_id=""),
                name="one_paid_receipt_per_invoice",
            )
        ]


class BillingCheckout(models.Model):
    class Status(models.TextChoices):
        CREATING = "creating", "Preparando checkout"
        OPEN = "open", "Aguardando pagamento"
        PROCESSING = "processing", "Aguardando confirmação"
        COMPLETE = "complete", "Concluído"
        EXPIRED = "expired", "Expirado"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="billing_checkouts")
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT)
    cycle = models.CharField(max_length=10, choices=Subscription.Cycle.choices)
    amount_minor = models.PositiveBigIntegerField()
    currency = models.CharField(max_length=3, default="brl")
    gateway = models.CharField(max_length=20, choices=Subscription.Gateway.choices, default="stripe")
    sandbox = models.BooleanField(default=False)
    price_id = models.CharField(max_length=255)
    session_id = models.CharField(max_length=255, blank=True, default="", db_index=True)
    checkout_url = models.URLField(max_length=2048, blank=True, default="")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.CREATING)
    renewal_for = models.DateTimeField(null=True, blank=True)
    kind = models.CharField(max_length=8, default="new", choices=[("new", "Compra"), ("renewal", "Renovação"), ("upgrade", "Troca imediata")])
    credit_minor = models.PositiveBigIntegerField(default=0)
    # Assinatura antes desta compra, para desfazer um reembolso.
    previous = models.JSONField(default=dict, blank=True)
    # Pagamento na própria página: forma escolhida e o que o aluno precisa para pagar (código Pix, boleto).
    method = models.CharField(max_length=8, blank=True, default="", choices=[("pix", "Pix"), ("boleto", "Boleto"), ("card", "Cartão")])
    details = models.JSONField(default=dict, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["user"], condition=models.Q(status__in=["creating", "open", "processing"]),
                name="one_open_checkout_per_user",
            )
        ]


class StripeWebhookEvent(models.Model):
    event_id = models.CharField(max_length=255, unique=True)
    event_type = models.CharField(max_length=128)
    object_id = models.CharField(max_length=255)
    processed_at = models.DateTimeField(auto_now_add=True)
    outcome = models.CharField(max_length=32)


class PaymentConfiguration(models.Model):
    """Singleton, restricted to superusers; secrets encrypted at rest."""
    id = models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False)
    gateway = models.CharField(max_length=20, choices=[("efi", "Efí"), ("stripe", "Stripe"), ("asaas", "Asaas")], default="efi")
    enabled = models.BooleanField(default=False)
    sandbox = models.BooleanField(default=True)
    client_id_encrypted = models.TextField(blank=True)
    client_secret_encrypted = models.TextField(blank=True)
    notification_url = models.URLField(max_length=600, blank=True)
    # API Pix da Efí: certificado e chave privada em um único PEM.
    efi_certificate_encrypted = models.TextField(blank=True)
    efi_pix_key = models.CharField(max_length=77, blank=True)
    # Identificador de conta: público, usado pelo navegador para tokenizar o cartão.
    efi_payee_code = models.CharField(max_length=64, blank=True)
    # Em branco, Asaas e Stripe usam as variáveis de ambiente.
    asaas_api_key_encrypted = models.TextField(blank=True)
    asaas_webhook_token_encrypted = models.TextField(blank=True)
    asaas_sandbox = models.BooleanField(default=False)
    asaas_pix_key = models.CharField(max_length=77, blank=True)
    stripe_secret_key_encrypted = models.TextField(blank=True)
    stripe_webhook_secret_encrypted = models.TextField(blank=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)


class Cancellation(models.Model):
    """Pedido de cancelamento do aluno. Com `checkout`, é uma desistência com reembolso."""
    class Reason(models.TextChoices):
        PRICE = "price", "Preço"
        UNUSED = "unused", "Não estou usando"
        CONTENT = "content", "Falta conteúdo para o meu concurso"
        PROBLEMS = "problems", "Tive problemas no site"
        PASSED = "passed", "Já fiz a prova ou fui aprovado"
        OTHER = "other", "Outro motivo"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="cancellations")
    plan_name = models.CharField(max_length=80)
    reason = models.CharField(max_length=12, blank=True, default="", choices=Reason.choices)
    comment = models.CharField(max_length=500, blank=True, default="")
    checkout = models.ForeignKey(BillingCheckout, null=True, blank=True, on_delete=models.CASCADE, related_name="cancellations")
    amount_minor = models.PositiveBigIntegerField(null=True, blank=True)
    refund_status = models.CharField(max_length=8, blank=True, default="", choices=[
        ("pending", "Aguardando aprovação"), ("sent", "Enviado à Efí"), ("done", "Devolvido")])
    undone_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolved_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["checkout"], condition=models.Q(checkout__isnull=False), name="one_refund_per_checkout")]


class SavedCard(models.Model):
    """Cartão para os próximos pagamentos. Número, validade e CVV nunca chegam ao servidor."""
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="saved_card")
    brand = models.CharField(max_length=12)
    last4 = models.CharField(max_length=4)
    # Conta e ambiente em que o token vale; ao trocar de conta, ele deixa de servir.
    account = models.CharField(max_length=64)
    # Token da Efí e dados do pagador, criptografados.
    vault_encrypted = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    last_used_at = models.DateTimeField(null=True, blank=True)


class ReferralProgram(models.Model):
    """Regras da indicação, editadas no painel. Registro único; começa desligado."""
    id = models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False)
    enabled = models.BooleanField(default=False)
    plan = models.ForeignKey(Plan, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    reward_days = models.PositiveSmallIntegerField(default=7)
    # O convidado precisa estudar de verdade antes de alguém ganhar.
    questions_required = models.PositiveSmallIntegerField(default=10)
    days_required = models.PositiveSmallIntegerField(default=2)
    monthly_limit = models.PositiveSmallIntegerField(default=10)
    updated_at = models.DateTimeField(auto_now=True)


class ReferralCode(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="referral_code")
    code = models.CharField(max_length=12, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)


class Referral(models.Model):
    referrer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="referrals")
    referred = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="referral")
    created_at = models.DateTimeField(auto_now_add=True)
    qualified_at = models.DateTimeField(null=True, blank=True)
    referrer_rewarded_at = models.DateTimeField(null=True, blank=True)
    referred_rewarded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [models.CheckConstraint(condition=~models.Q(referrer=models.F("referred")), name="referral_not_self")]


class PixCharge(models.Model):
    """Pix avulso gerado pela equipe. Não libera plano nem entra nas vendas."""
    class Status(models.TextChoices):
        CREATING = "creating", "Gerando"
        OPEN = "open", "Aguardando pagamento"
        PAID = "paid", "Pago"
        REFUNDED = "refunded", "Devolvido"
        EXPIRED = "expired", "Vencido"
        CANCELED = "canceled", "Cancelado"
        FAILED = "failed", "Não gerado"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    gateway = models.CharField(max_length=20, choices=[("efi", "Efí"), ("asaas", "Asaas"), ("stripe", "Stripe")])
    sandbox = models.BooleanField(default=False)
    account = models.CharField(max_length=64)
    amount_minor = models.PositiveIntegerField()
    description = models.CharField(max_length=60)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.CREATING, db_index=True)
    provider_id = models.CharField(max_length=255, blank=True, default="", db_index=True)
    code = models.TextField(blank=True, default="")
    expires_at = models.DateTimeField()
    paid_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
