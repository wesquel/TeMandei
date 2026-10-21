# 0015. Design system Anil no lugar do design system anterior

Status: aceita (substitui a regra de interface baseada em `design system/`)

Toda a interface (painel, página do cliente final e landing page) passou a usar o **Anil** (`anil-design-system/`): escuro
por padrão, azuis profundos e navy, Roboto, cantos de 4 px em controles e 6 px em cards, dados em primeiro plano. A pasta
`design system/` (papel quente, verde-folha, Figtree) continua no repositório só como referência histórica e não é mais usada.

## Como entrou no código

- **Tokens e componentes:** `frontend/shared/design/anil/tokens.css` e `components.css` são cópias do Anil (o
  `components.css` sem os `@import` do Google Fonts). As telas usam as classes `an-*` dos componentes do Anil (`an-btn`,
  `an-input`, `an-badge`, `an-card`, `an-table`, `an-tabs`, `an-alert`, `an-nav`, `an-sidebar`, `an-progress`, `an-stat`).
  Os componentes do Anil são React; como o produto é Angular, usamos o mesmo CSS e a mesma estrutura de HTML.
- **Extensões:** `extensions.css` guarda só o que o produto precisa e o Anil não traz (layout das telas, lista de itens,
  envio de arquivos, entrada no sistema, página do cliente), escrito com os tokens e as regras do Anil. Antes de criar algo,
  procure no Anil.
- **Nada de fora:** o `bundle.css` do Anil importa Roboto e Material Symbols do Google Fonts. Aqui a Roboto vem do
  `@fontsource` (hospedada no projeto) e os ícones são **SVGs do Material Symbols Outlined** gerados por
  `npm run icons` (`tools/gen-icons.mjs`) a partir de `@material-symbols/svg-400`: só os ícones usados entram no pacote, e o
  item ativo do menu usa o desenho preenchido, como o Anil pede. Isso mantém a regra "sem requisições a domínio externo".
- **Tema:** escuro é o padrão; o claro existe para ambientes claros e preferência de quem usa. O botão fica no cartão do
  usuário (painel), no topo da página do cliente e no cabeçalho da landing; a escolha fica no navegador (`temandei-tema`) e o
  `theme-init.js`, carregado no `<head>`, aplica o tema antes de a página aparecer.
- **Status:** pendente = aviso (âmbar), enviado = informação (azul-claro), aceito = sucesso (verde), correção pedida = perigo
  (vermelho), não se aplica = neutro. O selo ganha um ponto (`an-badge-dotted`) e sempre traz a palavra.

## O que mudou de comportamento

- O painel "Hoje" passou a ter o endereço `/hoje` (a raiz do painel redireciona para ele).
- A barra de progresso é a contínua do Anil (antes eram segmentos por item).
- Campos têm 40 px de altura (antes 48 px) e botões `md` 40 px, `lg` 48 px (nas ações principais da página do cliente e da
  landing). O texto base é 15 px.
- A `client-page` aumentou cerca de 5 KB (gzip) por causa do novo CSS; segue dentro do orçamento (`make measure`).

## Consequências

- Os testes de e2e usam os seletores do Anil (`.an-badge`, `.an-nav`, `.an-sidebar`, `.an-tabs`).
- Novos componentes do Anil (por exemplo `Sparkline` nos cartões de número, gráficos com `chart-1` a `chart-5`) entram quando
  a tela precisar, pelo mesmo caminho: copiar o CSS e a estrutura para `shared/design/anil`.

## Convenções de formulário (painel)

- **A dica fica abaixo do campo.** No HTML a `.an-field-hint` pode vir antes ou depois do controle: o CSS a põe sempre por
  último (`order`). Assim, em campos lado a lado (`.grid-2`, `.grid-3`, que alinham pelo topo), rótulos e controles ficam na
  mesma linha com ou sem dica.
- **Item solto ao lado de campos** (checkbox, botão): `.field-aside` o alinha com o controle (abaixo do rótulo);
  `.field-aside--stack` para uma pilha de checkboxes. Nada de `align-self`/`style` na tela.
- **Rótulos curtos.** Explicação vai na dica, não no rótulo (ex.: "Dias" + "Use número negativo para contar antes do prazo").
- **Senha sempre com o "olho":** `<app-password-input inputId="senha" formControlName="senha" autocomplete="…" [icon]="true">`
  (login, cadastro, convite, segurança). Mostra e esconde sem tirar o foco, avisa o estado com `aria-pressed` e funciona como
  um input comum nos formulários reativos. Como o botão se chama "Mostrar senha", os testes buscam o campo com
  `getByLabel('Senha', { exact: true })`.
- Campo de arquivo e campo de etiquetas seguem a mesma altura dos demais (40 px).
