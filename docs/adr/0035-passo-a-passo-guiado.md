# 0035. Passo a passo guiado no painel (cadastro de cliente)

Status: aceita

## Contexto

O painel está quase pronto, mas quem abre o cadastro de cliente pela primeira vez precisa adivinhar o que é obrigatório, para que servem
as etiquetas e o contato, e como a importação por planilha funciona. A explicação precisa estar na própria tela, sem exigir
comunicação do operador nem um manual à parte.

## Decisão

- **Tour com destaque**: o componente `app-tour` (`shared/tour.ts`) escurece a tela toda e deixa à vista só o elemento do passo, num
  retângulo (serve para quadrados) ou num círculo (`forma: 'circulo'`, para alvos pequenos como o botão de ajuda), com um balão que
  explica. O escurecimento é a `box-shadow` enorme da própria caixa de destaque, que acompanha o alvo (rolagem e redimensionamento
  incluídos). Um bloqueio transparente impede cliques na tela de trás.
- **Só o contador** vê o passo a passo (o painel é só dele; o cliente final tem a página própria, ADR 0001).
- **Primeiro acesso e botão de ajuda**: `app-tour-ajuda` põe o "?" redondo no cabeçalho da tela e abre o passo a passo sozinho na
  primeira vez em que a tela fica pronta. Ele é marcado como visto **ao abrir** (não ao terminar): quem pula, fecha com Esc ou sai no
  meio não o recebe de novo, e o botão de ajuda reabre quando quiser.
- **Abrangência inicial**: o cadastro de cliente novo (`/clientes/novo`, 5 passos) e a importação por planilha (`/clientes/importar`,
  4 passos), cada um com a sua marca. Na importação, os passos das colunas e dos botões só têm alvo depois de escolher o arquivo; sem
  alvo na tela o balão aparece no centro, com tudo escurecido, e explica o que vem a seguir.
- **Modelos**: a lista (`/modelos`, 4 passos: `modelos-lista`) e o editor. O editor tem duas fases, cada uma com o seu passo a passo:
  "por onde começar" no modelo novo (`modelo-novo`, 4 passos) e, ao escolher o caminho (ou ao abrir um modelo existente), o editor
  em si (`modelo-editor`, 8 passos). É o mesmo `app-tour-ajuda`, com `tourId` e `passos` trocados quando a fase muda: cada id tem a
  sua própria abertura automática. Modelos da biblioteca (somente leitura) não têm passo a passo.
- **Minha conta, Configurações e Assinatura** (`minha-conta` 5 passos, `configuracoes` 6, `assinatura` 5 ou 6): os alvos são os próprios
  cartões (`data-cartao`, que o `SectionCard` já expõe; na Assinatura, `data-tour`). O passo do pagamento da Assinatura só entra na
  lista para administradores e quando o ambiente tem a chave do Asaas, porque é o único caso em que o cartão existe. Nas Configurações
  o primeiro passo avisa que só administradores alteram.
- **Solicitações**: a lista (`solicitacoes-lista`, 5 passos), a nova solicitação (`solicitacao-nova`, 7 passos; o botão de ajuda some
  depois de criada, quando a tela vira o link para copiar) e a solicitação aberta (`solicitacao`, 5 ou 6 passos). Nesta, o passo dos
  lembretes só entra quando a solicitação tem lembretes, e os passos das ações e dos itens valem também para solicitações concluídas ou
  encerradas, só com menos botões.
- **Demais telas do contador**: Hoje (`hoje`), Clientes (`clientes-lista`), edição de cliente (`cliente-editar`), Recorrências
  (`recorrencias`), Equipe (`equipe`) e modelo da biblioteca, só para leitura (`modelo-leitura`). Com isso todas as telas do painel têm
  passo a passo, menos as de segurança e as de fora do painel (abaixo). O Hoje muda com o que a tela mostra: conta nova (boas-vindas),
  conta com movimento (números e pendências) e, com o checklist de primeiros passos à vista, um passo a mais; e o passo do menu
  lateral só existe no computador, porque no celular o menu é uma gaveta fechada. As Recorrências só têm o passo da lista quando já
  existe alguma. Na edição de cliente, os passos de pedir documentos e de arquivar só entram quando valem para aquele cliente.
- **Telas sem passo a passo, de propósito**: a ativação da verificação em duas etapas (a própria tela já numera os três passos e é
  um fluxo de segurança, que não deve ter um balão por cima do QR e dos códigos), as telas de entrada (entrar, cadastrar, recuperar
  senha, confirmar e-mail, aceitar convite), os documentos legais e o painel do operador. Nenhum passo a passo aponta para dentro de
  uma janela modal (`<dialog>`), que fica numa camada acima de qualquer coisa que a página desenhe; os formulários em janela (nova
  recorrência, trocar senha) são explicados pelos próprios textos de apoio.
- **Posição do balão**: embaixo do destaque se couber, senão em cima, senão ao lado (alvo alto, como um cartão grande), alinhado ao
  topo dele; só em último caso no pé da janela, por cima do alvo.
- **Passos em dados**: cada passo tem `alvo` (um seletor CSS, normalmente o atributo `data-tour`), `forma`, `titulo` e `texto` (chaves de
  tradução em `tour.*`). Uma tela nova ganha passo a passo com uma lista de passos, os `data-tour` nos alvos e uma linha de
  `<app-tour-ajuda>`.
- **Acessibilidade**: o balão é um `role="dialog"` com `aria-modal`, nomeado pelo título e descrito pelo texto; o foco vai para ele a
  cada passo (o leitor de tela lê o conteúdo), o Tab fica preso nos botões do balão, Esc fecha e, ao fechar, o foco volta ao botão de
  ajuda. Sem `prefers-reduced-motion` o destaque desliza entre os passos; com ele, troca direto (regra global do Anil).
- **Onde fica a marca de "visto"**: `localStorage` (`temandei.tour.<id>`), por navegador, como o "dispensar" do checklist de primeiros
  passos antes de ele ir para a conta. Sem armazenamento disponível o passo a passo **não** abre sozinho (melhor do que abrir a cada
  visita); o botão de ajuda continua funcionando.

## Alternativas descartadas

- **Biblioteca de tour** (Shepherd, Driver.js, Intro.js): dependência nova para uma caixa, um balão e três botões; o estilo teria de
  ser refeito nos tokens do Anil e o foco/leitor de tela, conferido de qualquer forma.
- **Gravar o "visto" na conta**: faria o tour valer em qualquer aparelho, mas exige coluna, endpoint e migração. Fica para quando houver
  vários passos a passo (como foi com o checklist).
- **Vídeo ou página de ajuda**: sai da tela, e a pessoa tem de relacionar o que viu com o que está fazendo.

## Consequências

- Todo fluxo de ponta a ponta que passa por essas duas telas chega com o passo a passo "visto" (`e2e/sem-tour.mjs`), senão o bloqueio
  cobriria os cliques; só `e2e/flow-tour.mjs` o vê de verdade.
- Trocar o texto, a ordem ou o `data-tour` de um alvo exige rever o passo correspondente; se o alvo some, o passo vira um balão central
  em vez de quebrar.
- Quem limpa os dados do navegador, ou entra por outro aparelho, vê o passo a passo de novo uma vez.
