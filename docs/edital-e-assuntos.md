# Edital verticalizado, assuntos e "O que estudar hoje"

## Ordem de preparação

1. **Assuntos** (`/admin/assuntos`): escolha a disciplina e inclua um assunto por linha.
   Renomear um assunto também atualiza as questões que o usam.
2. **Classificação por IA** (opcional, só Administrador): "Calcular estimativa" não envia nenhuma
   questão. "Enviar e receber sugestões" manda ao OpenRouter o texto das questões publicadas sem assunto,
   15 por vez. Nenhum dado de aluno é enviado. O assunto só é gravado na questão depois que um
   Administrador ou Revisor aprova, e nunca substitui um assunto já definido.
3. **Editais** (`/admin/editais`): escolha concurso e cargo, cole o conteúdo programático, revise a
   separação, ligue cada item aos assuntos do banco e publique. O concurso também precisa estar publicado.

Modelos pagos seguem `OPENROUTER_ALLOW_PAID`, como no ChatIA.

## Regras de progresso

Vale a última resposta do aluno em cada questão.

| Situação | Regra |
|---|---|
| Dominado | 10 questões ou mais, com 80% de acerto ou mais |
| Reforçar | 5 questões ou mais, com menos de 60% |
| Em andamento | já respondeu ou marcou a teoria |
| Não iniciado | nenhuma resposta e teoria não marcada |

O plano precisa do recurso "Progresso no edital" (`Plan.syllabus_progress`). Sem ele, o aluno vê a
lista completa e pratica as questões, mas não vê o acompanhamento.

## Tarefas do dia (`GET /api/today/`)

Até quatro, enquanto couberem no tempo diário do cronograma (60 minutos sem cronograma):
revisões vencidas (no máximo metade do tempo), blocos de hoje, ponto fraco e assunto novo do edital.
Pontos fracos somem depois de 10 questões no dia. Não há uso de IA.
