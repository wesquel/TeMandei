# 0021. CSS do painel separado do que a página do cliente carrega

Status: aceita (refina o ADR 0015; protege o orçamento de tamanho do ADR 0016)

A página do cliente e o painel compartilham o design system, e o `extensions.css` virou um arquivo só com os estilos das duas
telas. Cada tela nova do painel (janelas, acordeão, editor de modelos, formulários) engordava o pacote que o cliente baixa no
celular: a `client-page` chegou a 296 kB brutos (aviso do orçamento em 300) e 75 KB de gzip.

## O que mudou

- `shared/design/anil/extensions.css`: só o que a página do cliente usa (e o que as duas usam).
- `shared/design/anil/office.css` (novo): o que só o painel usa. Só o `office-app` o carrega (`angular.json`).
- A **landing** (`landing/build.mjs`) junta os dois: ela aproveita pedaços dos dois lados (alertas, marca, etiquetas) e não tem o
  mesmo orçamento de celular lento.
- Resultado: `client-page` de 296 para **274 kB** brutos e de 75,1 para **71,9 KB** de gzip (o CSS do painel saiu do pacote do
  cliente: ~24 kB de regras).

## Regra para estilo novo

- Usou numa tela do painel e nunca na página do cliente: vai em `office.css`.
- Usado (ou que possa vir a ser) pela página do cliente, ou pelas duas: `extensions.css`.
- Um seletor só vai para o painel se **todas** as suas classes forem de lá (`.row .note` vai, `.an-btn.an-btn-success` vai);
  `@media` mistos foram repartidos regra a regra, com a mesma condição nos dois arquivos, e listas de seletores separadas pelas
  vírgulas. Isso preserva a ordem do que importa: as regras de celular continuam depois das regras de base de cada arquivo.

## Como foi conferido

A divisão foi feita por um script (classes da `client-page` lidas do código, inclusive prefixos montados em tempo de execução, como
`'avatar--t' + n`) e validada por **comparação de imagens**: 209 capturas da página do cliente (4 solicitações de demonstração, 2
temas, todas as etapas, erros de campo, "não se aplica", folha de etapas e link inválido) e 38 do painel (desktop e celular, com
janelas e visualizador). Antes e depois, **nenhuma diferença** (exceto horários e dados que mudam sozinhos). A primeira tentativa,
que mantinha `@media` mistos inteiros no arquivo do cliente, quebrou o layout de celular do painel (a regra de base, agora em
arquivo carregado depois, vencia a de celular), e foi exatamente esse teste que mostrou.

## Consequências

- `make e2e` e `make measure` seguem iguais; o aviso do orçamento (300 kB) volta a ter folga.
- Um estilo do painel posto por engano em `extensions.css` não quebra nada, só engorda a página do cliente: vale olhar o tamanho no
  `make front-build`.
