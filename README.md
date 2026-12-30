<p align="center">
  <img src="frontend/public/landing/logo.png" width="120" alt="Logo Conectado em Concursos">
</p>

<h1 align="center">Conectado em Concursos</h1>

<p align="center">
  Plataforma de estudos para concursos públicos, com questões, simulados, provas, planos de estudo e gestão de conteúdos.
</p>

<p align="center">
  <a href="https://conectadoemconcursos.com">Site</a> ·
  <a href="#instalação-local">Instalação</a> ·
  <a href="#documentação">Documentação</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

![Painel do aluno](docs/imagens/painel.png)

## Visão do produto

O sistema reúne uma experiência de estudo para alunos e uma área administrativa para operação de questões, provas, conteúdos, assinaturas e relatórios.

| Estudo e aprendizagem | Gestão e operação |
| --- | --- |
| Banco de questões, filtros, favoritos e gabarito comentado | Usuários, equipe, planos e assinaturas |
| Simulados com correção, histórico e revisão | Fontes externas, fila de revisão e publicação de questões |
| Planos de estudo, cadernos, flashcards e anotações | Concursos, provas, bancas, artigos e textos de apoio |
| Estatísticas, relatórios e ranking | Notificações, auditoria, backups e rotinas |

## Telas do sistema

As imagens usam somente dados fictícios.

### Área do aluno

| Questões | Provas |
| --- | --- |
| ![Banco de questões com filtros](docs/imagens/questoes.png) | ![Lista de provas](docs/imagens/provas.png) |
| **Simulados** | **Concursos** |
| ![Montagem de simulado](docs/imagens/simulados.png) | ![Concursos com inscrições abertas](docs/imagens/concursos.png) |

![Treino de cálculo mental](docs/imagens/calculadora.png)

### Área administrativa

| Visão geral | Fila de revisão de questões |
| --- | --- |
| ![Visão geral administrativa](docs/imagens/admin.png) | ![Fila de revisão de questões](docs/imagens/admin-fila.png) |

## Recursos

- **Questões e provas:** filtros por disciplina, banca, ano e situação, favoritos, comentários e provas vinculadas aos concursos.
- **Simulados:** montagem por filtros ou prova, tempo limite, correção, histórico e revisão.
- **Estudos:** planejamento, cadernos de questões, flashcards com repetição espaçada, anotações e resumos.
- **ChatIA:** tutor com referências às questões aprovadas da plataforma; sem chave de IA, usa assistência local.
- **Utilitários:** treino de cálculo mental, lousa e quizzes.
- **Conteúdo e comunidade:** concursos, notícias, artigos, fórum, feed e pessoas.
- **Assinaturas:** planos com cobrança por Stripe, Efí ou Asaas, configurada no painel administrativo ou no ambiente.
- **PWA:** aplicação instalável, com página para uso sem conexão.

## Tecnologias

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript e Tailwind CSS 4.
- **Backend:** Django 5.2, Django REST Framework, django-allauth e Channels.
- **Tarefas:** Django Q2 para trabalhos assíncronos; Celery para as rotinas do painel. Ambos usam Redis.
- **Banco de dados:** SQLite por padrão; PostgreSQL opcional.
- **Testes:** suíte do Django e Playwright, executados também no GitHub Actions.

## Instalação local

Requisitos: Python 3.12 ou superior e Node.js 24 (a versão usada na CI). Os guias abaixo partem da instalação das ferramentas e terminam com a aplicação aberta no navegador:

- [Windows](docs/instalacao-windows.md)
- [macOS](docs/instalacao-macos.md)
- [Linux (Ubuntu/Debian)](docs/instalacao-linux.md)

Com as ferramentas já instaladas, em macOS ou Linux:

```bash
git clone https://github.com/guedes-jr/Django-Nextjs_ConectadoEmConcursos.git
cd Django-Nextjs_ConectadoEmConcursos
make setup       # instala as dependências e aplica as migrações
make superuser   # cria o acesso administrativo
make dev         # inicia o frontend e o backend
```

As variáveis de ambiente disponíveis estão em [`.env.example`](.env.example); os guias explicam a configuração.

| Serviço | Endereço local |
| --- | --- |
| Frontend | <http://localhost:3000> |
| Painel administrativo | <http://localhost:3000/admin> |
| API/Django | <http://localhost:8000> |
| Django Admin | <http://localhost:8000/admin/> |

## Comandos úteis

Execute na raiz do repositório. `make help` lista os demais. No Windows, use os comandos diretos do [guia de Windows](docs/instalacao-windows.md), pois `make` não vem instalado por padrão.

| Comando | Finalidade |
| --- | --- |
| `make backend` / `make frontend` | Inicia somente um dos servidores |
| `make migrate` | Aplica as migrações |
| `make check` | Verifica o Django e se faltam migrações |
| `make test` | Executa os testes do backend |
| `make test-app APP=apps.chat` | Testa um módulo específico |
| `make lint` / `make typecheck` | Verifica o frontend |
| `make test-e2e` | Executa o Playwright com um backend temporário |
| `make celery-worker` / `make celery-beat` | Executa e agenda as rotinas (requer Redis) |
| `make deploy-plan` | Descreve a atualização de produção sem executá-la |

## Estrutura principal

```text
backend/     # Django: configuração em config/ e módulos em apps/
frontend/    # Next.js: rotas em app/, componentes, clientes da API e testes E2E
deploy/      # Exemplos de nginx e serviços systemd
docs/        # Guias de instalação e documentação operacional
scripts/     # Atualização de produção
```

## Documentação

| Assunto | Guias |
| --- | --- |
| Pagamentos | [Operação e Stripe](docs/operacao-pagamentos.md) · [Efí](docs/operacao-efi.md) · [Asaas e Celery](docs/asaas-celery.md) |
| Conteúdo | [Fontes de questões](docs/fontes-questoes.md) · [Concursos, provas e simulados](docs/concursos-provas-simulados.md) · [Textos de apoio](docs/textos-apoio.md) · [Bancas](docs/catalogo-bancas.md) |
| IA | [Assistente e OpenRouter](docs/operacao-ia.md) |
| Autenticação | [Google OAuth](docs/Google_Oauth.md) |
| Relatórios e auditoria | [Relatórios](docs/operacao-relatorios.md) · [Auditoria](docs/operacao-auditoria.md) |
| Operação | [Rotinas](docs/operacao-rotinas.md) · [Notificações](docs/operacao-notificacoes.md) · [Diagnóstico](docs/operacao-diagnostico.md) |
| Infraestrutura | [Banco, backup e e-mail](docs/operacao-infraestrutura.md) · [Deploy](docs/operacao-deploy.md) · [Implantação de 18/10/2026](docs/implantacao-2026-10-18.md) |
| Qualidade e PWA | [CI e E2E](docs/operacao-ci-e2e.md) · [PWA](docs/operacao-pwa.md) |

## Contribuição

1. Crie uma branch a partir de `main`.
2. Faça alterações pequenas e verificáveis.
3. Rode as validações adequadas antes do commit.
4. Não envie arquivos `.env`, bancos locais, chaves ou outros dados sensíveis.

Consulte também o [código de conduta](CODE_OF_CONDUCT.md).

## Licença

Software proprietário. Consulte os termos em [LICENSE](LICENSE).
