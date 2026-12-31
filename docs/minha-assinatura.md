# Minha assinatura

`/assinatura` reúne plano atual, troca, cartão salvo, histórico e cancelamento. O modelo continua pré-pago: **nada é
cobrado sozinho**. As trocas exigem uma assinatura paga pela Efí.

| Ação | Quando vale | Quanto custa |
|---|---|---|
| Subir de plano, ou ir para um período maior do mesmo plano | Ao confirmar o pagamento; um novo período começa | Preço novo menos os dias não usados |
| Descer de plano ou de período | No fim do período atual | Preço cheio, pago ao renovar |
| Cancelar no fim do período | Mantém o acesso e para os avisos; dá para desfazer | Nada |
| Desistir em até 7 dias da compra | Na hora; se foi troca ou renovação, volta ao período anterior | Reembolso integral daquela compra |

- O desconto é `valor do período × dias restantes ÷ dias totais` (`apps/billing/changes.py`). Se a diferença for menor que
  R$ 5,00, a troca só pode ser agendada.
- Renovar com outro plano nos últimos cinco dias deixa o próximo período pago; ele começa sozinho na data.
- Um pagamento de troca que chega depois de a compra original mudar é registrado, mas não libera acesso
  (`requires_reconciliation` na auditoria).
- Cadastrar o cartão não cobra nem valida com o banco; isso acontece no primeiro pagamento.

## Reembolsos

O pedido encerra o acesso daquela compra e avisa os superusuários. **Nenhum valor é devolvido sem um administrador**, em
Admin → Assinaturas → Cancelamentos e reembolsos (exige permissão financeira):

- **Cartão:** "Estornar no cartão" chama `POST /v1/charge/card/:id/refund`. A conclusão vem no aviso da Efí. A cobrança
  precisa constar como `paid`; um cartão recém-aprovado pode ser recusado até lá.
- **Pix, boleto e pagamentos na página da Efí:** devolva no painel da Efí e clique em "Já devolvi pela Efí".
- Sem resposta da Efí, o pedido fica como enviado e não é repetido. Confira no painel dela.

A receita dos relatórios continua bruta, sem descontar reembolsos.
