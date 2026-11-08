# TeMandei

Domínio: `temandei.com.br` (registrado; a publicação é a Fase B). Nome e domínio: [ADR 0029](docs/adr/0029-nome-temandei-e-dominio.md).

SaaS que pede, cobra e organiza os documentos que um escritório de contabilidade precisa receber dos clientes.
O cliente final recebe um link sem login; o sistema cobra sozinho só o que falta; o contador acompanha tudo num painel.

- Análise de oportunidade: `contexto/Analise_Coleta_de_Documentos_Contabilidade_v1.1.pdf`
- Plano de desenvolvimento: [PLANO_DESENVOLVIMENTO.md](PLANO_DESENVOLVIMENTO.md)
- Decisões de arquitetura: [docs/adr](docs/adr)
- Design system (Anil): [contexto/anil-design-system/README.md](contexto/anil-design-system/README.md) · decisão em [ADR 0015](docs/adr/0015-design-system-anil.md)

**Regra do projeto:** a nuvem é a última etapa. A Fase A roda toda na máquina local, atrás de portas e adaptadores.
**Regra de interface:** toda tela parte dos componentes e tokens do design system Anil (escuro por padrão, com tema claro).

## Estrutura

```
backend/     Spring Boot 4.1 + Java 25, monolito modular (identity, clients, templates, requests,
             files, notifications, billing, platform) + shared
frontend/    Workspace Angular 22: office-app (painel do contador) e client-page (link do cliente final)
             shared/design/anil: tokens, componentes e extensões do Anil; Roboto e ícones hospedados no projeto
e2e/         Fluxo completo no navegador (Playwright) e auxiliar de código 2FA
docker/      Inicialização do Postgres (papéis do RLS) e Nginx de desenvolvimento
deploy/      Produção: compose, Nginx com HTTPS, scripts do servidor e o montador do .env (docs/runbooks/producao.md; variáveis vêm do GitHub)
docs/adr/    Decisões de arquitetura
```

## Pré-requisitos

JDK 25 (`JAVA_HOME`), Maven 3.9+, Node 24+, Docker Desktop **ligado**, `make`.

## Testar localmente (estado da semana 8)

Até a semana 3 o sistema entrega: **cadastro, login com sessão, 2FA opcional e isolamento entre escritórios (RLS)**
(semana 1); **equipe por convite, clientes com contatos, importação de planilha CSV e modelos de solicitação**
(semana 2); e **solicitações com link para o cliente final, envio de arquivos por URL assinada e a página do cliente
no celular** (semana 3); e **validação dos arquivos pelo conteúdo, aceitar e pedir correção, concluir, download auditado e o painel "Hoje"** (semana 4); e **lembretes automáticos por e-mail, avisos ao escritório, resumo das 8h, e-mail que devolve e recorrência mensal** (semana 5);
e **ZIP e protocolo em PDF, retenção dos arquivos, configurações do escritório (logo, horário dos lembretes) e cancelamento com
exclusão total** (semana 6); e **assinatura com teste grátis, limites por plano, pagamento pelo Asaas, painel do operador e páginas
legais** (semana 7); e **endurecimento (acesso cruzado com e sem o filtro do código, carga, backup com restauração conferida),
onboarding e runbooks** (semana 8); e **esqueci a senha, confirmar e-mail, trocar a senha, aparelhos conectados e desativar usuário**
(semana 9); e **Minha conta, Configurações em cartões com salvar por cartão, troca de e-mail pela tela, itens de base e um editor de
modelos rápido (partir de uma categoria, adição rápida, biblioteca de itens, lembretes legíveis com prévia das datas, "Salvar e pedir
agora")** (semana 9, ADR 0027).

### 1. Subir tudo

```
make up         # Postgres (5432), Mailpit (UI 8025) e gateway Nginx (8000)
make backend    # terminal 1 — API em http://localhost:8080  (derruba antes quem estiver na 8080, para subir sempre; aguarde "Started TeMandeiApplication")
make fronts     # DERRUBA e sobe os 3 fronts em segundo plano, cada um na porta exata:
                #   painel http://localhost:4200 · cliente http://localhost:4201/r/<token> · landing http://localhost:4300
```

`make fronts` serve para qualquer momento em que um front travou, mudou de porta ou ficou duplicado: ele encerra quem
estiver nessas portas (e qualquer `ng serve` ou landing deste projeto que tenha ido parar em outra porta), sobe os três de
novo e só devolve o terminal quando os três respondem (uns 20 s). Os logs ficam em `.run/fronts/<nome>.log`.
`make fronts-stop` derruba os três e `make fronts-status` mostra quem está no ar. Só as portas 4200, 4201 e 4300 são
tocadas: o backend, o Docker e o resto não. Prefere um front em primeiro plano, com o log no terminal? `make front`
(painel) e `make front-client` (cliente) continuam existindo, e `make landing` para a landing.

Conferência rápida: `http://localhost:8080/actuator/health` deve responder `{"status":"UP"}`.

### 2. Percorrer o fluxo à mão (http://localhost:4200)

1. Abra o endereço: você é levado para **Entrar**. Clique em **Criar conta**.
2. Teste uma senha fraca (`1234567890`): deve aparecer "Essa senha é muito comum". Depois use uma senha boa
   (10+ caracteres) e crie a conta.
3. Você entra **direto** na tela inicial: o 2FA não é obrigatório. Aparece o lembrete "Proteja a sua conta".
   Clique em **Sair** e entre de novo: também entra direto.
4. Clique em **Ativar agora** (ou em **Segurança**). A tela mostra o 2FA desativado; clique em **Ativar verificação em duas
   etapas** e escaneie o QR com Google Authenticator, Microsoft Authenticator ou Authy. Recarregar a tela mantém a mesma chave.
   *Sem celular:* copie a **chave** mostrada na tela e rode `node e2e/totp.mjs SUACHAVE` no terminal.
5. Digite o código de 6 dígitos. A tela seguinte mostra **8 códigos de recuperação** (aparecem uma única vez). Marque
   "Guardei os códigos" e clique em **Continuar**: a tela de Segurança passa a mostrar o 2FA **ativado**.
6. **Sair** e entrar de novo: agora ele pede o **código do aplicativo**. Tente repetir o código que você acabou de usar:
   é recusado (cada código só vale uma vez); o código do próximo passo (30 s) entra.
7. Sair e entrar usando **Usar um código de recuperação**: entra uma vez; o mesmo código depois é recusado.
8. Em **Segurança**, desative o 2FA: exige a **senha** e um código (do aplicativo ou de recuperação). Depois disso o login volta a ser direto.
9. Erre a senha 5 vezes seguidas: a conta é bloqueada por alguns minutos ("Muitas tentativas…"), e o tempo cresce a cada nova falha.

### 2b. Percorrer clientes, modelos e solicitações (semanas 2 e 3)

1. **Clientes → Novo cliente**: crie "Padaria Pão Nosso", salve e adicione um contato com e-mail e telefone
   `(11) 91234-5678` (vira `+5511912345678`). Também há **Importar planilha** (CSV: escolha as colunas, veja a prévia,
   valide e importe; repetir a importação não duplica).
2. **Modelos**: a **Biblioteca** traz IRPF 2027, Fechamento mensal, Admissão e Abertura de empresa (somente leitura,
   "a revisar por contador"). Faça uma cópia para editar itens, tipos e ordem e o **texto de ajuda de cada item**: o
   passo a passo (uma linha por passo), o "por que pedimos", um exemplo e as **opções de "não se aplica"** que o cliente
   toca em vez de digitar (por exemplo, "Não sou aposentado nem pensionista" no item do INSS). Os modelos da biblioteca já
   vêm com tudo isso preenchido.
3. **Equipe → convite**: o e-mail do convite aparece no Mailpit (`http://localhost:8025`).
4. **Solicitações → Nova solicitação**: escolha o cliente e o modelo "IRPF 2027". A tela lista os itens do modelo: os
   obrigatórios sempre vão; marque quais **opcionais** o cliente recebe agora (os que ficarem de fora continuam na solicitação,
   para você pedir depois). Crie. A tela mostra o **link do
   cliente** (só aparece agora) com **Copiar link** e **Mandar também pelo WhatsApp** (abre o WhatsApp com a mensagem pronta). A tela
   diz o que a plataforma já faz: o primeiro e-mail com o link sai sozinho (agora, ou no próximo dia útil às 9h) quando o contato
   tem e-mail e os lembretes estão ligados; senão ela pede para você enviar o link.
5. Abra o link (`http://localhost:4201/r/...`) numa **janela anônima** ou no celular da mesma rede (troque `localhost`
   pelo IP do computador): não pede login. A página é uma **fita de etapas em tela cheia**, sem rolagem: cada etapa
   desliza para o lado quando a anterior termina (e volta para o outro lado). O topo tem três blocos, **Boas-vindas ·
   Obrigatórios · Opcionais**; **toque neles** para abrir a folha com todas as etapas e ir direto a uma. Sem nada enviado, o
   link abre nas **boas-vindas** (pelo nome, o que o escritório pede e o prazo) e na explicação dos **obrigatórios**.
   **Começar** leva ao primeiro item, um por vez: envie um PDF (um `.exe` é recusado), responda sim ou não (avança sozinho),
   escreva um texto. Cada item explica **como encontrar** o documento (passos numerados), tem um exemplo e um "Por que
   pedimos isso?" que abre ao tocar. **Não se aplica a mim** mostra os motivos prontos do escritório: um toque e o item
   está resolvido. **Pular por enquanto** segue sem responder. Arraste o dedo para trás (ou use o botão voltar do
   celular) para voltar uma etapa. Ao terminar os obrigatórios vêm o agradecimento e a explicação dos **opcionais**, que
   podem ser pulados ou marcados "Não se aplica a mim"; a última etapa é o **Resumo do envio**. Recarregue a página: se a
   etapa já foi tocada, as explicações não voltam e tudo continua lá.
6. De volta ao painel, abra a solicitação: o andamento e o link em cima e, numa seção própria, os **itens** com as
   respostas e os arquivos (o botão **Histórico** abre a trilha numa janela lateral). **Gerar novo link** pergunta antes e avisa
   que o link atual vai parar de funcionar; **Revogar link** também pede confirmação e bloqueia o acesso (a página do cliente
   passa a dizer "Este link não funciona").
7. Os arquivos ficam em `backend/data/files` (configurável em `temandei.storage.local.root`), com nomes aleatórios.

**Atalho para ver o painel com dados:** `make demo` (com o backend no ar) cria o escritório `demo@temandei.local` /
`Cafe-com-leite-2026` com 8 clientes e 6 solicitações em estados diferentes (aguardando, em andamento, completa,
atrasada). Os links dos clientes aparecem no terminal.

### 2c. Percorrer a revisão e a validação de arquivos (semana 4)

Com `make demo` feito (ou uma solicitação sua):

1. **Validação:** na página do cliente, envie um arquivo de texto renomeado para `.pdf`: aparece "Este arquivo não é um
   PDF de verdade". Um `.xlsx` com macro, um PDF com JavaScript ou com senha e um zip bomb também são recusados, cada um
   com a sua mensagem. Uma foto com GPS sai do servidor sem EXIF (baixe pelo painel e confira).
2. **Hoje (`/`):** números de vencem hoje, atrasadas, para revisar e em andamento, e a lista "Precisa de você" ordenada
   por urgência (atrasadas, depois completas para revisar). **Solicitações** tem os filtros e a busca.
3. **Revisão:** abra uma solicitação completa. Cada arquivo aparece com o tipo (PDF, PNG…), o tamanho e o nome **encurtado**
   (o nome inteiro aparece ao passar o mouse). **Visualizar** abre PDF e imagem na própria tela, sem baixar; **Baixar**
   entrega o arquivo como anexo. Os dois registram no histórico. Em cada item, **Pedir correção** e **Aceitar** (verde) ficam
   juntos no rodapé. **Pedir correção** em um item obrigatório reabre o pedido; na página do cliente o item volta a exigir
   ação, com o motivo. No cabeçalho dos itens, **Aceitar todos os enviados** (verde) e, ao lado e em destaque, **Concluir
   solicitação** (só habilita com tudo obrigatório aceito). O cliente passa a ver "Pedido concluído" e não consegue mais
   enviar.
4. **Itens em acordeão:** cada item abre e fecha ao clicar (fechado, mostra um resumo do que o cliente mandou); **Expandir
   tudo** e **Recolher tudo** no cabeçalho. Os itens **aceitos já vêm fechados** quando você abre a solicitação, e se fecham
   sozinhos ao ser aceitos.
5. **Opcionais:** os que ficaram de fora do pedido aparecem em "Opcionais que você ainda não pediu"; **Solicitar ao cliente**
   o coloca na lista dele. Num opcional que o cliente ainda não enviou, **Tornar obrigatório** faz uma solicitação completa
   voltar a faltar algo. **Avisar o cliente** (em cada item pendente, e "do que falta" no cartão do link) abre a mensagem pronta
   com o que falta: **Enviar por e-mail** (chega no Mailpit, `http://localhost:8025`), **Abrir no WhatsApp** ou **Copiar**.
   O link que o cliente já tem vai na mensagem sem trocar nada (o servidor o refaz a partir de um segredo; no banco continua só
   o hash). **Ver e copiar o link**, no cartão do link, também mostra o atual. Só links criados antes da semana 5 não podem ser
   refeitos: para esses, "Incluir o link" gera um novo (o atual deixa de funcionar).
6. **Histórico** (botão no topo da solicitação): mostra quem baixou ou visualizou cada arquivo, quem abriu a solicitação (no
   máximo uma vez a cada 10 minutos), as recusas e as decisões.

### 2e. Percorrer lembretes e avisos (semana 5)

1. **Lembretes automáticos:** crie uma solicitação (a opção **Enviar lembretes automáticos por e-mail** vem marcada). Na tela dela
   aparece **Lembretes automáticos** com um passo por linha (ao criar, +2 dias, véspera, no prazo, +1, +3) e o que aconteceu com
   cada um. Eles só saem em **dia útil, entre 8h e 20h** (fuso do escritório); o primeiro sai logo, se estiver no horário, e o
   e-mail aparece no Mailpit (`http://localhost:8025`) com **só o que ainda falta** e o link do cliente. **Pausar lembretes** pula
   os passos que vencerem pausados. Quando o cliente termina, os passos que faltavam são cancelados na hora.
2. **Aviso ao escritório:** quando o cliente completa, quem criou a solicitação (e quem mais tiver a opção ligada) recebe
   "terminou de enviar"; às 8h dos dias úteis chega o **resumo do dia** (atrasadas, para conferir, vencem hoje). Cada pessoa liga
   ou desliga os dois em **Segurança → Avisos por e-mail**. O último passo da sequência avisa o contador se o cliente não respondeu.
3. **E-mail que devolve:** o webhook `POST /api/webhooks/email` (precisa de `temandei.mail.webhook-secret`) recebe bounce e
   reclamação no formato do Amazon SES (exemplos em `backend/src/test/resources/email-feedback`). Bounce permanente marca o
   e-mail do contato como inválido (aviso na tela do contato, lembretes pulados até corrigir o endereço); reclamação marca
   "não quer receber mensagens".
4. **Recorrências** (menu): "todo dia 5, peça o fechamento a todos os clientes da etiqueta X". Cada cliente recebe uma só
   solicitação por mês, mesmo que o job rode várias vezes.
5. **WhatsApp:** continua só manual. O texto e o link `wa.me` ficam prontos (`GET /api/solicitacoes/{id}/wa-link` e o botão
   do aviso); nada é enviado automaticamente.
6. **SMTP real (opcional):** crie `backend/application-secrets.yml` (já está no `.gitignore`) com `spring.mail.host`, `port`,
   `username` e `password` e suba com `SPRING_PROFILES_ACTIVE=local,smtp-real`. Por segurança o perfil manda **todo** e-mail
   para a própria caixa (`temandei.mail.redirect-to`); nada chega a um cliente de verdade. Veja o ADR 0022.

Para ver a sequência andando sem esperar dias, rode o teste com relógio acelerado:
`mvn -f backend/pom.xml test -Dtest=ReminderFlowIntegrationTest`.

### 2f. Percorrer exportação, retenção e configurações (semana 6)

1. **Exportar:** na tela da solicitação, **Baixar ZIP** (pasta `Cliente / AAAA-MM Título`, arquivos como `01 Extrato.pdf`, mais
   `00 Respostas.txt`) e **Protocolo (PDF)** (pedido, itens e o que chegou, lembretes e linha do tempo). Os dois ficam no histórico.
2. **Configurações** (menu): nome, fuso, **horário dos lembretes**, nome do remetente e "respostas vão para", **retenção** (7 a
   365 dias) e **logo** (PNG/JPG até 512 KB). O logo aparece na página do cliente e no protocolo. Mudar a retenção recalcula a data
   em que os arquivos de cada solicitação serão apagados (aviso azul no topo da solicitação).
3. **Retenção:** 7 dias antes de apagar, os administradores recebem um e-mail; no dia, os arquivos saem do disco e do banco, mas o
   protocolo, o histórico e as respostas permanecem. Para ver sem esperar: `mvn -f backend/pom.xml test -Dtest=LifecycleIntegrationTest`
   (relógio acelerado).
4. **Cancelar o escritório** (Configurações, só administrador, pede a senha): 30 dias para exportar; nesse período não dá para criar
   solicitações e os lembretes param. **Reativar** desfaz. Depois dos 30 dias o job apaga tudo, inclusive a trilha de eventos e os
   arquivos (ADR 0023).
5. **ZIP grande:** `mvn -f backend/pom.xml test -Dtest=ZipMemoryIntegrationTest` gera 300 MB e confere que o servidor não os
   carrega na memória.

### 2g. Percorrer assinatura, pagamento (Asaas) e painel do operador

1. **Assinatura** (menu): todo escritório novo começa em **teste grátis de 14 dias, sem cartão** (30 dias para quem se cadastra com um código de fundador; em produção o cadastro nasce **fechado**, só com código: `docs/runbooks/convites-de-fundador.md`), no plano Essencial. A tela mostra o
   plano, o **uso** ("1 de 2 usuários", "0 de 50 clientes", armazenamento), os três planos para trocar e o histórico. Aviso por e-mail
   a 80% e a 100% do limite; 10% de folga e depois só se barra **cliente novo no mês**, mais um usuário ou mais armazenamento.
2. **Pagamento pelo Asaas** (cartão "Pagamento" da tela de Assinatura): sem chave do Asaas só vale o teste grátis. Com a chave do
   **sandbox** em `backend/application-secrets-asaas.yml` (veja `docs/runbooks/asaas.md`), informe o CPF/CNPJ, **Assine o plano**, **Abra a
   fatura**, pague no sandbox e toque em **Já paguei, atualizar**. Com a assinatura **em atraso** você só consulta e exporta (criar
   solicitação volta 409 e os lembretes param); **pagou, volta na hora**. Cancelar o escritório cancela a assinatura no Asaas e inicia os 30 dias
   para exportar; **Assinar de novo** desfaz. `make asaas-smoke` confere a chave e as respostas do sandbox.
3. **Webhook e reconciliação**: o Asaas avisa por `POST /api/webhooks/gateway` (cabeçalho `asaas-access-token`; `make asaas-webhook`
   cadastra); sem webhook, a reconciliação consulta o Asaas a cada poucos minutos. Evento repetido, fora de ordem ou perdido não corrompe a
   assinatura: vale o instante em que o evento ocorreu, não a ordem de chegada. Os testes usam um Asaas de teste local (`AsaasStub`).
4. **Painel do operador:** `http://localhost:4200/operador` (token de desenvolvimento em `application-local.yml`,
   `temandei.operator.token`): escritórios, assinaturas, uso, erros e funil. Só números; nunca clientes finais, solicitações ou arquivos.
5. **Páginas legais** (públicas, sem login): `/legal/termos`, `/legal/privacidade`, `/legal/dpa`, `/legal/suboperadores`,
   `/legal/retencao` e `/legal/seguranca`. São **rascunhos** até o advogado revisar, e dizem que não há antivírus.
6. Por baixo: `mvn -f backend/pom.xml test -Dtest='BillingIntegrationTest,AsaasGatewayTest,SubscriptionRulesTest,OperatorIntegrationTest'`.

### 2h. Percorrer onboarding, backup e carga (semana 8)

1. **Primeiros passos:** uma conta nova abre o painel "Hoje" com 3 passos (cadastrar um cliente com contato, pedir os documentos,
   ver o cliente enviar); cada um fica verde sozinho conforme o escritório faz, e o cartão some quando os 3 estão prontos (ou em
   "Dispensar"). Os e-mails dos dias **0, 1, 3, 7 e 12** saem pelo mesmo agendador dos lembretes: a boas-vindas na hora, as dicas
   dos dias 1 e 3 só enquanto faltar passo, e os do teste grátis (7 e 12) só para quem ainda não assinou. Quem não quer, desliga
   "Dicas de início" na tela Segurança. Para ver cada e-mail no Mailpit sem esperar:
   `make onboarding-preview EMAIL=demo@temandei.local DIA=7` (dias 0, 1, 3, 7 ou 12; sai em até ~45 s).
2. **Conta de demonstração:** `make demo` cria `demo@temandei.local` com clientes e pedidos em vários estados (já existe desde a
   semana 3; é idempotente).
3. **Backup:** `make backup` copia o banco e os arquivos para `backups/<data-hora>`; `make restore-check` restaura o último numa base
   temporária e confere tabelas, RLS, GRANTs, migrações e arquivos (não toca na base de verdade). Passo a passo da restauração de
   verdade em [docs/runbooks/backup-e-restauracao.md](docs/runbooks/backup-e-restauracao.md).
4. **Carga:** `make load-reminders` (380 lembretes vencendo juntos) e, com o backend em `TEMANDEI_RATE_LIMIT_ENABLED=false`, `make load`
   (k6 em Docker: clientes enviando ao mesmo tempo). Números e o que a carga encontrou em [load/README.md](load/README.md).
5. **Segurança:** a suíte de acesso cruzado (`CrossAccessIntegrationTest` e `CrossAccessWithoutCodeFilterIntegrationTest`) tenta
   toda rota que recebe o identificador de um recurso de outro escritório e exige 404; a segunda roda com o filtro de escritório do
   código desligado, só o RLS do banco separando os dados. Rotas de arquivo revisadas em
   [docs/revisao-rotas-de-arquivo.md](docs/revisao-rotas-de-arquivo.md).
6. **Se algo der errado:** [docs/runbooks/operacao.md](docs/runbooks/operacao.md) e
   [docs/runbooks/resposta-a-incidente.md](docs/runbooks/resposta-a-incidente.md) (primeiras 24 horas).

### 2i. Percorrer a conta: senha, e-mail, aparelhos e equipe (semana 9)

1. **Confirmar o e-mail:** quem cria a conta recebe o link de confirmação (3 dias) e vê um aviso no painel até confirmar, com
   "Reenviar e-mail" (um por minuto). Enquanto não confirma, o TeMandei não manda avisos, resumos nem as dicas de início para aquele
   endereço (só o link). Quem entra por convite já nasce confirmado. Veja os e-mails em http://localhost:8025.
2. **Esqueci a minha senha:** na tela de entrar. A resposta é a mesma exista a conta ou não; o link vale 1 hora, serve uma vez,
   desconecta todos os aparelhos, destrava a conta e avisa por e-mail. No máximo um pedido por minuto e cinco por hora.
3. **Segurança, Alterar a senha:** pede a atual, desconecta os outros aparelhos e avisa por e-mail. **Aparelhos conectados:** cada
   sessão com navegador, sistema, IP e último acesso; dá para encerrar uma ou todas as outras.
4. **Equipe, Desativar/Reativar** (só administrador): a pessoa perde a sessão na hora e a vaga do plano volta; nada dela é apagado.
5. Por baixo: `mvn -f backend/pom.xml test -Dtest='AccountIntegrationTest,UserDeactivationIntegrationTest'` e `node e2e/flow-account.mjs`.

### 2d. Ver a landing page

```
make landing      # monta e serve em http://localhost:4300 (precisa do backend no ar para o formulario gravar)
make leads        # lista quem entrou na lista de fundadores
```

Pelo gateway (`make up` + `make fronts`), `http://localhost:8000/` mostra a landing e o resto
(`/entrar`, `/hoje`…) é o painel. Quem já tem sessão completa e abre a raiz é levado direto para `/hoje`. A landing não
carrega nada de fora do próprio domínio (ADR 0014). Preencha o formulário e confira com `make leads`.

### 3. Conferir o que o banco guardou (e o RLS)

```
# Como superusuário (ignora o RLS): vê tudo
docker compose exec postgres psql -U postgres -d temandei -c "select email, papel, totp_confirmado, tentativas_falhas from usuario"
# Senha e segredo do 2FA nunca ficam em texto puro:
docker compose exec postgres psql -U postgres -d temandei -c "select left(senha_hash, 30) as senha, left(segredo_2fa, 20) as segredo from usuario"

# Como o papel da aplicação, SEM contexto de escritório: o RLS devolve zero linhas
docker compose exec -e PGPASSWORD=app_dev postgres psql -h localhost -U temandei_app -d temandei -c "select count(*) from usuario"

# O link do cliente nunca fica em texto puro (só o hash do token), e a trilha de eventos não aceita alteração:
docker compose exec postgres psql -U postgres -d temandei -c "select left(token_hash, 16) as hash, expira_em, revogado_em from link_acesso"
docker compose exec -e PGPASSWORD=app_dev postgres psql -h localhost -U temandei_app -d temandei -c "update evento set tipo = 'X'"   # permission denied
```

No navegador (F12 → Application → Cookies): `SESSION` deve ser **HttpOnly** e `SameSite=Lax`; `XSRF-TOKEN` fica legível
para o Angular. Em Network, nenhuma requisição vai a domínio externo (as fontes são do próprio projeto).

### 4. Testes automáticos

```
make check      # backend (mais de 350 testes: arquitetura, TOTP, RLS, clientes, modelos, solicitações, armazenamento e
                # limite de requisições; sobe um Postgres em contêiner, então precisa do Docker) + 75 testes de componente
                # do painel (Vitest, `make front-test`) + build de produção dos dois frontends
make e2e        # doze fluxos no navegador (conta e 2FA, painel, editor de modelos, solicitações com a página do cliente e
                # revisão, lembretes e recorrências, ZIP/retenção/configurações, assinatura/pagamento/operador/legal, landing,
                # a jornada completa em iPhone e Android emulados com ZIP e protocolo, a conta: senha, e-mail, aparelhos e
                # equipe, o painel no celular e a acessibilidade automática com axe nos dois temas); precisa de make up, make backend e make fronts, com o cadastro ABERTO (`temandei.signup.require-founder-code: false`: os fluxos cadastram escritórios sem código; com o cadastro fechado eles param no começo e dizem isso)
make backup-agendar        # backup diário do banco e dos arquivos (rotação 7 diários + 4 semanais); veja o runbook de backup
make restore-office-teste  # ensaio de restaurar UM escritório a partir de um backup (docs/runbooks/backup-e-restauracao.md)
make measure    # mede a página do cliente (build de produção, 4G/3G lento, CPU 4x); falha se passar do orçamento
make secrets    # procura segredos no histórico e nos arquivos (gitleaks via Docker)
make scan       # vulnerabilidades em dependências Maven e npm (Trivy via Docker); falha se houver HIGH/CRITICAL
```

### 5. Mais

- Outro ponto de entrada, com a mesma origem de produção: `http://localhost:8000` (Nginx → painel e `/api`).
- Ver e-mails de teste (a partir da semana 2): `http://localhost:8025` (Mailpit).
- Recomeçar do zero: `make reset-db && make up`.
- Ativar o hook de pré-commit (procura segredos): `make hooks`.

## Banco de dados e RLS (decisão 3)

`docker/postgres/init/01-roles.sh` cria três papéis: `temandei_owner` (migrações), `temandei_app` (requisições, sem
privilégio de dono, então o RLS vale) e `temandei_system` (jobs e painel do operador, ignora o RLS). Cada transação
recebe o escritório com `set_config('app.escritorio_id', …, true)` (equivalente a `SET LOCAL`), feito pelo
`TenantAwareTransactionManager`; sem contexto, as consultas devolvem zero linhas. Senhas de desenvolvimento em
`.env.example`.

## Regras de arquitetura (ArchUnit)

Rodam em `make check`: `internal` privado por módulo, sem ciclos, `shared` independente dos módulos e repositórios
que exigem `EscritorioId` (ou `@SystemScope`). Cada regra tem um teste que prova que ela falha quando violada
(`backend/src/test/java/br/com/temandei/architecture`).

## Estado atual

Semanas 0 a 8 concluídas (a Fase A está pronta). O que ainda não foi feito está em [MELHORIAS_FUTURAS.md](MELHORIAS_FUTURAS.md), e o que falta para ir ao ar, em [docs/runbooks/producao.md](docs/runbooks/producao.md).
