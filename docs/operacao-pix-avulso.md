# Pix avulso

Admin → Configurações → Pagamentos tem uma aba por provedor. Cada aba guarda as credenciais e gera
Pix avulso, mesmo com a venda dos planos desativada. Só superadministradores têm acesso.

| Provedor | Necessário | API usada |
|---|---|---|
| Efí | Client ID e Secret com a API Pix (`cob.read`, `cob.write`), certificado .p12 e chave Pix | `PUT /v2/cob/{txid}` |
| Asaas | Chave da API com `PIX_QR_CODE:WRITE` e leitura de cobranças, e chave Pix ativa | `POST /v3/pix/qrCodes/static`, uso único |
| Stripe | Chave secreta e Pix habilitado na conta | `POST /v1/payment_intents` |

- O Pix avulso não libera plano e não entra nos relatórios de vendas. Fica em `PixCharge` e na auditoria.
- Só a consulta ao provedor confirma o pagamento, e o valor precisa ser igual ao cobrado. Ela ocorre com
  a tela aberta, pelo botão, pela rotina "Conciliar pagamentos" e, no Asaas, também pelo webhook.
- Se a criação falhar, a tentativa é encerrada e o código não é exibido. Ela nunca é repetida sozinha.
- Credenciais e certificado ficam criptografados no banco. O certificado vai para um arquivo temporário,
  restrito ao processo, apenas durante cada pedido.
- As credenciais salvas no painel têm prioridade sobre as variáveis `ASAAS_*` e `STRIPE_*`.
- Não é possível trocar de conta com cobranças ou Pix em aberto.
