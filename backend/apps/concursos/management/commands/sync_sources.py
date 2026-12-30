"""Sincroniza concursos e notícias a partir das fontes externas configuradas.

Uso:
    python manage.py sync_sources
    python manage.py sync_sources --source pci --no-news
    python manage.py sync_sources --dry-run --no-concursos

O comando é idempotente: itens já gravados (chave única source + external_id) só
são atualizados quando algo mudou, e o que foi despublicado no admin continua
fora do ar. Uma fonte com falha não impede as demais, mas o comando termina em erro.
"""

import hashlib

from apps.backoffice.audit import audited_command, log as audit_log
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Q
from django.utils.text import slugify

from apps.concursos.models import Concurso, NewsArticle
from apps.concursos.sources import build_adapters
from apps.concursos.sources.base import SourceError

TRUNC = {
    "title": 300,
    "organization": 255,
    "headline": 160,
    "state": 2,
    "region": 40,
    "category": 64,
}


def _cut(value: str, key: str) -> str:
    text = (value or "").strip()
    return text[: TRUNC[key]]


def _free_slug(base_slug: str, exclude_pk: int | None = None) -> str:
    candidate = base_slug[:240]
    if not NewsArticle.objects.filter(slug=candidate).exclude(pk=exclude_pk).exists():
        return candidate
    digest = hashlib.sha1(candidate.encode("utf-8")).hexdigest()[:8]
    return f"{candidate[:230]}-{digest}"


def _same(record, values: dict) -> bool:
    return all(getattr(record, name) == value for name, value in values.items())


class Command(BaseCommand):
    help = "Busca concursos e notícias nas fontes configuradas e atualiza o banco."

    def add_arguments(self, parser):
        parser.add_argument("--source", action="append", dest="sources", default=None,
                            help="Nome da fonte a executar (pci, google-news, rss, community). Repetível.")
        parser.add_argument("--no-concursos", action="store_true", help="Não sincronizar concursos.")
        parser.add_argument("--no-news", action="store_true", help="Não sincronizar notícias.")
        parser.add_argument("--dry-run", action="store_true", help="Não gravar, apenas reportar.")

    @audited_command("sync_sources")
    def handle(self, *args, **options):
        enabled = options.get("sources")
        skip_concursos = options["no_concursos"]
        skip_news = options["no_news"]
        dry_run = options["dry_run"]

        adapters = build_adapters(enabled)
        if not adapters:
            self.stderr.write("Nenhuma fonte ativa para sincronizar.")
            return

        summary = {"created": 0, "updated": 0, "unchanged": 0, "failed": 0, "concursos": 0, "news": 0}
        offline = []
        for adapter in adapters:
            steps = [] if skip_concursos else [("concursos", "concursos", adapter.fetch_concursos, self.sync_concursos)]
            if not skip_news:
                steps.append(("news", "notícias", adapter.fetch_news, self.sync_news))
            for key, label, fetch, sync in steps:
                try:
                    items = fetch()
                except SourceError as exc:
                    offline.append(adapter.label)
                    self.stderr.write(f"{adapter.label}: {exc}.")
                    continue
                if not items:
                    continue
                result = sync(adapter, items, dry_run)
                summary[key] += len(items)
                for name, value in result.items():
                    summary[name] += value
                self.stdout.write(
                    f"{adapter.label}: {len(items)} {label} -> {result['created']} novos, "
                    f"{result['updated']} atualizados, {result['unchanged']} sem mudança"
                    + (f", falhas: {result['failed']}" if result["failed"] else "")
                )

        incomplete = bool(offline or summary["failed"])
        audit_log(action="source_sync.partial" if incomplete else "source_sync.completed", resource_type="source_sync",
                  after={**summary, "offline": offline}, context={"dry_run": dry_run, "entrypoint": "sync_sources"})
        verb = "Simularia" if dry_run else "Total"
        self.stdout.write(
            f"{verb}: {summary['concursos']} concursos, {summary['news']} notícias, "
            f"{summary['created']} novos, {summary['updated']} atualizados, "
            f"{summary['unchanged']} sem mudança, {summary['failed']} falhas."
        )
        if incomplete:
            raise CommandError("Busca incompleta. Fontes com falha: "
                               f"{', '.join(offline) or 'nenhuma'}; itens com falha: {summary['failed']}.")

    def sync_concursos(self, adapter, items, dry_run: bool):
        result = {"created": 0, "updated": 0, "unchanged": 0, "failed": 0}
        for item in items:
            if not item.external_id or not item.title:
                continue
            defaults = {
                "title": _cut(item.title, "title"),
                "organization": _cut(item.organization, "organization"),
                "body": (item.body or "")[:4000],
                "headline": _cut(item.headline, "headline"),
                "roles": item.roles[:12],
                "levels": item.levels[:8],
                "state": _cut(item.state or "", "state").upper(),
                "region": _cut(item.region, "region"),
                "status": item.status if item.status in Concurso.Status.values else "expected",
                "deadline": item.deadline,
                "source_url": (item.source_url or "")[:600],
                "vacancies": item.vacancies,
                "max_salary": item.max_salary,
                "published_at": item.published_at,
            }
            if dry_run:
                result["created"] += 1
                continue
            existing = Concurso.objects.filter(source=item.source or adapter.name, external_id=item.external_id).first()
            if existing and _same(existing, defaults):
                result["unchanged"] += 1
                continue
            try:
                with transaction.atomic():
                    before = {"status": existing.status, "title": existing.title} if existing else {}
                    record, was_created = Concurso.objects.update_or_create(
                        source=item.source or adapter.name,
                        external_id=item.external_id,
                        defaults=defaults,
                    )
                    audit_log(action="concurso.import_created" if was_created else "concurso.import_updated", resource_type="concurso", resource_id=record.pk,
                              before=before, after={"status": record.status, "title": record.title}, context={"source": adapter.name})
                result["created" if was_created else "updated"] += 1
            except Exception as exc:
                result["failed"] += 1
                self.stderr.write(f"Item não gravado ({type(exc).__name__}): {item.title[:120]}")
        return result


    def sync_news(self, adapter, items, dry_run: bool):
        result = {"created": 0, "updated": 0, "unchanged": 0, "failed": 0}
        for item in items:
            if not item.external_id or not item.title:
                continue
            base_slug = slugify(item.title) or slugify(item.external_id)[:50]
            if not base_slug:
                continue
            existing = NewsArticle.objects.filter(source=item.source or adapter.name, external_id=item.external_id).first()
            if existing and existing.slug:
                default_slug = existing.slug
            else:
                default_slug = _free_slug(base_slug, exclude_pk=existing.pk if existing else None)
            defaults = {
                "slug": default_slug,
                "title": _cut(item.title, "title"),
                "summary": (item.summary or "")[:600],
                "body": (item.body or "")[:10000],
                "category": _cut(item.category, "category"),
                "image_url": (item.image_url or "")[:500],
                "source_url": (item.source_url or "")[:600],
                "published_at": item.published_at,
            }
            if dry_run:
                result["created"] += 1
                continue
            if existing and _same(existing, defaults):
                result["unchanged"] += 1
                continue
            try:
                with transaction.atomic():
                    before = {"is_published": existing.is_published, "title": existing.title} if existing else {}
                    record, was_created = NewsArticle.objects.update_or_create(
                        source=item.source or adapter.name,
                        external_id=item.external_id,
                        defaults=defaults,
                    )
                    audit_log(action="article.import_created" if was_created else "article.import_updated", resource_type="article", resource_id=record.pk,
                              before=before, after={"is_published": record.is_published, "title": record.title}, context={"source": adapter.name})
                result["created" if was_created else "updated"] += 1
            except Exception as exc:
                result["failed"] += 1
                self.stderr.write(f"Item não gravado ({type(exc).__name__}): {item.title[:120]}")
        return result
