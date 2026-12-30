from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.backoffice.audit import audited_command
from apps.notifications.reminders import send_reminders


class Command(BaseCommand):
    help = "Envia aos celulares os lembretes de revisão e de prazo de inscrição."

    @audited_command("send_push_reminders")
    def handle(self, *args, **options):
        if not settings.WEBPUSH_PRIVATE_KEY:
            self.stdout.write("Avisos no celular desligados: WEBPUSH_PRIVATE_KEY não configurada.")
            return
        result = send_reminders()
        self.stdout.write(f"{result['users']} aluno(s) com avisos ativos, {result['sent']} enviado(s), {result['failed']} falha(s).")
        if result["failed"] and not result["sent"]:
            raise CommandError("Nenhum aviso foi entregue.")
