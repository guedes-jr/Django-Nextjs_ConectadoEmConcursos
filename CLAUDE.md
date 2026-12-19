# CLAUDE.md

@AGENTS.md

As regras de `AGENTS.md` (importado acima) continuam valendo. Este arquivo só acrescenta
o mapa do projeto e as particularidades que não dá para deduzir rapidamente.

## Visão geral

Plataforma de estudos para concursos (questões, provas, simulados, cadernos, flashcards,
chat com IA, lousa, assinaturas), com um painel administrativo em `/admin` do Next.js.
O idioma do código, da UI, dos commits e da documentação é **português (pt-BR)**.

- **Backend**: Django 5.2 + DRF, dj-rest-auth + allauth (Google OAuth), SimpleJWT em
  cookie, Channels/Daphne, Celery + Redis (rotinas do painel), django-q2.
- **Frontend**: Next.js 16 (App Router) + React 19 + TypeScript, Tailwind 4, componentes
  no estilo shadcn/Radix, axios, Playwright para E2E.
- **Banco**: SQLite por padrão em dev; PostgreSQL quando `DB_ENGINE` estiver definido.

## Backend (`backend/`)

- Settings: `config/settings/` (`base.py`, `dev.py`, `prod.py`, `ci.py`), selecionados
  por `DJANGO_ENV` (`development`/`production`); o CI usa
  `DJANGO_SETTINGS_MODULE=config.settings.ci`. O `config/settings.py` solto é legado: o
  pacote `config/settings/` tem precedência; não edite o arquivo legado.
- Celery: `config/celery.py` (`make celery-worker`, `make celery-beat`).
- Apps em `apps/`: `users`, `questions` (banco de questões, ingestão, moderação,
  visibilidade), `concursos`, `studies`, `workspace`, `chat`, `sketches`,
  `notifications`, `billing` (planos, checkout EFI/Asaas), `backoffice` (APIs do painel
  admin, auditoria, permissões, rotinas, relatórios financeiros), `core`.
- Organização típica de um app: `models.py`, `serializers.py`, `views.py`, `urls.py`,
  módulos de domínio/serviço (ex.: `backoffice/services.py`, `questions/visibility.py`)
  e testes em `test_*.py` ao lado do código.
- Testes usam o runner do Django (`manage.py test`), não pytest:
  `make test-app APP=apps.backoffice.test_permissions`.
- Autenticação: `SessionAuthentication` + `JWTCookieAuthentication`; rotas de auth em
  `/api/auth/` e `/api/auth/registration/`.
- Permissões do painel (staff/financeiro) ficam em `apps/backoffice/permissions.py` e
  precisam ser aplicadas no servidor, não só na UI.

## Frontend (`frontend/`)

- Rotas: `app/(public)` (login, cadastro, portal), `app/(protected)` (área do aluno),
  `app/admin` (painel). A proteção por cookie fica em `proxy.ts` (o middleware do
  Next 16); ao criar uma rota protegida, adicione-a ao `matcher`.
- Acesso à API centralizado em `lib/` (`http.ts` no cliente com CSRF e `withCredentials`,
  `http-server.ts` no servidor, e um módulo por domínio: `questions.ts`, `plans.ts`...).
- Primitivos de UI em `components/ui/`; componentes de listagem do admin
  (`FilterBar`, `ListToolbar`, `ListPagination`) em `components/admin/ListControls.tsx`.
- Novas páginas de gestão do admin seguem `docs/padrao-paginas-admin.md` (referência:
  `/admin/planos`).
- E2E: `frontend/e2e/*.spec.ts`, executados com `make test-e2e` (sobe um backend
  temporário isolado).

## Comandos

```bash
make dev                    # Next (3000) + Django (8000)
make check                  # manage.py check + checagem de migrações pendentes
make test-app APP=apps.<app>[.test_modulo]
make lint                   # ESLint do frontend
make typecheck              # tsc --noEmit
make test-e2e               # Playwright (lento; só quando necessário)
```

Não rode `make ssh`, `make push`, `make commit-*`, `make import-content` ou
`scripts/update.sh` sem pedido explícito.

## Documentação

`docs/` tem um guia por assunto (`operacao-*.md`, `asaas-celery.md`, `operacao-efi.md`,
`Google_Oauth.md`, `plano-pwa.md`...). Abra só o guia ligado à tarefa.

Observação: `AGENTS.md` cita `plano-banco-questoes.md`, mas o arquivo não existe no
repositório (registrado também em `docs/revisao-planos.md`). Não o recrie; pergunte ao
usuário antes de mudanças estruturais em `apps/questions/`.
