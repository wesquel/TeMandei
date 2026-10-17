# 0017. Página do cliente final como fita de etapas em tela cheia

Status: aceita (refina o ADR 0016; a decisão de "um item por vez, obrigatórios primeiro" continua valendo)

O fluxo guiado do ADR 0016 ainda era uma página que rola: visão geral em cima, lista embaixo, slides e itens trocando de
tela sem sentido de direção. Para quem responde no celular, o que ajuda é **saber onde está e para onde vai**. A página
agora é uma **fita horizontal de etapas**: cada etapa ocupa a tela inteira e a seguinte entra deslizando para o lado quando
a pessoa termina a anterior; voltar desliza para o outro lado. **A página nunca rola.**

## A fita

Ordem fixa, montada pelo `Session.panels`:

`boas-vindas` · `explicação dos obrigatórios` · **um item por etapa (obrigatórios)** · `fim dos obrigatórios` ·
`explicação dos opcionais` · **um item por etapa (opcionais)** · `Resumo do envio`

- As explicações (boas-vindas, obrigatórios, opcionais) só existem para um grupo **ainda não tocado** quando o link é aberto.
  Com correção pendente, nenhuma explicação aparece. A etapa inicial é a correção, o próximo obrigatório que falta, a
  explicação dos opcionais (obrigatórios prontos, nenhum opcional tocado) ou o resumo.
- **Fim dos obrigatórios** muda conforme o estado: correção pedida (vermelho, com o motivo), itens pulados ("Ainda faltam N")
  ou agradecimento.
- **Resumo do envio** é sempre a última etapa: quanto falta, prazo, barra dos obrigatórios (vermelha com "Precisa de
  correção em N itens" quando há correção, também em item opcional) e todos os itens com o estado de cada um; tocar numa
  linha leva ao item.

## Layout e movimento

- Tela cheia (`100dvh`) em grade: topo, indicador, fita (a única linha flexível) e **barra de ações fixa** no rodapé
  (voltar + botão principal: "Próximo", "Começar", "Pular por enquanto", "Continuar", "Corrigir o que foi pedido"...).
  Só uma etapa comprida (muitos arquivos, instrução longa) rola **por dentro**, com um esmaecido no pé. Em telas baixas
  (`max-height: 700px`) o texto de apoio das explicações é recolhido, para que as etapas caibam sem rolar em 360×640.
- A fita é um `flex` com `translateX(-índice × 100%)` e transição de ~320 ms (desligada com `prefers-reduced-motion`).
  Todas as etapas ficam no DOM (o texto digitado e os envios em andamento não se perdem ao navegar), mas só a atual está
  ativa: as outras ficam `inert` (sem foco, fora do leitor de tela). A cada troca o foco vai para o título da etapa e uma
  região `role="status"` anuncia "Etapa x de y: título".
- Navegação: botões da barra, arrastar o dedo (≥ 70 px e claramente horizontal), setas do teclado. Avançar com o dedo só é
  permitido numa etapa já resolvida, numa explicação ou numa etapa já visitada; um item sem resposta só sai pelo botão
  "Pular por enquanto". Responder o que não pede mais nada avança sozinho depois de "Salvo!" (700 ms); arquivo pede
  "Continuar". Ao avançar, itens que já estão prontos são pulados; item pendente, correção e etapas de texto param.
- **Histórico**: cada mudança de etapa é uma entrada (`pushState`), então o voltar do celular volta uma etapa. O botão
  "Voltar" da barra desfaz o passo com `history.back()` quando veio dali, para não empilhar entradas repetidas. Recarregar
  reabre como num link novo (ver acima).

## Indicador e folha

- O topo tem **três blocos: Boas-vindas/resumo · Obrigatórios · Opcionais**, com um tracinho por etapa (verde: pronta,
  cor da marca: atual, vermelho: correção, cinza: falta). O bloco atual fica em destaque e diz "Item 2 de 5"; os outros dizem
  "3 de 5 prontos". Com correção pendente o bloco escreve **"1 correção" em vermelho**, em qualquer bloco.
- **Tocar no indicador abre a folha** (bottom sheet, `role="dialog"`) com todas as etapas agrupadas e o estado de cada uma;
  tocar numa linha vai direto a ela. Fecha com "Fechar", tocando fora, Esc ou o voltar do celular (a folha ocupa uma entrada
  do histórico), e devolve o foco ao indicador.

## Consequências

- `session.ts` deixa de ter `screen`/`deck` e passa a ter `panels`/`index`/`reached`; `overview`, `slides` e `step` viraram
  `summary`, `story` e `item-panel`; novos: `track` (a fita e o gesto), `indicator`, `actions`, `sheet`, `status`.
- O backend não mudou: as regras (obrigatório, opcional, "não se aplica", correção, conferência de arquivos) são as da API.
- Peso: ~63,8 KB gzip de JS e 8,3 KB de CSS (72 KB no total, antes 68,6 KB). No 4G lento a primeira etapa aparece em ~2,1 s
  e em ~4,6 s no 3G lento, 88 KB na rede mais 43 KB de fontes. Aviso do orçamento do build subiu de 280 para 300 KB (bruto);
  o erro continua em 340 KB.
- Os e2e (`flow-requests.mjs`, 82 verificações) cobrem: abertura por estado, tracinhos e blocos do indicador, fita
  deslizando (`translateX`), `inert`, gestos, voltar do celular e da barra, folha (Esc, voltar, foco), regras de reabertura,
  correção em item obrigatório e opcional (barra vermelha, "1 correção"), e a ausência de rolagem da página em 375×667 e
  360×640.
