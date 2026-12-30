from django.core.management.base import BaseCommand, CommandError

from apps.workspace import ai_balance


class Command(BaseCommand):
    help = "Confere o saldo do OpenRouter usado nas discursivas."

    def handle(self, **options):
        if not ai_balance.needs_balance():
            self.stdout.write("Discursivas desligadas ou em modelo gratuito: nada a verificar.")
            return
        try:
            row = ai_balance.check()
        except ai_balance.BalanceUnavailable:
            raise CommandError("O OpenRouter não informou o saldo. A situação anterior foi mantida.") from None
        value = "" if row.remaining is None else f": US$ {row.remaining:.2f}"
        self.stdout.write(f"{row.get_state_display()}{value}")
