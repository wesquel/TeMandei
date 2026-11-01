# Melhorias futuras

Ideias já analisadas e **não feitas**, fora da Fase B (nuvem). Cada item diz o problema, o que fazer e uma estimativa. A ordem dentro de
cada bloco é a de prioridade sugerida. Quando um item for feito, marque aqui como feito.

---

## 1. Tela de modelos (`/modelos/novo` e `/modelos/:id`): tornar a criação rápida — FEITO (18/10/2026, ADR 0027)

> **Feito:** entregas C, A, B, E e D. Itens de base em `item_base` (V18, ~60 itens, **revisão de contador pendente**), `item_proprio`,
> endpoints `/api/modelos/itens-base` e `/api/lembretes/previa`, editor novo e `?modelo=` na nova solicitação. Medido: de 31 campos e
> 3.000 px para uma tela de escolha; um modelo IRPF de 11 itens ocupa ~1.800 px já com os lembretes legíveis. Teste: `e2e/flow-templates.mjs`.
> O texto abaixo fica como registro da análise.

**Problema (usabilidade, não velocidade):** hoje, para um modelo útil com 6 itens, a pessoa faz umas 30 interações e rola mais de
3.000 px. A página abre com 31 campos; os 6 lembretes padrão ocupam ~900 px antes do primeiro item; cada item vem aberto com 8 campos
(a maioria opcional); "Novo modelo" ignora a biblioteca; Salvar fica no fim da página; depois de salvar ainda é preciso ir a outra
tela para pedir os documentos. **Meta: criar um modelo em cerca de 1 minuto, partindo de algo pronto e digitando o mínimo.**

Observações da análise (18/10/2026):
- O "Voltar" sem seta existe em `template-edit-page`, `client-form-page` e `client-import-page`; só `request-detail-page` e
  `simulation-page` usam `.back-link` com `arrow_back`.
- Lembretes confusos: "Contar a partir de" + "Dias" com número negativo (`-1` = um dia antes); seis cartões iguais sem frase que
  explique; ordem não cronológica e sem validação de repetidos; a tela não conta as regras reais (só dia útil, janela de horário do
  escritório, recua fim de semana para a sexta quando é antes do prazo, limite de 5 por contato por semana, para ao concluir);
  "Avisar o contador" não diz que é o passo que avisa quando o cliente segue em silêncio.
- A biblioteca de 35 itens (V5/V9, com passo a passo, "por que pedimos", exemplo e opções de "não se aplica") só serve dentro dos
  modelos prontos; não dá para pegar um item avulso.

### Plano (ordem de entrega sugerida: C, depois A e B juntas, depois E, por fim D)

| Entrega | O que é | Tempo |
|---|---|---|
| **C. Itens de base** | Tabela `item_base` (migração) com os itens da biblioteca sem repetição, mais os que faltarem (uns 40 a 60), marcados "a revisar por contador". Endpoint `GET /api/modelos/itens-base?categoria=&busca=`. Depois: "Salvar este item nos meus itens" (biblioteca própria do escritório). | ~10 h + revisão do contador |
| **A. Partir de algo pronto** | Tela abre com "Partir de um modelo da biblioteca / Copiar um dos meus / Em branco". Escolher a categoria traz prazo, lembretes e uma lista sugerida de itens **já marcada** (a pessoa desmarca). Lembretes ficam em **uma linha-resumo** com predefinições (Sem lembretes, Suave, Padrão, Intensivo) e "Personalizar". | ~8 h |
| **B. Adição rápida e itens compactos** | Linha de adição no topo (digita, vê sugestões da biblioteca e dos itens que o escritório já usou, Enter e o item entra completo; o foco fica na linha). **Colar uma lista** (uma linha = um item, tipo Arquivo e obrigatório por padrão). Janela da biblioteca de itens com busca, filtro e várias marcas. Cada item vira uma linha (arrastar, título editável ali, tipo, obrigatório ligado/desligado, menu "⋯" com duplicar/remover/mais opções); instrução, "por que", exemplo, sensível e "não se aplica" em "Mais opções" (selo discreto quando falta instrução). Marcar vários e mudar obrigatório/opcional ou apagar. | ~12 h |
| **E. Fechar o fluxo** | Barra fixa no rodapé com Salvar (Ctrl+Enter), **"Salvar e pedir agora"** (abre a nova solicitação com este modelo), rascunho guardado no navegador, aviso de alterações não salvas, erro dentro do item que o causou e rolagem até o primeiro erro, prévia "Como o cliente vê", `app-back-link` (seta + texto) nas três telas. | ~5 h |
| **D. Lembretes legíveis** | Ao personalizar, cada passo é uma frase editável ("[2] dias depois da criação", "no dia do prazo", "[1] dia antes do prazo"), sem negativo; internamente continua `ref`/`dias` (a API não muda); ordem cronológica; último passo "Se ainda não respondeu, avisar você"; **prévia com datas reais** ("criando segunda 19/10 com prazo 26/10, saem em…") por um endpoint de prévia que reaproveita o `ReminderPlanner` (sem duplicar a regra de dia útil no navegador); nota fixa com as regras. | ~8 h |

Total: ~43 h + revisão dos itens de base.

**Decisões pendentes do usuário:**
1. Itens de base: biblioteca global curada por nós (recomendado) ou cada escritório monta a sua?
2. Quem revisa os ~40 a 60 itens novos (rascunho por mim, revisão de contador)?
3. A lista sugerida por categoria já vem marcada (recomendado, menos cliques) ou desmarcada?
4. "Salvar e pedir agora" faz sentido, ou salvar só salva?

**Cuidados ao implementar:** manter os seletores do `flow-office` (`#item-tipo-8`, chips do modelo "fatura") e do `flow-requests`, ou
ajustá-los junto; medir antes e depois (altura da página, nº de campos, tempo com 30 itens); novo fluxo e2e (criar do zero com item da
biblioteca, lembrete personalizado e prévia, conferir na página do cliente).

---

## 1b. Telas Configurações e Segurança: alinhar ao resto do painel — FEITO (18/10/2026, commit 4cc1005)

**O que destoa (análise de 18/10/2026, com capturas):**
- **Largura:** as duas usam `page--narrow` (coluna de ~680 px centralizada), enquanto Assinatura, Equipe e Solicitações usam a largura
  inteira alinhada à esquerda. Ao navegar pelo menu "Conta" o conteúdo pula de lugar e sobra um vazio de ~200 px à esquerda.
  (`page--narrow` também é usada em cliente, modelo e ativar 2FA: definir uma regra única: formulário curto = estreito; páginas de
  gestão = largura inteira.)
- **Configurações:** um cartão gigante junta três temas (Escritório, Lembretes e e-mails, Arquivos), separados só por um `h2` colado no
  texto de ajuda de cima, com **um único Salvar no fim**; depois vêm Logo, Equipe e Cancelar em cartões separados. O cartão "Equipe"
  só repete o item do menu. O fuso aparece cru (`America/Sao_Paulo`); a retenção é um número solto com uma dica de 4 linhas; o texto
  de ajuda é pequeno, longo e em cinza fraco. O cancelamento (zona de perigo) fica grande demais para algo raro.
- **Segurança:** o primeiro cartão (2FA) **não tem título** (os outros têm); "Ativar verificação em duas etapas" é um botão azul de
  largura total, e "Alterar a senha"/"Encerrar todos os outros" são botões contornados de largura total (no resto do painel os botões
  têm largura própria); as linhas de aparelhos ficam recuadas e desalinhadas com o título do cartão; o IP aparece como
  `0:0:0:0:0:0:0:1`; o último acesso é data e hora crua. "Avisos por e-mail" mistura **dois modelos de salvar** (checkbox salva na
  hora com aviso; o resto precisa de botão).
- **Organização:** "Segurança" mistura o que é **pessoal** (senha, 2FA, aparelhos, avisos) e o menu "Conta" mistura o que é do
  **escritório** (Equipe, Assinatura, Configurações) com o que é da pessoa (Segurança). Não há onde editar o próprio nome nem ver se o
  e-mail está confirmado.

**Plano (~12 h):**

| Entrega | O que é | Tempo |
|---|---|---|
| 1. Layout padrão | Regra de largura única; cada tema em **seu cartão**, com título, descrição curta e **o próprio botão Salvar** (ativo só quando algo mudou, aviso de alterações não salvas); mesmo modelo de salvar em toda tela; botões com largura própria (largura total só no celular). | ~3 h |
| 2. Configurações | Três cartões (Escritório, Lembretes e e-mails, Arquivos) com Salvar em cada um; fuso em português com busca ("Brasília, UTC−3"); retenção com opções prontas (30, 60, 90, 180, 365 dias) e "outro"; dicas curtas, com o detalhe em "Saiba mais"; Logo com prévia e remover no mesmo cartão; **sair o cartão "Equipe"**; cancelamento recolhido numa "zona de perigo" no fim. | ~4 h |
| 3. Minha conta | Página própria `/minha-conta` (a rota `/seguranca` redireciona para ela): **Perfil** (nome, e-mail com selo "confirmado/pendente"), **Segurança** (2FA com título, selo ligado/desligado e botão; "Alterar senha" abre um formulário/janela em vez de ocupar a página; aparelhos), **Avisos por e-mail** (chaves liga/desliga, salvas pelo botão do cartão). Menu em dois grupos: **Escritório** (Equipe, Assinatura, Configurações) e **Minha conta**. | ~4 h |
| 4. Detalhes | Aparelhos: "este computador" no lugar do IP de loopback, IP só quando for externo, "há 5 min" em vez de data crua; foco e rolagem ao primeiro erro; e2e (`flow.mjs`, `flow-account.mjs`, `flow-lifecycle.mjs` e `flow-office.mjs` usam esses textos e seletores). | ~1 h |

**Decisões do usuário (18/10/2026):**
1. **Criar a página "Minha conta"** (não só renomear Segurança). O menu passa a ter dois grupos: **Escritório** (Equipe, Assinatura,
   Configurações) e **Minha conta**.
2. **O cartão "Equipe" sai de Configurações de vez** (o acesso é só pelo menu).
3. **Salvar com botão por cartão** (não salvar automático): cada cartão tem o próprio Salvar, ativo só quando algo mudou, e o mesmo
   modelo vale para todas as telas. Os avisos por e-mail também passam a ter o botão do cartão.

Sem decisões em aberto neste bloco: pode ser implementado quando for a vez.

---

## 2. Pendências de produto antes de um piloto real

- **Revisão externa:** advogado nos textos legais (hoje rascunho) e contador nos modelos; preços e limites dos planos são provisórios.
- ~~**Backup agendado**~~ — feito: `make backup-agendar` (Agendador de Tarefas, rotação 7 diários + 4 semanais, `COPIA=` para fora da
  máquina) e `restore-office` (devolve um escritório só, com simulação, transação única e arquivos). **Falta você rodar `make backup-agendar`
  uma vez** (não instalei a tarefa na sua máquina) e escolher o destino da cópia externa. Runbook: `docs/runbooks/backup-e-restauracao.md`.
- **HEIC em iPhone de verdade:** só a assinatura do arquivo e o fluxo emulado foram testados.
- ~~**Troca de e-mail pela tela**~~ — feito (Minha conta, V17).
- **Plano de incidente:** preencher contatos, advogado e encarregado (hoje entre colchetes) e ensaiar o cenário "link vazado".

## 3. Pequenas lacunas conhecidas

Feitas em 19/10/2026 (exceto a última):

- ~~E-mail ao operador na lista de espera; texto de LGPD no formulário da landing~~ — `temandei.operator.email` (cada pessoa NOVA avisa o
  operador; repetida e robô não) e aviso de LGPD ao lado do consentimento, com link para a política.
- ~~"Dispensar" o checklist só no navegador~~ — agora fica na conta (`usuario.checklist_dispensado`, V19; quem já tinha dispensado no
  navegador é migrado sozinho). **O onboarding só chegar a quem já era administrador na hora** ficou **por decisão**: o administrador que
  entra depois recebe os passos seguintes (a avaliação é feita a cada passo), não a sequência inteira desde o dia 0.
- ~~Ícones no pacote da `client-page`~~ — `icons.client.ts` gerado só com os 36 ícones que ela cita (o `angular.json` troca `icons.ts` por ele
  no build dela): 287 kB → 250 kB sem compressão (74,5 → 68 kB transferidos).
- ~~Rastros de exceção de erro de banco com valores de linha~~ — o `SharedExceptionAdvice` responde 500 genérico e registra só a classe,
  a causa e o SQLState (teste `DatabaseErrorLoggingTest`). Erros de banco dentro dos jobs já só registravam a classe.
- ~~Combobox só em cliente e etiqueta~~ — modelo (nova solicitação, recorrência e "copiar um modelo") agora usa `app-model-combobox`. Os
  selects restantes (contato, fuso, retenção, horários, situação, papel) têm poucas opções e ficam nativos de propósito.
- ~~Proteção do "último administrador ativo" sem teste~~ — era alcançável (dois administradores se desativando ao mesmo tempo, sem trava).
  `countActiveAdmins` agora trava as linhas (`FOR UPDATE`) e há teste de concorrência (6 rodadas).
- **Falta:** dispensar item pelo escritório. Hoje só o cliente marca "não se aplica"; quando ele enviou quase tudo e some, o escritório só consegue encerrar
  a solicitação inteira ou esperar. Permitir que o escritório dispense um item pendente (com motivo, na trilha) deixaria a solicitação completa e
  concluível (ADR 0034, "Alternativas descartadas"). Pede uma transição nova na máquina de estados do item (`PENDENTE → NAO_SE_APLICA` pelo escritório).
- **Falta:** imagem de pré-visualização para compartilhar links (WhatsApp, redes). O endereço já se sabe (`https://temandei.com.br`, ADR 0029) e a landing já tem `og:url` e `canonical`; falta criar a imagem (`og:image`, 1200×630) e publicá-la no domínio.

## 4. Qualidade que ainda não foi coberta

- ~~Testes de componente do Angular~~ — feito: Vitest + jsdom (`make front-test`, dentro do `make check`), 48 testes em 8 arquivos
  (combobox, chips, cartão de configuração, passos do onboarding, lembretes, linha de item, busca/colar lista e formatos). Os demais
  componentes ainda só têm cobertura de e2e.
- ~~Acessibilidade automática~~ — feito: `e2e/flow-a11y.mjs` (axe-core, WCAG 2.x A/AA) em ~25 telas e janelas, nos temas claro e escuro. Achou e
  corrigiu 2 problemas reais (contraste do item ativo do menu no escuro e "rótulo no nome" do indicador de etapas do cliente).
- **Falta (precisa de pessoa):** auditoria com leitor de tela de verdade (NVDA/VoiceOver); o axe só pega o que máquina pega.
- Repetir o k6 fora da máquina de desenvolvimento: os números de estresse (25 clientes) são pouco confiáveis ali.
- Ensaio completo do plano de incidente de 24 horas (entra no checklist da Fase B).
