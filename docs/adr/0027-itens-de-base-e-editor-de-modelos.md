# 0027. Itens de base, editor de modelos rápido e "Minha conta"

Status: aceita

## Itens de base (catálogo global)

- `item_base` é uma tabela **global, só de leitura para a aplicação** (`REVOKE INSERT, UPDATE, DELETE, TRUNCATE` para `temandei_app` e
  `temandei_system`): o conteúdo muda por migração, nunca em tempo de execução. Traz os itens da biblioteca (V5/V9) sem repetição mais os
  que faltavam (cerca de 60 no total), cada um com passo a passo, "por que pedimos", exemplo e opções de "não se aplica".
- **Decisões:** catálogo curado por nós (não cada escritório montando o seu); rascunho escrito por mim, **revisão de contador pendente**
  (todo item vem `revisado_por_contador = false` e a tela avisa); a lista sugerida de cada categoria já vem **marcada**; "Salvar e pedir
  agora" existe.
- `item_proprio` (com RLS, título único por escritório sem diferenciar maiúscula) guarda o que o escritório salvou. A busca
  (`GET /api/modelos/itens-base`) junta, sem repetir título e nesta ordem, **guardados > já usados nos modelos do escritório > base**; ignora
  acento e maiúscula e exige cada palavra no título ou na instrução.

## Editor de modelos

- Abre perguntando **por onde começar**: categoria (traz prazo, lembretes e a lista sugerida marcada), copiar um modelo ou em branco.
- Itens entram por uma **linha de adição rápida** (combobox: sugestões da biblioteca e dos itens já usados, Enter), por **colar uma
  lista** ou pela **janela da biblioteca** (busca, filtro, várias marcas). Cada item é uma linha; instrução, "por que", exemplo, sensível e
  "não se aplica" ficam em "Mais opções".
- **Lembretes legíveis:** a API continua `ref` + `dias` (negativo = antes do prazo), mas a tela fala "2 dias antes do prazo". A **prévia
  de datas** é calculada pelo servidor (`POST /api/lembretes/previa`) com o mesmo `ReminderPlanner` que cria os lembretes de verdade;
  o navegador **não repete** a regra de dia útil, janela de horário e fuso.
- Barra fixa com Salvar (Ctrl+Enter) e **Salvar e pedir agora** (abre `/solicitacoes/nova?modelo=`); rascunho de modelo novo em
  `localStorage` (oferecido ao voltar, nunca aplicado sozinho); aviso de alterações não salvas (`canDeactivate`); erro dentro do item com
  rolagem e foco no primeiro; "Como o cliente vê" com as mesmas classes da página do cliente.
- Enter num campo de texto **não** salva o formulário (só os botões e Ctrl+Enter).

## Minha conta e Configurações

- `/minha-conta` (a rota `/seguranca` redireciona) separa o que é da pessoa (perfil, e-mail com selo, 2FA, senha, aparelhos, avisos) do
  que é do escritório (menu em dois grupos: Escritório e Minha conta). O cartão "Equipe" saiu de Configurações.
- **Um modelo só de salvar:** cada cartão tem o próprio botão Salvar, ativo apenas quando algo mudou, e a tela avisa de alterações não salvas.
- Trocar o e-mail pela tela manda o link ao **endereço novo** (`token_conta` do tipo `TROCAR_EMAIL`, com o e-mail novo guardado ao lado do
  hash) e só troca depois do clique; a senha atual é exigida e o endereço antigo é avisado.

## Cliente e contatos

- Na edição do cliente os contatos são **cartões**: resumo (quem é, e-mail, telefone formatado, por onde é avisado e os selos "Principal",
  "E-mail devolveu" e "Não quer mensagens"), edição no próprio cartão e confirmação antes de remover. O formulário de contato novo só abre
  quando a pessoa pede (ou quando o cliente ainda não tem nenhum).
- **O contato principal é um botão de rádio** (`role=radiogroup`): marcar um desmarca o anterior na hora, antes da resposta do servidor,
  e a tela volta atrás se o servidor recusar. A ordem dos cartões não muda ao trocar o principal.
- Os campos de contato (`app-contact-fields`) têm erro por campo (e-mail com cara de errado, telefone sem DDD, contato sem e-mail nem
  telefone, canal sem o dado que ele usa) e o canal acompanha o que foi preenchido. O mesmo formulário serve ao primeiro contato do
  **cliente novo** (opcional, na mesma tela), a adicionar e a editar.
- Os dados do cliente (nome e etiquetas) ficam num `app-section-card` com Salvar só quando algo mudou e aviso de alterações não salvas
  (também em `/clientes/novo`). Arquivar saiu do meio da tela para uma seção recolhida no fim; cliente arquivado mostra um aviso com
  "Restaurar". O atalho "Nova solicitação" já leva o cliente escolhido (`?cliente=`). Cobertura: `e2e/flow-clients.mjs` (39 verificações).

## Itens da solicitação: obrigatório x opcional

- Obrigatório e opcional eram só uma palavra pequena e cinza no meio de uma linha. Agora a lista tem **duas faixas**, na mesma ordem que o
  cliente vê (obrigatórios primeiro, opcionais depois), cada uma com um cabeçalho: nome, "N de M prontos" e o que significa ("Precisam
  estar aceitos para concluir" / "Não impedem a conclusão"). O cabeçalho só aparece quando existem os dois tipos.
- Cada item ganhou uma **etiqueta ao lado do título**: "Obrigatório" cheia (azul suave) e "Opcional" tracejada e neutra; o número do item
  do opcional também é tracejado. A forma, não só a cor, diferencia (não conflita com as cores de status). O número segue contando de uma
  faixa para a outra. Cobertura: `flow-requests` (3 verificações novas) e `flow-a11y`.

## Painel no celular (até 860 px)

- O menu lateral vira uma **gaveta**: barra no topo (botão do menu, marca e iniciais) e o menu desliza da esquerda. Fechada, fica fora da
  tela e do teclado (`inert` + `visibility`); abre pelo botão, fecha pelo X, pelo fundo, por Esc ou ao escolher uma tela, e o foco volta
  ao botão. Antes, o menu inteiro ocupava mais da metade da primeira tela em toda página.
- Tabelas de lista (solicitações, clientes, modelos, equipe) viram **cartões** abaixo de 700 px (`an-table--stack`, com `data-label` em cada
  dado); as demais (operador, simulador, importação) continuam rolando para o lado.
- No editor de modelos o título do item ocupa a linha inteira e a barra de salvar fica em duas linhas curtas (o "Como o cliente vê" vira só o
  ícone). `e2e/flow-mobile.mjs` confere tudo isso, e o `flow-a11y.mjs` audita lista, editor e gaveta no celular.

## Consequências

- Mudar um item de base é uma migração nova (e uma revisão de contador), não um clique no painel.
- O catálogo é global, então não entra no `excluir_escritorio_definitivo`; só `item_proprio` entra.
