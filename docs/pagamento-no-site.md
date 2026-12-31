# Pagamento dos planos no site (Efí)

`/plans/pagamento` cobra por Pix, boleto ou cartão quando a Efí é o provedor e as compras estão habilitadas.
Com Asaas ou Stripe, o aluno continua indo para a página do provedor.

- **Pix e boleto:** a mesma cobrança (Bolix, `POST /v1/charge/one-step`). Trocar entre os dois não gera outra.
  Não usa o certificado da API Pix.
- **Cartão:** `payment-token-efi` tokeniza no navegador, direto com a Efí, e `POST /v1/charge/card` cobra com 3DS.
  Exige o **identificador de conta** em Admin → Configurações → Pagamentos → Efí. Sem ele, o aluno paga na página da Efí.
- **Liberação:** só a resposta ou a consulta à Efí libera o plano. No cartão, `approved` já libera; `unpaid`,
  `canceled`, `refunded` ou `contested` depois disso retiram o acesso.
- **Cartão salvo:** com consentimento. `SavedCard` guarda bandeira, quatro últimos números e, criptografados com
  `SECRET_KEY`, o token e os dados do pagador. Número, validade e CVV nunca chegam ao servidor. Trocar a
  `SECRET_KEY` ou a conta Efí inutiliza os cartões salvos.
- **Sem cobrança automática:** cada pagamento é confirmado pelo aluno. A Efí exige a API de assinaturas para
  cobrar sem o pagador presente.
- **Limite:** 12 tentativas por hora por aluno, contra teste de cartões roubados.

Os testes usam uma Efí simulada. Antes de confiar em produção, faça uma compra real de cada forma, com estorno.
