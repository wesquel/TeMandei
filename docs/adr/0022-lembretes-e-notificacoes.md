# 0022. Lembretes e notificações automáticas (semana 5)

Status: aceita (refina o ADR 0020: o link do cliente passa a poder ser refeito pelo servidor)

A semana 5 faz o sistema cobrar sozinho: lembretes por e-mail seguindo a sequência do modelo, aviso ao escritório quando o cliente
termina, resumo das 8h, tratamento de e-mail que devolve e recorrência mensal. Enquanto não há e-mail oficial do produto, o envio
real usa uma caixa emprestada (perfil `smtp-real`, abaixo) e **o WhatsApp continua só manual** ("um clique").

## Decisões

### 1. O token do link é derivado, não sorteado

Um lembrete precisa conter o link do cliente, mas o banco só guardava o hash do token (ADR 0020 obrigava a gerar um link novo a cada
aviso). Opções: guardar o token cifrado, ou **derivá-lo**: `token = HMAC-SHA256(segredo do servidor, id do link)`. Escolhida a
segunda. O token continua com 256 bits imprevisíveis, o banco continua guardando **só o hash** (um vazamento do banco não entrega
nenhum link utilizável, como antes) e nada novo precisa ser cifrado ou girado. O segredo (`temandei.requests.link-secret`, mínimo 32
caracteres) vem do ambiente; trocá-lo invalida todos os links, igual a revogá-los.
Links criados antes da regra tinham token sorteado e **não podem ser refeitos**: o lembrete deles sai com "use o mesmo link que
enviamos antes", sem invalidar nada.

### 2. Reavaliar no envio, nunca confiar na criação

Os lembretes são gerados quando a solicitação nasce (um por passo da sequência, `lembrete`). Na hora de sair, cada um é
**reavaliado** (`NotificationEngine.handle`), nesta ordem: solicitação sumiu ou completa → cancelado; só sobraram opcionais →
cancelado; pausada → pulado; já existe um lembrete mais recente vencido ou enviado → pulado (depois de queda do servidor ou
fim de semana vai só o último, nunca uma rajada); fora de dia útil ou de 8h–20h no fuso do escritório → reagendado para o próximo
dia útil às 9h; contato sem e-mail, que pediu para parar ou cujo e-mail devolveu → pulado; sem link ativo → pulado; limite
semanal (5 lembretes por contato em 7 dias, somando solicitações) → reagendado; falha de envio → nova tentativa em 15, 30 min
(3 tentativas). Todo desfecho fica em `lembrete.status/motivo` e aparece na tela da solicitação.

Datas (`ReminderPlanner`, função pura): `INICIO + n` ou `PRAZO + n`, 9h; fora de dia útil vai para o próximo, **exceto os passos
antes do prazo, que recuam** (a "véspera" de um prazo na segunda cai na sexta, nunca depois do prazo); um lembrete por dia; passos
cujo dia já passou nascem "pulados". Dia útil = segunda a sexta menos a tabela `feriado` (nacionais 2026–2027, com carnaval;
estaduais e municipais ficam para depois).

### 3. Job entre escritórios sem abrir mão do RLS

O job precisa enxergar todos os escritórios, mas o trabalho em si não. Um acesso do **papel `temandei_system`** (`SystemJdbc`, pool de
2 conexões, fora do `DataSource` principal) só responde "quais escritórios têm algo para fazer agora" (métodos `@SystemScope`,
devolvem só ids). Cada escritório é então processado numa transação comum, com o RLS ligado. Duas barreiras contra envio duplicado:
**ShedLock** (uma instância por vez, hora do banco) e **`FOR UPDATE SKIP LOCKED`** nas linhas de `lembrete` e `notificacao_envio`.
O envio acontece dentro da transação que marca o lembrete; se o servidor cair entre o envio e o commit, o pior caso é um lembrete
repetido, nunca um perdido.

### 4. Fila de avisos ao escritório (outbox)

"Cliente terminou" e "resumo das 8h" entram como linhas `PENDENTE` em `notificacao_envio` **na mesma transação** em que o status da
solicitação muda (ou em que o resumo é decidido); o job envia na passada seguinte (até 30 s). Nada sai antes de o status estar salvo
e nada se perde se o envio falhar. O resumo é um por usuário por dia útil (índice único), só sai com algo a dizer (atrasadas, para
conferir, vencem hoje), e cada usuário liga/desliga os dois avisos em **Segurança → Avisos por e-mail**. O último passo da sequência
marcado com `alertaContador` avisa quem criou a solicitação que o cliente não respondeu a nada.

### 5. Remetente

O endereço de envio é sempre o da plataforma (domínio verificado, SPF/DKIM). O escritório escolhe o **nome** que aparece (padrão: o
nome do escritório) e o **responder para** (padrão: o e-mail de quem criou a solicitação; `escritorio.remetente_nome` e
`responder_para` permitem fixar outros, sem tela por enquanto).

### 6. Bounce e reclamação

`POST /api/webhooks/email` (segredo compartilhado no cabeçalho `X-Webhook-Secret`; sem segredo configurado a rota responde 404) lê o
formato do Amazon SES, direto ou dentro do envelope do SNS (fixtures em `src/test/resources/email-feedback`), e publica um
`EmailFeedback`. O módulo de solicitações acha o envio pelo id da mensagem: **bounce permanente** marca o e-mail do contato como
inválido (os lembretes seguintes são pulados até o endereço ser editado); **reclamação** marca o contato como "não quer receber
mensagens"; falha passageira é ignorada. Tudo vai para a trilha da solicitação. Na Fase B, só falta ligar o SNS a esta rota.

### 7. Recorrência mensal

`recorrencia` (modelo, etiqueta ou todos, dia 1–28, prazo) e o job diário criam uma solicitação por cliente ativo. Idempotente por
**(recorrência, competência, cliente)** (`recorrencia_execucao`, reserva e criação na mesma transação), então repetir ou retomar o
job depois de uma queda nunca duplica; clientes sem contato ficam registrados com o motivo. Tela em **Recorrências**.

## SMTP real para testes (perfil `smtp-real`)

`SPRING_PROFILES_ACTIVE=local,smtp-real` envia por um servidor SMTP de verdade usando `backend/application-secrets.yml`
(**no `.gitignore`**, com host, porta, usuário e senha; nunca no git, em log ou em documento). Como a caixa é emprestada, o perfil
liga `temandei.mail.redirect-to`: **todo e-mail vai para a própria caixa**, com o destinatário original no assunto, e nenhum cliente
recebe nada. Testes automáticos nunca usam SMTP real (gravador em memória; os fluxos de navegador usam o Mailpit).

## Consequências

- A tela da solicitação mostra os passos de lembrete, o que aconteceu com cada um e permite pausar/retomar.
- Avisos manuais e lembretes compartilham os textos (`messages.properties`) e o mesmo "só o que falta".
- A sessão do painel passou a medir o tempo máximo com o relógio da aplicação (e não o da JVM), para os testes com relógio
  acelerado enxergarem o mesmo tempo que o servidor.
- Fica para a Fase B: SES no lugar do SMTP, SNS apontando para o webhook, domínio verificado com SPF/DKIM/DMARC.
