# 0034. Novo prazo, encerrar sem concluir e solicitações paradas

Status: aceita

## Contexto

"Atrasada" não é um estado: é derivado (aberta ou em andamento, com o prazo antes de hoje). Uma solicitação em que o cliente nunca responde
ficava atrasada para sempre, no topo do painel "Hoje", na contagem de atrasadas e no resumo diário, cada dia com um número maior. O
escritório só podia pausar os lembretes, avisar de novo ou esperar: não dava para prorrogar o prazo, nem desistir de cobrar, nem marcar
como "não se aplica" um item que o cliente não envia.

## Decisão

- **Novo prazo** (`POST /api/solicitacoes/{id}/prazo`, `prazo` e `motivo` opcional). Vale para qualquer solicitação ainda não concluída nem
  encerrada, de hoje até um ano à frente. Efeitos, na mesma transação: os passos de lembrete contados a partir do **PRAZO** voltam a valer
  com as datas novas (mesmo os que já tinham sido enviados ou cancelados; os contados a partir do INÍCIO não mudam; o histórico dos envios
  fica em `notificacao_envio`); o link que o cliente já tem volta a valer até 30 dias depois do prazo novo (inclusive o que já tinha
  vencido; um link **revogado** continua revogado); a retenção passa a contar do prazo novo. Fica na trilha como `PRAZO_ALTERADO`
  (anterior, novo, motivo).
- **Encerrar sem concluir** (`POST .../encerrar`, motivo obrigatório de 3 a 300 caracteres) leva ao estado `ENCERRADA`, **final e
  reversível**. Os lembretes pendentes são cancelados; sai de "Atrasadas", do painel e do resumo; o que o cliente já enviou, o protocolo, o
  ZIP e o histórico continuam; o link continua valendo **só para o cliente ver** "Pedido encerrado" (todo envio é recusado com
  `SOLICITACAO_ENCERRADA`); a retenção passa a contar do encerramento (`encerrada_em`, não do prazo velho). Não é `CONCLUIDA`: a conclusão
  continua exigindo tudo aceito, e `concluida_em` continua sendo a métrica de ativação do operador.
- **Reabrir** (`POST .../reabrir`) volta ao status que os itens mandam (aberta, parcial ou completa). Se o prazo já passou, **exige um
  novo** (senão voltaria atrasada); refaz os lembretes do prazo e reativa o link como no novo prazo.
- **Nada se retoma depois que a retenção apagou os arquivos**: novo prazo e reabrir respondem `ARQUIVOS_APAGADOS`, porque o cliente não
  teria como enviar de novo. Para esse caso, uma solicitação nova.
- **"Parada"** não é estado nem ação: é atrasada há `escritorio.dias_parada` dias **ou mais** (padrão 30, de 7 a 365, em Configurações).
  Continua atrasada (`atrasada = true`) e continua em andamento; só muda **onde aparece**: sai da contagem de "Atrasadas", do topo do painel
  e do resumo diário por e-mail, e vai para o filtro e o cartão "Paradas" (o cartão só existe quando há alguma). Nada é escondido: a lista
  inteira, a busca e o detalhe continuam mostrando a solicitação, com a etiqueta "Parada" e um aviso que oferece novo prazo ou encerrar.
  Os lembretes ao cliente seguem a sequência do modelo, que termina sozinha.

## Alternativas descartadas

- **Esconder o atraso** (adiar o alerta até uma data): o contador não resolveria nada, só adiaria a conta.
- **Encerrar apagando ou revogando o link**: o cliente veria "link inválido", que parece defeito. Um aviso claro é melhor.
- **Marcar itens como "não se aplica" pelo escritório** (para a solicitação ficar completa e concluível): fica para depois; é outro caso
  (o cliente enviou quase tudo), e a máquina de estados do item hoje só deixa o cliente fazer isso.

## Consequências

- Migração `V23`: `ENCERRADA` no `CHECK` de `solicitacao.status`, `encerrada_em`, `encerrada_motivo` e `escritorio.dias_parada`.
- Novos eventos na trilha e no protocolo em PDF: `PRAZO_ALTERADO`, `ENCERRADA`, `REABERTA`.
- O painel "Hoje" e a lista ganham `paradas`; o filtro `ENCERRADAS` também. O plano de assinatura não limita estas ações (como aceitar e
  concluir, elas não criam nada novo).
- Testes: `ClosingAndStalledIntegrationTest`, `StateMachinesTest`, `ReminderPlannerTest`, `prazo.spec.ts` e `e2e/flow-closing.mjs`; a
  acessibilidade das telas novas está em `e2e/flow-a11y.mjs`.
