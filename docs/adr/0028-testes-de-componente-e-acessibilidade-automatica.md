# 0028. Testes de componente, acessibilidade automática e pequenos endurecimentos

Status: aceita

## Testes de componente (Vitest + jsdom)

- `@angular/build:unit-test` com o executor Vitest e `jsdom`, só no painel (`ng test office-app`, `make front-test`, parte do `make check`).
  A página do cliente continua só com e2e e medição de tamanho: ela é pequena e já tem 141 verificações no navegador.
- Os testes usam os textos de verdade (`public/i18n/pt-BR.json`, via `TranslocoTestingModule`): se uma chave sumir, o teste quebra.
- Cobrem comportamento (teclado, ARIA, o que o componente emite), não estilo. O que depende de layout (alinhamento, rolagem, foco depois de
  rolar) fica no e2e.
- Vitest 4 porque o `@angular/build` 22 pede `^4.0.8 || ^5`.

## Acessibilidade automática

- `e2e/flow-a11y.mjs`: axe-core (tags WCAG 2.0/2.1 A e AA) em cada tela do painel, na página do cliente e na landing, nos dois temas, com
  transições desligadas (senão o axe mede um meio-termo entre os temas). Também audita as janelas (biblioteca de itens, "Como o cliente vê")
  e o editor de modelos com item, lembretes e menu abertos.
- Não substitui leitor de tela de verdade (NVDA/VoiceOver), que segue pendente e precisa de uma pessoa.

## Ícones por aplicativo

- `tools/gen-icons.mjs` gera `icons.ts` (todos) e `icons.client.ts` (os que a página do cliente cita, achados por texto entre aspas no código
  dela e nos componentes compartilhados). O build da página do cliente troca um pelo outro (`fileReplacements`). Sobrar um ícone é inofensivo;
  faltar deixaria um espaço vazio, então ícone novo na página do cliente exige rodar `npm run icons` (o `make front-build` não pega isso, o e2e sim).

## Erros de banco no log

- Um `DataAccessException` ou `SQLException` sem tratamento vira 500 genérico (`ERRO_INTERNO`) e o log guarda só a classe do erro, a causa e o
  SQLState. A mensagem do Postgres traz valores de linha (`Detail: Key (email)=(...)`) e o rastro completo os levaria para o log.

## Último administrador ativo

- `countActiveAdmins` trava as linhas dos administradores ativos (`FOR UPDATE`) até o fim da transação. Sem isso, dois administradores que se
  desativam ao mesmo tempo viam "ainda há outro" e o escritório ficava sem administrador.
