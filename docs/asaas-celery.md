# Asaas e rotinas

Instale as dependências do backend com `make install-backend` e aplique `make migrate` antes de iniciar os processos. Use o mesmo ambiente do Django para servidor, worker e Beat.

Configure no ambiente do backend:

- `ASAAS_API_KEY` da conta, com permissão de criar e cancelar checkouts e consultar cobranças.
- `ASAAS_WEBHOOK_TOKEN` gerado para o webhook, de 32 a 255 caracteres, diferente da chave da API.
- `ASAAS_SANDBOX=1` para homologação com DEBUG ativo ou `0` para produção. Mantenha contas e bancos separados.
- `FRONTEND_URL` com a origem HTTPS pública do aplicativo.
- `CELERY_BROKER_URL` com a URL Redis, por padrão REDIS_URL. Restrinja o acesso ao broker.

Cadastre o webhook v3 no Asaas com o mesmo token e URL HTTPS do backend terminada em `/api/billing/asaas/webhook/`. Escolha CHECKOUT_CREATED, CHECKOUT_PAID, CHECKOUT_CANCELED, CHECKOUT_EXPIRED, PAYMENT_RECEIVED, PAYMENT_CONFIRMED, PAYMENT_REFUNDED e PAYMENT_CHARGEBACK_REQUESTED. Mantenha os endpoints Stripe e Efí em `/api/billing/stripe/webhook/` e `/api/billing/efi/notifications/`.

Execute `make celery-worker` e uma única instância de `make celery-beat` como serviços persistentes na raiz do projeto. O Beat despacha o catálogo a cada minuto. Em Administração → Rotinas confira o executor, horários e histórico. Os horários do painel também controlam publicações e backups. Desative a chamada anterior de run_scheduled_routines ao migrar. Mantenha Django Q para os trabalhos assíncronos que ainda o utilizam.

Em Configurações → Pagamentos selecione Asaas e habilite novas cobranças. Sem configuração salva, use BILLING_GATEWAY=asaas. A cada hora o sistema busca assinaturas Asaas vigentes nos últimos três dias, incluindo o próprio vencimento. Usa o preço publicado do ciclo. O cliente acessa a renovação em /plans. Após 24 horas, o botão permite abrir outra sessão se a anterior expirou sem pagamento. O cartão exige confirmação do cliente em cada compra.

A cada 720 minutos a conciliação consulta checkouts pendentes e a última fatura das assinaturas Stripe. Falhas ficam no histórico. Se a criação ficar sem resposta, confira o identificador local no provedor antes de qualquer reemissão. A consulta por sessão depende de um ID salvo ou recuperado pelo webhook. Não troque a conta Asaas enquanto houver cobranças abertas.

Na homologação, pague um plano de teste, confira o recibo e repita o webhook. Teste também sem webhook executando `python manage.py reconcile_payments` no ambiente isolado. Confira se o período foi concedido uma única vez.
