"""Playwright-owned server with a disposable database and synthetic fixtures."""
import os
from pathlib import Path
import sys
import signal
import tempfile

backend = Path(__file__).resolve().parents[2] / "backend"
sys.path.insert(0, str(backend))
os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings.ci"

signal.signal(signal.SIGTERM, lambda signum, frame: sys.exit(0))

with tempfile.TemporaryDirectory(prefix="conectado-e2e-") as temporary:
    os.environ["E2E_TMP_DIR"] = temporary
    import base64
    from cryptography.hazmat.primitives.asymmetric import ec
    # Disposable key: enables the push settings without contacting any push service.
    os.environ["WEBPUSH_PRIVATE_KEY"] = base64.urlsafe_b64encode(
        ec.generate_private_key(ec.SECP256R1()).private_numbers().private_value.to_bytes(32, "big")).rstrip(b"=").decode()
    import django
    django.setup()
    from django.core.management import call_command
    from django.contrib.auth import get_user_model
    from django.contrib.auth.models import Group
    from django.utils import timezone
    from allauth.account.models import EmailAddress
    from apps.billing.models import PaymentEvent, Plan, Subscription
    from apps.questions.models import Question

    call_command("migrate", verbosity=0, interactive=False)
    for name, staff, superuser in [("student", False, False), ("subscriber", False, False), ("limited", True, False), ("admin", True, True), ("payer", False, False)]:
        user = get_user_model().objects.create_user(name, email=f"{name}@example.test", password="E2e-only!Password-482", is_staff=staff, is_superuser=superuser)
        EmailAddress.objects.create(user=user, email=user.email, verified=True, primary=True)
        if staff:
            user.groups.add(Group.objects.get(name="Administrador"))
    # New accounts start on the free plan; full-exam simulations need a paid one.
    Subscription.objects.filter(user__username="subscriber").update(plan=Plan.objects.get(slug="padrao"))
    PaymentEvent.objects.create(event_id="evt_synthetic", invoice_id="in_synthetic", type="payment.succeeded",
                                amount_minor=12345, currency="brl", paid_at=timezone.now(),
                                plan_slug="padrao", plan_name="Padrão E2E", billing_cycle="mensal")
    question = Question.objects.create(discipline="Português", banca="FGV", year=2026,
                            statement="Concordância verbal: qual alternativa está correta?",
                            options=["Os candidatos estudam.", "Os candidatos estuda."], correct_answer=0,
                            explanation="O verbo concorda com o sujeito no plural.", status="approved")
    from apps.questions.models import Topic, TopicSuggestion
    TopicSuggestion.objects.create(question=question, topic=Topic.objects.create(discipline="Português", name="Concordância verbal"), model="synthetic")
    from apps.concursos.models import Concurso, NewsArticle
    Concurso.objects.create(source="manual", external_id="edital-e2e", title="Tribunal do Edital E2E", editorial_status="published")
    NewsArticle.objects.create(source="e2e", external_id="news", origin="imported", slug="noticia-automatica",
                               title="Notícia automática de concurso", category="Prazos", body="Atualização da fonte.",
                               source_url="https://example.test/noticia", editorial_status="published", is_published=True)
    # Synthetic grader: the essay flow runs without contacting any AI provider.
    import json
    from decimal import Decimal
    from apps.workspace import ai_balance, essays
    ai_balance.fetch_remaining = lambda: Decimal("1.50")
    essays.configured = lambda: True
    essays.ask_model = lambda messages: (json.dumps({
        "criterios": {"tema": {"nota": 20, "comentario": "O texto atende ao tema."}, "conteudo": {"nota": 18, "comentario": "Faltam dados que sustentem os argumentos."},
                      "organizacao": {"nota": 17, "comentario": "Boa divisão em parágrafos."}, "norma": {"nota": 10, "comentario": "Há desvios de concordância."}},
        "resumo": "Bom começo, com argumentos a desenvolver.", "pontos_fortes": ["Tema bem delimitado"],
        "melhorias": [{"trecho": "Os ônibus está lotado", "problema": "O verbo deve concordar com o sujeito no plural.", "sugestao": "Os ônibus estão lotados"}]}), "synthetic")
    # Synthetic Asaas: the QR Code is created and the payment confirmed on the first check.
    from apps.billing import asaas
    asaas.call = lambda config, method, path, **kwargs: (
        {"id": "synthetic-qr", "payload": "00020101021226830014BR.GOV.BCB.PIX2561qrcodespix.example.test/v2/41e0badf5204000053039865802BR6304E62B"} if method == "POST"
        else {"data": [{"pixQrCodeId": "synthetic-qr", "status": "RECEIVED", "value": 1249.90}]})
    # Synthetic Efí: Pix is confirmed on the fourth lookup; cards are approved at once, except the refused token.
    from apps.billing import efi_gateway
    charges = {}

    def efi(method, path, *, data=None, attempt=None):
        if path.endswith("/refund"):
            charges[path.split("/")[2]]["status"] = "refunded"
            return "Reembolso em processamento"
        if method == "POST":
            number = 5000 + len(charges)
            charge = {"charge_id": number, "total": data["items"][0]["value"], "status": "waiting", "looks": 0}
            if path == "charge/card":
                refused = data["payment_token"].startswith("dead")
                charge |= {"status": "unpaid", "refusal": {"reason": "Cartão sem limite."}} if refused else {"status": "approved"}
            else:
                charge |= {"pix": {"qrcode": "00020101021226830014BR.GOV.BCB.PIX2561qrcodespix.example.test/v2/41e0badf5204000053039865802BR6304E62B"},
                           "barcode": "00000.00000 00000.000000 00000.000000 0 00000000000000", "pdf": {"charge": "https://download.sejaefi.com.br/a.pdf"}}
            charges[str(number)] = {**charge, "custom_id": data["metadata"]["custom_id"]}
            return charge
        charge = charges[path.split("/")[1]]
        if method == "PUT":
            charge["status"] = "canceled"
        return charge
    efi_gateway.request = efi
    try:
        call_command("runserver", "127.0.0.1:8100", use_reloader=False, verbosity=0)
    finally:
        from django.db import connections
        connections.close_all()
