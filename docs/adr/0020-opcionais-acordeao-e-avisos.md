# 0020. Opcionais sob demanda, itens em acordeão e aviso ao cliente

Status: aceita (refina os ADRs 0016 e 0019)

O contador pediu três coisas na tela da solicitação: poder **solicitar um opcional** (escolher quais opcionais o cliente
recebe, pedir depois o que ficou de fora, tornar um pendente obrigatório e **avisar o cliente** só desse item), ter os itens
em **acordeão** e ver os **aceitos já fechados** ao abrir a solicitação.

## Opcionais: pedir agora, pedir depois, tornar obrigatório

- Cada item da solicitação tem `solicitado` (migração V10, padrão `true`). Um opcional com `solicitado = false` continua na
  solicitação, mas **só o escritório o enxerga**: não aparece para o cliente, não entra no andamento (`progresso`), no status da
  solicitação nem na regra de conclusão, e o cliente não consegue nem responder a ele (404). Obrigatórios nunca ficam de fora.
- **Ao criar** (`opcionaisIncluidos` em `POST /solicitacoes`, ids dos opcionais do modelo; omitido = todos, como antes), a tela
  lista os itens do modelo: obrigatórios travados e opcionais marcados, com "Marcar todos" e "Nenhum opcional". Id que não é de um
  opcional do modelo responde 400 `ITEM_INVALIDO`; nenhum item pedido, 400 `SOLICITACAO_VAZIA`.
- **Depois**: `POST /solicitacoes/{id}/itens/{itemId}/solicitar` coloca o opcional na lista do cliente (evento `ITEM_SOLICITADO`).
  `POST .../obrigatorio` torna **obrigatório** um opcional **pendente** (evento `ITEM_TORNADO_OBRIGATORIO`) e a solicitação,
  se estava completa, volta a faltar algo. Item já respondido responde 409 `ITEM_JA_RESPONDIDO` ("use Pedir correção").
- As duas ações oferecem avisar o cliente em seguida: ele só vê o item novo quando abre o link de novo.

## Avisar o cliente

`POST /solicitacoes/{id}/avisos` envia um **e-mail** só com o que falta: um item (`itemId`) ou tudo o que espera pelo cliente.
Texto puro, em português, com o item e o prazo, pela porta `EmailSender` (Mailpit hoje, SES na Fase B).

- **Link:** só o hash do token fica no banco, então o link atual **não pode ser reconstruído**. Três jeitos: sem link (a
  mensagem manda usar o que o cliente já recebeu), `link` (o link que o escritório acabou de gerar: o servidor confere contra o
  hash do link ativo, nunca aceita um endereço qualquer) ou `novoLink` (gera um novo, o anterior deixa de funcionar, e ele vai
  no e-mail e na resposta). A tela mostra isso numa caixa "Incluir o link" com o aviso.
- **Respeita o contato:** `CONTATO_RECUSOU` (pediu para não receber mensagens), `CONTATO_SEM_EMAIL` e `CONTATO_NAO_ENCONTRADO`
  recusam o envio. Item que não espera o cliente: 409 `ITEM_NAO_PENDENTE`; nada pendente: `NADA_PENDENTE`.
- **Sem repetir:** o mesmo aviso (mesmo item, ou "tudo") do mesmo usuário só sai de novo depois de 2 minutos (`AVISO_RECENTE`).
  Outro item não é bloqueado.
- Falha do provedor de e-mail desfaz tudo (inclusive o link novo) e responde 409 `EMAIL_NAO_ENVIADO`. Cada envio fica na trilha
  (`AVISO_ENVIADO`, com o canal, o item e se levou link).
- **WhatsApp e copiar** são feitos na tela, com a mesma mensagem (`wa.me` com o telefone do contato). É o início do que a semana 5
  completa (lembretes automáticos, "só o que falta" com link, WhatsApp com `/wa-link`).

## Acordeão

Cada item é um botão (`aria-expanded`, `aria-controls`) com título, tipo, resumo do que o cliente mandou (quando fechado), estado e
seta. Começam **abertos todos, menos os aceitos**. Aceitar (um ou todos) fecha o item sozinho; desfazer o aceite o abre; o que a
pessoa abriu ou fechou é respeitado. "Expandir tudo" e "Recolher tudo" ficam no cabeçalho dos itens. Os opcionais ainda não pedidos
ficam numa lista própria, também recolhível, com o botão "Solicitar ao cliente".

## Consequências

- Testes: 12 de integração (escolha ao criar, ids inválidos, solicitar depois, tornar obrigatório, avisos com e sem link, contato
  que recusou ou sem e-mail, item não pendente, escritório alheio) e o fluxo de navegador com o Mailpit.
- `RequestStore.items` passou a devolver só os itens pedidos (andamento, status, tela do cliente); `allItems` é só da tela do
  escritório. Quem precisar dos não pedidos tem de pedir explicitamente.
