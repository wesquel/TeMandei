Anil é o sistema de design para plataformas de dashboard: escuro por padrão, construído sobre azuis profundos e navy, com tipografia Roboto e cantos levemente arredondados. Dados em primeiro plano, cor com propósito.

## Princípios

- **Dados primeiro.** O número é o herói da tela. Use `kpi` para o valor, `text-muted` para o contexto, e nada de ornamento ao redor.
- **Cor com propósito.** O azul (`primary`, `blue-600`) marca ação e seleção. Verde, âmbar e vermelho só aparecem para status — sempre acompanhados de palavra, ícone ou sinal.
- **Preciso, não rígido.** Cantos de 4px em controles (`radius-sm`) e 6px em cards (`radius-md`): arredondados, mas pouco.
- **Escuro por padrão.** O tema `dark` é a identidade; o tema `light` existe para impressão, ambientes claros e preferência do usuário.

## Conteúdo e tom

- Português do Brasil, frases curtas, tratamento por "você" quando for preciso falar com o usuário.
- Títulos e botões com só a primeira letra maiúscula: "Novo relatório", "Pedidos recentes".
- Botões com verbo: "Exportar", "Ver todos", "Salvar alterações".
- Números no padrão pt-BR: `R$ 128.430,00`, `4.812`, `2,8%`, datas `17/10/2026`.
- Variações sempre com sinal e referência: "+12,4% vs. mês anterior".
- Sem emoji na interface.

## Cor

A paleta de origem — `blue-600` #0013B7, `indigo-700` #1B2585, `navy-800` #212652, `ink-850` #1F2133, `graphite-800` #292A33 — foi estendida para baixo com `ink-950` e `ink-1000`, e para cima com `blue-500` e `blue-300` (azuis legíveis sobre o escuro).

Use sempre os tokens semânticos, nunca a paleta crua, em componentes:

| Papel | Token | Escuro | Claro |
| --- | --- | --- | --- |
| Fundo da página | `bg` | `ink-950` | #F4F5FA |
| Card / painel | `surface` | `ink-850` | #FFFFFF |
| Input, cabeçalho de tabela, hover | `surface-2` | `graphite-800` | #EEF0F7 |
| Barra lateral, destaque | `surface-brand` | `navy-800` | #E8EAFB |
| Ação principal | `primary` + `on-primary` | `blue-500` | `blue-600` |
| Link, valor em destaque | `primary-text` | `blue-300` | `blue-600` |
| Seleção | `primary-soft` | #262C66 | #E6E8FB |

- Texto principal em `text`, secundário em `text-muted` — ambos ≥5,6:1 sobre `bg`, `surface`, `surface-2` e `surface-brand` nos dois temas.
- `border` é só decorativa (cards, linhas). Controles usam `border-strong` (≥3:1).
- Status: `success`, `warning`, `danger`, `info`, cada um com seu `-soft` para fundos de badge e alerta. Nunca dependa só da cor.
- Gráficos: `chart-1` (azul da marca) para a série principal, depois `chart-2` ciano, `chart-3` âmbar, `chart-4` lilás; `chart-5` cinza para período anterior/comparação. Máximo de 5 séries por gráfico.
- Evite degradês. Blocos de cor sólida, como na paleta.

## Tipografia

Tudo em **Roboto** (Google Fonts, pesos 300/400/500/700); códigos e IDs em **Roboto Mono**.

- Títulos: `display` (36px, título da página), `h1` 28px, `h2` 22px, `h3` 18px — todos peso 500.
- Dados: `kpi` 32px/700 e `kpi-sm` 24px/700, sempre com `font-variant-numeric: tabular-nums`; `mono` para IDs.
- Texto: `body` 15px, `body-sm` 13px (tabelas), `label` 14px/500 (botões, abas, menus), `caption` 12px (legendas), `overline` 11px/500 em maiúsculas com 0,08em (grupos de menu e cabeçalho de tabela).
- Peso 700 só em números de KPI. Títulos usam 500.

## Espaço e layout

- Grade de 4px: `space-1` 4 · `space-2` 8 · `space-3` 12 · `space-4` 16 · `space-5` 20 · `space-6` 24 · `space-8` 32 · `space-12` 48.
- Layout do dashboard: barra lateral de 240px em `surface-brand`, conteúdo com gap de `space-6` entre cards e `space-8` entre seções.
- Linha de KPIs no topo (3 ou 4 `StatCard`), depois gráfico principal (2/3) + card de apoio (1/3), depois tabela.

## Forma, borda e elevação

- `radius-sm` (4px): botões, inputs, badges, abas. **Botões nunca são pílulas.**
- `radius-md` (6px): cards, alertas, menus. `radius-lg` (10px): modais. `radius-full`: só avatares e pontos de status. `radius-xs` (2px): barras de gráfico.
- Cards: borda `border` + `shadow-sm`. Menus e tooltips: `shadow-md`. Modais: `shadow-lg`.

## Estados e interação

- Foco: anel sólido de 2px em `focus` com 2px de afastamento, em todo elemento interativo.
- Hover: `primary-hover` no botão primário; `surface-2` em linhas, botões secundários e itens de menu.
- Desabilitado: 45% de opacidade, cursor `not-allowed`.
- Transições de 150ms em cor e fundo; sem animações decorativas.

## Iconografia

- **Material Symbols Outlined** (Google Fonts), traço 400, sem preenchimento; preenchido (`fill`) só no item ativo do menu.
- 20px em menus e texto, 18px dentro de botões e inputs, 24px em destaques.
- Ícones herdam a cor do texto ao lado. Use o componente `Icon` com o nome do símbolo (`dashboard`, `payments`, `trending_up`…).
- Sem logotipo definido ainda: o nome "Anil" em Roboto 700 ao lado de um quadrado `primary` com `radius-sm`.

## Componentes

`Button`, `Input`, `Badge`, `Card`, `StatCard` (com `Sparkline`), `DataTable`, `Tabs`, `Alert`, `NavItem`, `ProgressBar` e `Icon`, no namespace `window.Anil`. O card **DashboardExemplo** mostra a composição de referência de uma tela completa.
