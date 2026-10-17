# 0016. Página do cliente final como fluxo guiado, obrigatórios primeiro

Status: aceita (refina a decisão 2a do ADR 0001 sobre a `client-page`). A navegação (visão geral, passo, slides) foi substituída pela fita de etapas do [ADR 0017](0017-pagina-do-cliente-em-etapas.md); as regras de fluxo e de correção abaixo continuam valendo.

A página do cliente era um formulário: todos os itens abertos, um embaixo do outro, com o mesmo peso. Para quem abre o
link uma vez por mês no celular, isso parece trabalho. Agora a página conduz a pessoa.

## O fluxo

0. **Slides de explicação (só para etapa ainda não tocada).** Quem abre o link sem ter enviado nada vê dois slides: (1) boas-vindas
   pela hora e pelo nome, o que o escritório pede, o prazo e "como vai ser" (obrigatórios, opcionais, conferência do escritório);
   (2) a explicação dos documentos obrigatórios, com a lista do que vem e a dica de pular e voltar depois. Quem já terminou os
   obrigatórios e ainda não mexeu em nenhum opcional vê o slide dos opcionais ("não são obrigatórios, pode pular ou marcar
   'Não se aplica a mim'"). Quem está no meio de uma etapa, ou tem correção pendente, cai direto na visão geral. Terminando os
   obrigatórios pelo passo a passo vêm os slides "obrigado" e "opcionais". Navegação por botões, pontinhos ou arrastando o dedo.
1. **Visão geral.** Cumprimento pela hora do aparelho e pelo nome do contato ("Boa tarde, Marcos!"), quem pede e de quem é o
   pedido, quanto falta ("Faltam 3 itens"), o prazo em linguagem de gente ("Faltam 4 dias · prazo até 21/10"; atrasado vira "O
   prazo era 14/10. Envie assim que puder", sem cobrança agressiva) e um botão grande: **Começar**, **Continuar**, **Corrigir
   o que foi pedido** ou **Enviar os opcionais**, conforme o momento. Abaixo, o checklist: "O que precisamos" (obrigatórios) e
   "Se puder, envie também" (opcionais, com o aviso de que podem ficar para depois). Cada linha diz o estado em palavras
   ("Enviado · 1 arquivo", "Precisa de correção") e leva ao item.
2. **Um item por vez.** Contador "Obrigatório · 2 de 5", barra fina, título grande, "Como encontrar" (a instrução do
   modelo), a correção pedida no topo quando houver, e só o controle daquele tipo: arquivo (escolher, foto ou arrastar), texto,
   valor com R$, data ou sim/não em dois botões grandes. Responder o que não pede mais nada (texto, valor, data, sim ou não,
   "não se aplica") **avança sozinho**; arquivo mostra **Continuar** depois do envio. Sem resposta, o botão é **Pular por
   enquanto**. A barra de ação fica fixa no rodapé da tela.
3. **Fim dos obrigatórios.** Slide de agradecimento (diz o que acontece agora e que a pessoa já pode fechar a página) seguido do
   slide dos opcionais, sem obrigar. Quem pulou algum obrigatório vê "Ainda faltam N itens obrigatórios" e volta ao que falta.

## Correção nunca passa batido

Correção pedida em **qualquer** item, inclusive opcional, tem de ser impossível de ignorar:

- No **backend**, a solicitação só fica "Completa" com os obrigatórios prontos **e nenhuma correção pendente**. Um opcional com
  correção reabre o pedido ("Em andamento") para o escritório e para o cliente, e não dá para concluir até corrigir (ou o
  escritório aceitar o item). Corrigido, volta a "Completa" sozinho.
- Na **página do cliente**, a barra dos obrigatórios fica vermelha com "Precisa de correção em N itens" (em vez de verde), o
  título vira "Falta 1 correção", o aviso verde "tudo o que é obrigatório foi enviado" some e uma seção "Precisa de correção"
  mostra o item com o motivo, no topo. O botão principal passa a ser "Corrigir o que foi pedido" e os slides de explicação
  são pulados.

Ordem do fluxo: correções (obrigatórias ou opcionais) primeiro, depois os obrigatórios pendentes, depois os opcionais pendentes (`Session.nextAction`).

## Decisões

- **Sem Router:** a navegação (lista, passo, slides) usa o histórico do navegador (`pushState`/`popstate`), então o botão voltar
  do celular volta para a visão geral em vez de sair da página. Passo a passo troca a entrada (`replaceState`) para não
  empilhar. Recarregar a página abre a visão geral, ou os slides de explicação se a etapa ainda não foi tocada.
- **Personalização sem imagem:** o avatar do escritório tem cor própria (uma de quatro, pelo nome) e as frases usam o nome do
  escritório, do cliente e do contato. O tom segue o Anil: cordial, frases curtas, sem pressão.
- **Mesmos limites:** o fluxo só reorganiza a tela; as regras (obrigatório, opcional, "não se aplica", correção, conferência
  de arquivo) continuam as da API. O backend não mudou.
- **Peso:** `client-page` cresceu para ~66 KB (gzip) de código; no 4G lento os itens aparecem em ~1,8 s. Orçamento do build
  ajustado para 280 KB de aviso e 340 KB de erro (bruto).

## Consequências

- Os testes de e2e passam a percorrer o fluxo (visão geral, passos, fim, opcionais, correção, botão voltar).
- Textos da página continuam fixos em português dentro do código (a página do cliente não usa Transloco, para ficar leve).
