# 0018. Explicação do item e opções prontas de "não se aplica"

Status: aceita (refina os ADRs 0016 e 0017)

Dois pontos de atrito apareceram no fluxo do cliente. Marcar "Não se aplica a mim" exigia digitar um motivo (no celular, num
item opcional que a pessoa só quer despachar), e a explicação de cada item era uma única frase solta. O contador sabe que,
no IRPF, muita gente não tem INSS nem plano de saúde, e conhece o jeito de explicar cada documento; a ferramenta passa a
deixá-lo configurar isso uma vez, no modelo.

## O que cada item tem agora

Campos novos em `modelo_item` e `solicitacao_item` (migração V9; a solicitação copia tudo na criação, como já fazia com a
instrução, então mexer no modelo depois não altera pedidos existentes):

| Campo | O que é | Como o cliente vê |
|---|---|---|
| `instrucao` (até 1.500 caracteres) | "Como encontrar", **um passo por linha** | Lista numerada; uma linha só vira parágrafo. A numeração digitada pelo contador ("1.", "-") é ignorada |
| `por_que` (até 300) | Por que o escritório pede | "Por que pedimos isso?", fechado até tocar (`<details>`) |
| `exemplo` (até 300) | Exemplo de resposta | Em texto e valor, a dica dentro do campo; nos demais, junto da explicação |
| `opcoes_nao_se_aplica` (até 6 frases de 3 a 80 caracteres, `jsonb`) | Motivos prontos | Botões que marcam "não se aplica" com um toque |

## "Não se aplica" em um toque

- **Contador:** escreve as opções no editor do modelo (campo de etiquetas, Enter confirma, frases com vírgula valem) ou
  toca nas sugestões ("Não tenho este documento", "Não se aplica ao meu caso", "Não tive isso no ano"). O servidor tira
  espaços, repetições (sem diferenciar maiúsculas) e linhas vazias, e recusa opção fora de 3 a 80 caracteres
  (`OPCAO_INVALIDA`).
- **Cliente:** "Não se aplica a mim" abre os motivos do item e "Outro motivo…" (campo de texto, como antes). Tocar num
  motivo chama o mesmo `POST /itens/{id}/nao-se-aplica` com o texto dele, então **o backend não ganhou endpoint nem regra
  nova**: o motivo gravado, o evento na trilha e o que o escritório vê no detalhe são os de sempre. Sem opções configuradas,
  a página usa motivos genéricos ("Não tenho este documento", só em arquivo, e "Não se aplica ao meu caso"), então ninguém
  precisa digitar mesmo em modelos antigos.
- Os painéis ficam recolhidos até a pessoa tocar, para não roubar espaço da tela de 360×640 (ADR 0017).

## Biblioteca

A V9 reescreve os 35 itens da biblioteca (IRPF, fechamento mensal, admissão e abertura de empresa) com passo a passo,
"por que pedimos", exemplo e opções (INSS, plano de saúde, despesas médicas e com educação, dependentes, lucros e dividendos,
maquininha, cartão da empresa etc.). Continuam "a revisar por contador": os textos são um ponto de partida, e as regras
fiscais citadas ("pode ser abatido do imposto", "há limite anual") são genéricas de propósito. Como as linhas da biblioteca
têm `escritorio_id` nulo, a migração desliga o `FORCE ROW LEVEL SECURITY` de `modelo_item` só durante o `UPDATE`.

## Consequências

- Testes: a biblioteca inteira tem explicação e "por que" dentro dos limites, o item do INSS e o do plano de saúde trazem as
  opções esperadas, as opções são limpas/copiadas/validadas, e a solicitação carrega tudo até a página do cliente.
- e2e: o editor de modelos (explicação e opções, sugestões, remoção, persistência) e a página do cliente (passos
  numerados, exemplo, "por que pedimos", um toque no motivo, motivos genéricos, "Outro motivo…").
- O texto das opções vira o motivo gravado em `motivo_nao_se_aplica`: ao mudar a frase de uma opção, pedidos antigos
  continuam com a frase que o cliente tocou.
