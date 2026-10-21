# Tarefas por semana

Detalhamento de `PLANO_DESENVOLVIMENTO.md`, com as 9 decisões fechadas. As horas são **estimativas minhas**, para uma pessoa só. Cada tarefa termina em algo verificável.

**Legenda:** `[x]` feito e verificado · `[~]` escrito, mas ainda não validado (depende do Docker em execução, de ferramenta a instalar ou de telas) · `[ ]` por fazer.

**Regra de interface (design system).** Toda tela parte dos componentes e tokens do **Anil** (`anil-design-system/`: `README.md`, `tokens.css`, `components/`): escuro por padrão (o claro existe e o usuário escolhe), azul só para ação e seleção, verde/âmbar/vermelho/azul-claro só para status e sempre com palavra ou ícone, Roboto e Roboto Mono, ícones Material Symbols Outlined, cantos de 4 px em controles e 6 px em cards, botões nunca em pílula, sem degradês, português do Brasil com "você", verbo no início dos botões, caixa de frase. Antes de criar um componente novo, procurar o equivalente no design system; se não existir, criar a partir dos tokens e registrar nele. Aplica-se às tarefas 1.11, 2.9, 3.9, 3.11, 4.10, 5.9, 6.7, 7.8, 7.9 e 8.8.

**Convenções:** `h` = horas estimadas · `dep.` = depende de · **[corte]** = candidata a sair se a semana estourar.

> **Aviso de calendário.** Somando as tarefas, a Fase A dá cerca de **197 h**, acima da faixa de 120 a 160 h do documento. A 15–20 h por semana, isso são **10 a 13 semanas**, e não 8. Ou seja, as 2 semanas de reserva já estão comprometidas. As semanas 1, 3, 5 e 7 são as mais carregadas. A lista de cortes possíveis está no fim da Fase A.

| Semana | Horas | Tema |
|---|---|---|
| 0 | 6 | Preparação |
| 1 | 24 | Fundação, autenticação, RLS |
| 2 | 21,5 | Clientes e modelos |
| 3 | 26 | Solicitação, link e upload |
| 4 | 24,5 | Validação de arquivos e painel |
| 5 | 25 | Lembretes e notificações |
| 6 | 20 | ZIP, protocolo, retenção |
| 7 | 25,5 | Cobrança simulada e operador |
| 8 | 24,5 | Endurecimento e ensaio |
| **Fase A** | **≈ 197** | |
| B1–B4 | ≈ 84 | Nuvem |

---

# FASE A — local

## Semana 0 — Preparação (≈ 6 h)

- [x] **0.1** (0,5) Conferir o ambiente: o PATH mostra JDK 17 e **25 (decisão: usar o 25)**. Garantir que `JAVA_HOME` e o `mvn` apontem para o 25 neste projeto. Conferir Docker e Node; o Maven instalado é o 3.9.2, então atualizar os plugins (compilador, surefire) para versões que aceitem `--release 25`, e considerar atualizar o próprio Maven.
- [x] **0.2** (0,5) Escolher o build (sugestão: **Maven**, já instalado) e como rodar o `Makefile` no Windows (Git Bash/MinGW) ou trocar por scripts PowerShell/Taskfile.
- [x] **0.3** (0,5) `git init`, `.gitignore`, `.editorconfig`, `README` com o `make up`.
- [x] **0.4** (1,5) Registrar em `/docs/adr` as 9 decisões fechadas (uma página curta cada).
- [x] **0.5** (0,5) Definir nome provisório do produto, pacote base Java e domínio de teste local (`*.localhost`). — *nome definido em 22/10/2026: **TeMandei** (domínio `temandei.com.br`); o pacote `br.com.coleta`, o banco `coleta` e as chaves `coleta.*` seguem com o nome antigo, por serem internos (ADR 0029)*
- [ ] **0.6** (1) Combinar com um advogado de privacidade e um contador revisor (as entregas chegam nas semanas 7–8).
- [x] **0.7** (1,5) **Spike de compatibilidade:** projeto mínimo com Java 25 e Spring Boot 4.1.x rodando com Spring Security, Spring Session JDBC, Flyway, ShedLock, Testcontainers, ArchUnit (≥ 1.4.1), Mockito (≥ 5.19), OpenPDF e Argon2 (Bouncy Castle). Anotar qualquer biblioteca que ainda não suporte Spring Framework 7 ou Java 25 e escolher a alternativa antes da semana 1. — *feito: aplicação sobe no Java 25 + Spring Boot 4.1.1 contra o Postgres com Security, Session JDBC, Flyway, Data JPA, ShedLock, Testcontainers, ArchUnit 1.5.1, OpenPDF 3.0.5 (PDF gerado em teste) e Argon2id via Bouncy Castle 1.86. A varredura do Trivy exigiu sobrescrever Tomcat (11.0.27) e Jackson (3.1.7)*

**Pronto quando:** `java -version` mostra 25, Docker roda, o repositório existe com os ADRs e o spike compila e passa nos testes.

---

## Semana 1 — Fundação, autenticação e RLS (≈ 24 h)

- [x] **1.1** (1,5) Esqueleto do backend: Spring Boot 4.1.x, Java 25, pacotes por módulo (`identity`, `clients`, `templates`, `requests`, `files`, `notifications`, `billing`, `platform`), perfil `local`. — *feito: Spring Boot 4.1.1 + Java 25, módulos e `internal`*
- [x] **1.2** (1,5) `docker-compose`: Postgres, Mailpit, Nginx (`/` e `/api/*` na mesma origem), healthchecks e volumes. — *validado em 2026-10-16: Postgres 17, Mailpit e Nginx sobem saudáveis; `/api/` chega ao backend pelo gateway*
- [x] **1.3** (2) Flyway com baseline e convenção de migração. Script de inicialização com **3 papéis**: dono (migrações), aplicação (sem privilégio de dono) e sistema (jobs e operador). *dep. 1.2* — *validado: papéis `coleta_owner`/`coleta_app`/`coleta_system` criados com os atributos certos; Flyway aplica V1 (função de RLS) e V2 (Spring Session) como dono; o papel da aplicação não consegue criar tabela*
- [x] **1.4** (1) Interfaces das portas (`FileStorage`, `EmailSender`, `VirusScanner`, `PaymentGateway`, `NotificationChannel`, `Clock`) com adaptadores vazios (`NoopVirusScanner`). — *portas `FileStorage`, `VirusScanner`, `EmailSender`, `NotificationChannel`, `PaymentGateway` e `Clock`; `NoopVirusScanner`*
- [x] **1.5** (1,5) ArchUnit com as 5 regras da decisão 4; teste que **falha** de propósito ao violar cada regra. — *regras + 7 testes que provam que elas falham quando violadas*
- [x] **1.6** (2) `make check`: build, testes, varredura de dependências, gitleaks e hook de pré-commit. — *feito: `make check`, `make secrets` (gitleaks via Docker: 7 commits, 0 achados), `make scan` (Trivy via Docker: 0 HIGH/CRITICAL em Maven e npm) e hook de pré-commit com fallback para Docker*
- [x] **1.7** (2) Cadastro de escritório + administrador. Entidades `escritorio` e `usuario`, senha com Argon2id. — *feito: `POST /api/auth/register`, Argon2id (19 MiB, t=2, p=1), política de senha, e-mail único sem diferenciar maiúsculas*
- [x] **1.8** (3) Login e logout com Spring Session JDBC, cookie `HttpOnly`/`SameSite=Lax`, CSRF (integração com Angular), expiração por inatividade e por tempo máximo, bloqueio progressivo. *dep. 1.7* — *feito: login/logout, Spring Session JDBC, cookie HttpOnly + SameSite=Lax, CSRF por cookie, expiração por inatividade (30 min) e absoluta (12 h), bloqueio progressivo, sessão trocada ao subir de nível. A tela de sessões ativas (decisão 2) ficou para depois*
- [x] **1.9** (3) TOTP: ativar com QR, verificar, códigos de recuperação, segredo cifrado. **2FA opcional** (ADR 0012). *dep. 1.8* — *feito: TOTP RFC 6238 (validado com os vetores do RFC), segredo AES-GCM, reuso de código recusado, 8 códigos de recuperação de uso único, 2FA opcional para todos (ADR 0012): ativação e desativação pela tela de Segurança, desativar exige senha e código, setup estável até confirmar*
- [x] **1.10** (3) Contexto do tenant e RLS: política padrão por migração para toda tabela com `escritorio_id`, `FORCE ROW LEVEL SECURITY`, interceptor transacional com `SET LOCAL app.escritorio_id`. Teste: consulta sem filtro devolve só as linhas do próprio escritório. *dep. 1.3, 1.7* — *feito: papéis owner/app/system, FORCE RLS, `TenantAwareTransactionManager`, filtro de tenant e 11 testes contra Postgres real (inclui pool de 1 conexão para provar que o contexto não vaza). Refinamento: o login usa o escopo `app.login_email`, que só revela a linha com aquele e-mail (ADR 0003)*
- [x] **1.11** (3,5) Workspace Angular com `office-app` e `client-page` (vazio, com o orçamento de ~120 KB gzip no `angular.json`), proxy de desenvolvimento e telas de cadastro, login e 2FA. — *feito: `office-app` com Entrar, Criar conta, Código do 2FA, Ativar 2FA (QR + códigos de recuperação) e tela inicial, sobre o design system; fontes hospedadas no projeto; reservas em hex para `oklch`; `client-page` em 30 kB de transferência. Textos ainda em pt-BR fixos nos templates (Transloco é a tarefa 2.8)*

**Pronto quando:** `make up` sobe tudo; dois escritórios criados e isolados no código **e** no banco; login com 2FA funciona; `make check` verde.
**[corte]** Códigos de recuperação do 2FA e as telas (1.11) vão para o início da semana 2.

---

## Semana 2 — Clientes e modelos (≈ 21,5 h)

- [x] **2.1** (2,5) Convite de usuário por e-mail (Mailpit), papéis `ADMIN` e `COLAB`, aceite do convite com definição de senha e 2FA. — *feito: convite com link por e-mail (Mailpit), papéis ADMIN/COLAB, aceite com senha; o 2FA é opcional (ADR 0012)*
- [x] **2.2** (1) Migrações `cliente` e `contato` com RLS. — *feito: V3 com RLS e FORCE*
- [x] **2.3** (2,5) API de clientes e contatos, com telefone em E.164, etiquetas e arquivar (sem apagar o histórico). — *feito: telefone em E.164, etiquetas, contato principal, arquivar sem apagar*
- [x] **2.4** (4) Importação por planilha: upload, mapeamento de colunas, validação linha a linha, relatório de erros, repetição segura (idempotente). Começar por **CSV**; XLSX é **[corte]**. — *feito: CSV com prévia, mapeamento, validação linha a linha e repetição sem duplicar; XLSX ficou fora (corte)*
- [x] **2.5** (1) Migrações `modelo`, `modelo_item` e `recorrencia` (esqueleto). — *feito: V4: modelo e modelo_item (a tabela de recorrência fica para a semana 6)*
- [x] **2.6** (3) API de modelos e itens: tipos (arquivo, texto, valor, data, sim/não), obrigatório, sensível, ordem, sequência de lembretes por modelo. — *feito: cinco tipos, obrigatório, sensível, "pede arquivo se sim", ordem e sequência de lembretes*
- [x] **2.7** (2,5) Seed da biblioteca em pt-BR: IRPF, fechamento mensal, admissão e abertura de empresa, a partir dos modelos A, B e C do documento. Marcar como "a revisar por contador". — *feito: V5: IRPF 2027, fechamento mensal, admissão e abertura de empresa, marcados "a revisar por contador"*
- [x] **2.8** (1) Transloco no `office-app`; nenhum texto fixo no código. — *feito: Transloco com verificação de chaves em `make check` (`npm run i18n:check`)*
- [x] **2.9** (4) Telas: lista e formulário de clientes, importação, lista e edição de modelos. — *feito: clientes (lista, formulário, contatos, importação), modelos (biblioteca, cópia, edição), equipe e segurança*

**Pronto quando:** o escritório importa 100 clientes e edita um modelo; um colaborador convidado entra com 2FA.

---

## Semana 3 — Solicitação, link e upload (≈ 26 h) — a mais pesada

- [x] **3.1** (2) Migrações `solicitacao`, `solicitacao_item`, `link_acesso`, `arquivo` e `evento`. Em `evento`, **revogar UPDATE e DELETE** do papel da aplicação. — *feito: V6: `evento` só aceita INSERT e SELECT do papel da aplicação (provado em teste)*
- [x] **3.2** (2,5) Criar solicitação a partir de um modelo (copia os itens), validações e evento "criada". — *feito: copia os itens do modelo; valida cliente, contato, modelo e prazo; evento CRIADA*
- [x] **3.3** (2) Token de 32 bytes (base64url), só o hash SHA-256 no banco, validade prazo + 30 dias, revogar e renovar. *dep. 3.2* — *feito: token de 32 bytes, só o SHA-256 no banco, validade prazo + 30 dias, renovar e revogar*
- [x] **3.4** (1) Registrar `cliente_ativo_mes` ao criar a solicitação (a regra de limite vem na semana 7). — *feito: `cliente_ativo_mes`, uma linha por cliente e mês no fuso do escritório*
- [x] **3.5** (4) `FileStorage` local: URLs assinadas por HMAC (operação, chave, tamanho, validade de 15 min para PUT e 1–5 min para GET), endpoint de arquivos, gravação em disco com chave aleatória. — *feito: URLs assinadas por HMAC (operação, chave, tamanho, tipo e validade), sem sobrescrever, chave aleatória `aa/bb/uuid`*
- [x] **3.6** (1,5) `FileStorageContractTest` (URL expirada, tamanho divergente, chave inexistente, assinatura adulterada). *dep. 3.5* — *feito: 10 testes de contrato, prontos para rodar também contra o adaptador S3 na Fase B*
- [x] **3.7** (4) API pública: `GET /public/r/{token}`, `POST .../uploads`, `POST .../uploads/{id}/complete`, resposta em texto, "não se aplica". *dep. 3.3, 3.5* — *feito: `/api/public/r/{token}`: ver, iniciar envio, concluir, remover, responder e "não se aplica"; toda resposta devolve a tela completa; link inválido sempre dá o mesmo 404*
- [x] **3.8** (1,5) Rate limit por link e por IP. — *feito: por IP, por link e por início de envio, mais login e convite; 429 com Retry-After*
- [x] **3.9** (4) `client-page`: itens com status, upload por item (câmera ou arquivos, vários arquivos), progresso, nova tentativa, resposta em texto, confirmação. — *feito: sem Router nem HttpClient; envio por XHR com progresso, tentar de novo, remover, câmera, valor, data, sim/não e "não se aplica"*
- [x] **3.10** (1) Medir a `client-page` (Lighthouse, 4G lento, CPU reduzida). Se estourar o orçamento, decidir pelo plano B (Preact/TypeScript puro). — *feito: build de produção em 4G lento e 3G lento com CPU 4x: 56 KB de código na rede (+ 23 KB de fontes), itens visíveis em 1,5 s e 3,5 s. **Fica no Angular**, sem plano B (`make measure`)*
- [x] **3.11** (2,5) Tela do escritório "Nova solicitação" (cliente, modelo, prazo) e botão de copiar o link. **[corte]** → semana 4. — *feito: lista, "Nova solicitação" (link para copiar e botão de WhatsApp de um clique) e detalhe com renovar/revogar link*

**Pronto quando:** um arquivo enviado de um celular, na rede local, fica gravado com chave aleatória e metadados no banco, e o `FileStorageContractTest` passa.
**[corte]** 3.4 e 3.11.

---

## Semana 4 — Validação de arquivos e painel (≈ 24,5 h)

- [x] **4.1** (2) Lista de tipos permitidos e conferência por bytes (magic bytes). — *feito: tipo verdadeiro pelos magic bytes (PDF, JPG, PNG, HEIC, XLSX, CSV, XML, OFX); extensão sem conteúdo que bata é recusada*
- [x] **4.2** (2) XLSX: rejeitar macros (`vbaProject.bin`) e zip bomb (tamanho descompactado e razão de compressão). — *feito: macros (vbaProject.bin, planilhas de macro, macroEnabled), objetos embutidos e zip bomb medidos ao descompactar*
- [x] **4.3** (2) PDF: detectar senha; rejeitar `/JavaScript`, `/JS`, `/Launch` e `/EmbeddedFile`. — *feito: PDF com senha, /JavaScript, /JS, /Launch, /EmbeddedFile, anexos e RichMedia, em dicionários aninhados também*
- [x] **4.4** (3) Imagens: decodificar e recodificar (remove EXIF e carga embutida), limitar dimensões. **HEIC:** fazer um teste rápido; a decodificação em Java pode exigir biblioteca nativa, então a alternativa é converter no navegador antes do envio. — *feito: JPG/PNG recodificados sem EXIF e sem carga escondida, com a orientação aplicada aos pixels; HEIC só pela assinatura e o iPhone converte para JPEG (ADR 0013, a confirmar em aparelho)*
- [x] **4.5** (1) Duplicidade por hash. — *feito: mesmo hash: recusado no mesmo item, marcado como repetido em outro item*
- [x] **4.6** (3) Máquina de estados de item e de solicitação (Pendente → Enviado → Aceito | Correção pedida | Não se aplica; Aberta → Parcial → Completa → Concluída; Atrasada derivado do prazo), com testes. — *feito: `StateMachines` com as tabelas de transição do item e da solicitação, "atrasada" derivada do prazo e 7 testes; toda mudança de status passa por elas*
- [x] **4.7** (2) Aceitar e pedir correção (com motivo), com evento. — *feito: aceitar, pedir correção (com motivo), desfazer aceite, aceitar todos e concluir, cada um com evento*
- [x] **4.8** (3,5) API do painel "Hoje", lista com filtros e detalhe com linha do tempo. — *feito: `GET /api/painel/hoje` (contagens e "precisa de você" por urgência), lista com filtros `situacao` e `busca`, detalhe com linha do tempo*
- [x] **4.9** (1,5) Auditoria de visualização e download; download por URL curta e sempre como anexo. — *feito: download por link de 2 minutos sempre como anexo, cada download e cada abertura registrados na trilha*
- [x] **4.10** (4,5) Telas do escritório: Hoje, lista, detalhe, aceitar e corrigir. *dep. 3.11 (se foi adiada, incluir aqui)* — *feito: Hoje (dados do servidor), lista com filtros e busca, detalhe com aceitar, corrigir, baixar e concluir; a página do cliente mostra a correção pedida e a recusa de arquivo*

**Pronto quando:** um `.pdf` que é executável, um XLSX com macro, um PDF com JavaScript e um zip bomb são rejeitados com mensagem clara; uma foto sai recodificada sem EXIF; o fluxo enviar → aceitar/corrigir funciona nas duas pontas.

---

## Semana 5 — Lembretes e notificações (≈ 25 h)

- [x] **5.1** (1,5) Migrações `lembrete`, `notificacao_envio` e `feriado` (seed de feriados nacionais 2026–2027). — *feito: V11 (também `recorrencia_execucao`, `shedlock`, preferências do usuário, remetente do escritório, e-mail inválido no contato)*
- [x] **5.2** (3) Gerador de lembretes a partir da sequência do modelo (dia 0, +2 dias, véspera, no prazo, +1, +3), ajustado a dia útil e horário. — *feito: `ReminderPlanner` (função pura, 5 testes); a véspera recua para o dia útil anterior, nunca passa do prazo; 9h no fuso do escritório; um por dia*
- [x] **5.3** (4) Job com ShedLock e `SKIP LOCKED`. **Reavalia no envio:** ainda há pendência? solicitação pausada? contato recusou? dia útil, 8h–20h no fuso do contato? limite semanal? Se não, reagenda ou cancela. — *feito: `NotificationEngine` (ADR 0022); papel `coleta_system` só para descobrir escritórios; passos vencidos juntos viram um só; pausa por solicitação*
- [x] **5.4** (2,5) `EmailSender` por SMTP para o Mailpit, templates pt-BR em `MessageSource`, remetente configurável por escritório. — *feito: nome e responder-para por mensagem/escritório; perfil `smtp-real` com `redirect-to` (SMTP real só para a própria caixa)*
- [x] **5.5** (1,5) Texto do lembrete "só o que falta" com link. — *feito: o token do link é derivado por HMAC, então o lembrete leva o link atual sem guardá-lo; links antigos saem com "use o mesmo link"*
- [x] **5.6** (3) Notificação imediata ao escritório (cliente completou) e resumo diário às 8h. — *feito: fila `notificacao_envio` (outbox), um resumo por usuário por dia útil, opção de desligar em Segurança, alerta de cliente que não respondeu*
- [x] **5.7** (2) WhatsApp "um clique": texto pronto e link `wa.me`, endpoint `/wa-link`, botão na interface. — *feito: `GET /api/solicitacoes/{id}/wa-link`; o botão do aviso já existia; nada é enviado automaticamente*
- [x] **5.8** (2) Processar bounce e reclamação (com fixtures); marcar contato como inválido. — *feito: `POST /api/webhooks/email` (formato SES/SNS, segredo compartilhado), fixtures em `src/test/resources/email-feedback`*
- [x] **5.9** (3,5) Recorrência mensal: job diário idempotente por (recorrência, competência) e telas de recorrência. — *feito: idempotente por (recorrência, competência, cliente); tela Recorrências*
- [x] **5.10** (2) Testes com `Clock` acelerado: sequência completa e parada ao completar. — *feito: `ReminderFlowIntegrationTest` (18 testes) com `MutableClock`*

**Pronto quando:** uma solicitação percorre toda a sequência com relógio acelerado, os e-mails aparecem no Mailpit só com o que falta, e tudo para ao completar.
**[corte]** Resumo diário (5.6 parcial) e telas de recorrência (5.9) para a reserva.

---

## Semana 6 — ZIP, protocolo e ciclo de vida (≈ 20 h)

- [x] **6.1** (3) ZIP em streaming com nomes padronizados (`Cliente / 2026-09 Fechamento / 01 Extrato Banco X.pdf`), sanitização e colisões. — *feito: `RequestExport` + `ExportNames`; inclui `00 Respostas.txt`; audita quem baixou*
- [x] **6.2** (4) Protocolo em PDF (OpenPDF): o que foi pedido, quando, quantos lembretes, o que chegou e o que ficou pendente. — *feito: `ProtocolPdf`; linha do tempo completa; respostas sensíveis não são impressas; testado contra a trilha*
- [x] **6.3** (3) Retenção: job diário apaga arquivos vencidos, aviso 7 dias antes, `apagado_em`, evento. O protocolo permanece. — *feito: `RetentionService`; também limpa envios abandonados; recalcula ao mudar a retenção*
- [x] **6.4** (1,5) Cancelamento: 30 dias para exportar e depois exclusão total (por enquanto acionada por flag; a ligação com a assinatura vem na semana 7). — *feito: confirma com senha; função `excluir_escritorio_definitivo` apaga banco (inclusive a trilha) e armazenamento; reativação*
- [x] **6.5** (3) Configurações do escritório: logo (pelo `FileStorage`), fuso, horários de lembrete, retenção, usuários. — *feito: tela Configurações; inclui nome do remetente e "responder para"*
- [x] **6.6** (1,5) Página do cliente com nome e logo do escritório e aviso de retenção ("seus arquivos são apagados em N dias"). — *feito: logo carregado depois da página; nota de retenção na boas-vindas e no resumo*
- [x] **6.7** (3) Telas: baixar ZIP e protocolo, configurações.
- [x] **6.8** (1) Teste de memória: ZIP de 300 MB sem estourar a JVM. — *feito: `ZipMemoryIntegrationTest` (pico da geração antiga < 120 MB)*

**Pronto quando:** ZIP de 300 MB sai sem estourar memória; arquivo vencido é apagado do disco e do banco; o PDF do protocolo bate com a linha do tempo.

---

## Semana 7 — Cobrança simulada e painel do operador (≈ 25,5 h)

- [x] **7.1** (1,5) Migrações `assinatura` e `plano` (limites por plano em tabela). — *feito: V13 (também `assinatura_evento`, `uso_aviso`, `evento_gateway` e as tabelas do simulador)*
- [x] **7.2** (4) `FakeGateway`: criar assinatura, trial de 14 dias, pagamento aprovado, falha, atraso, cancelamento. — *feito: `FakeGateway` + `FakeGatewayControl`; trial como primeira cobrança vencendo em 14 dias*
- [x] **7.3** (3) Webhooks assinados com idempotência pelo `id` do evento e tolerância a campos novos. Receber, gravar, responder 200 e processar de forma assíncrona. — *feito: HMAC com janela de 5 min; caixa de entrada `evento_gateway`; job processa um evento por transação*
- [x] **7.4** (3,5) Simulações do comportamento real do Asaas: entrega "pelo menos uma vez", eventos fora de ordem (`OVERDUE` antes de `CONFIRMED`), fila pausada após falhas seguidas, job de **reconciliação**. — *feito: `SubscriptionRules` decide pelo instante do evento (todas as 720 ordens testadas); fila pausa após 5 falhas; reconciliação recupera o estado*
- [x] **7.5** (1) Eventos simulados de nota fiscal (`INVOICE_AUTHORIZED` e `INVOICE_ERROR`). — *feito: gravados no histórico, sem mudar o estado*
- [x] **7.6** (2) Estados `trial/ativa/atrasada/cancelada`, bloqueio por inadimplência (atrasada volta a ativa ao pagar), gatilho do cancelamento (6.4). — *feito: atrasada/cancelada só leem e exportam; cancelar no gateway inicia os 30 dias e cancelar o escritório cancela a assinatura*
- [x] **7.7** (3) Limites por plano: clientes ativos (decisão 5), usuários e armazenamento; avisos a 80% e 100%, tolerância de 10%, bloqueio só para clientes novos no mês. — *feito: `UsageService`/`PlanGuard`; também vale para usuários (com convites pendentes) e armazenamento*
- [x] **7.8** (3) Telas: assinatura, uso ("112 de 150"), troca de plano e tela de simulação do `FakeGateway`.
- [x] **7.9** (3) Painel do operador com o papel de sistema: escritórios, assinaturas, uso, erros e funil, **sem acesso a conteúdo**. — *feito: 4 consultas + tela `/operador`; teste com valores sentinela prova que não vaza conteúdo*
- [x] **7.10** (1,5) Páginas legais do app (rascunho até o advogado): Termos, Privacidade, DPA, suboperadores, retenção e segurança, **sem prometer antivírus**. — *feito: seis documentos públicos em `/legal/...`, marcados como rascunho*

**Pronto quando:** simular assinar, falhar pagamento, atrasar, pagar e cancelar altera o acesso corretamente; repetir ou embaralhar os webhooks não corrompe o estado.
**[corte]** Painel do operador reduzido a 3 consultas (7.9).

---

## Semana 8 — Endurecimento e ensaio local (≈ 24,5 h)

- [x] **8.1** (4) Suíte de acesso cruzado em todas as rotas, incluindo a execução **com o filtro do código desligado** para provar o RLS. — *feito: `CrossAccessSuite` (+ versão sem filtro, que troca `escritorio_id = ?` por uma condição sempre verdadeira antes de a consulta chegar ao banco); um teste de cobertura falha se uma rota nova não entrar na lista; com o RLS de `cliente` desligado de propósito a suíte falha (provado)*
- [x] **8.2** (2) Revisão manual de cada rota que devolve arquivo. — *feito: `docs/revisao-rotas-de-arquivo.md`; sem correção necessária; cabeçalhos travados por teste*
- [x] **8.3** (3) Testes de segurança: token inválido, expirado e revogado, rate limit, URL assinada expirada, tipo falso. — *feito: `SecurityIntegrationTest` (link expirado, cada parâmetro adulterado das URLs assinadas, validade de 2 e 10 min, cabeçalhos de todas as rotas de arquivo); inválido/revogado, rate limit e tipo falso já tinham teste e seguem verdes*
- [x] **8.4** (2,5) Carga com k6: uploads concorrentes e job de lembretes. — *feito: `load/uploads.js` (k6) e `ReminderLoadTest`; a carga achou a conexão do banco presa durante a inspeção do arquivo (corrigido) e o pool pequeno demais (agora 20); números em `load/README.md`*
- [x] **8.5** (1,5) Backup e restauração do Postgres local (`pg_dump`/restore), documentado. — *feito: `make backup` e `make restore-check` (confere tabelas, RLS, GRANTs, migrações e arquivos) + `docs/runbooks/backup-e-restauracao.md`*
- [x] **8.6** (4) E2E no Playwright: criar solicitação → abrir o link em celular emulado → enviar → escritório vê completo → ZIP. — *feito: `e2e/flow-journey.mjs` (iPhone 13 e Pixel 7 emulados, ZIP e protocolo baixados)*
- [x] **8.7** (1,5) Conta de demonstração com dados de exemplo. — *feito desde a semana 3 (`make demo`, idempotente); conferida na semana 8 e usada pelo `make onboarding-preview`*
- [x] **8.8** (2,5) Onboarding: checklist de 3 passos e e-mails dos dias 0, 1, 3, 7 e 12 (no Mailpit). — *feito: V14, `OnboardingService`, cartão no painel "Hoje", e-mails pelo agendador (decididos na hora do envio) e opção "Dicas de início"; `make onboarding-preview`*
- [x] **8.9** (2) Runbooks e plano de resposta a incidente (primeiras 24 horas). — *feito: `docs/runbooks/` (operação, backup, incidente); contatos e advogado ficam em colchetes até existirem*
- [x] **8.10** (1,5) Conferir logs sem dados pessoais, segredos fora do git, e fechar o checklist da Fase A. — *feito: `LogHygieneIntegrationTest` (achou o e-mail do convidado vazando pela mensagem do SMTP, corrigido), gitleaks e Trivy limpos; checklist em `PLANO_DESENVOLVIMENTO.md` seção 9*

**Pronto quando:** `make up`, `make check` e `make e2e` verdes de ponta a ponta e o checklist da Fase A (seção 9 do plano) completo.

---

## Reserva (semanas 9 a 12, conforme necessário)

Absorve o que estourou. Ordem de prioridade para o que sobrar: (1) tudo que toca segurança e isolamento; (2) fluxo ponta a ponta; (3) acabamento de telas; (4) cortes listados abaixo.

**Cortes possíveis para voltar perto das 8 semanas** (≈ 20 h no total, estimativa):
- importação em XLSX, mantendo só CSV (≈ 2 h);
- resumo diário por e-mail (≈ 2 h);
- telas de recorrência avançadas (≈ 2 h);
- painel do operador reduzido a 3 consultas (≈ 2 h);
- HEIC no servidor, convertendo no navegador (≈ 2 h);
- E2E em um único cenário (≈ 2 h);
- códigos de recuperação do 2FA, deixados para depois (≈ 1 h);
- onboarding só com a conta demo e dois e-mails (≈ 2 h);
- Nova solicitação em lote e extras de interface (≈ 5 h).

---

# FASE B — nuvem (≈ 84 h, 4 semanas)

**Antes de começar:** abrir os pedidos com prazo externo (domínio, saída do sandbox do SES, conta Asaas, e opcionalmente a verificação da Meta), só como solicitação, no fim da Fase A.

## B1 — Base na AWS (≈ 21 h)

- [ ] **B1.1** (2) Contas AWS separadas (produção e testes), MFA, AWS Budgets e alertas de custo.
- [ ] **B1.2** (1,5) Zona no Route 53 para `temandei.com.br` (o domínio já está registrado; ADR 0029).
- [ ] **B1.3** (2) Estado do Terraform (bucket e trava) e estrutura de módulos em `/infra`.
- [ ] **B1.4** (2) Rede simples e grupos de segurança.
- [ ] **B1.5** (3) RDS PostgreSQL (1 AZ, backup de 7 a 14 dias, criptografado) e criação dos 3 papéis do banco.
- [ ] **B1.6** (3) Buckets S3 privados (arquivos e front): KMS, bloqueio de acesso público na conta, política só TLS, expiração de versões em 7 dias.
- [ ] **B1.7** (3) IAM com menor privilégio, perfil da instância e OIDC do GitHub.
- [ ] **B1.8** (3) EC2 Graviton com Docker, Nginx e agente SSM; repositório ECR. Dimensionar **sem** ClamAV.
- [ ] **B1.9** (1,5) `terraform apply` reproduz o ambiente de testes do zero.

**Pronto quando:** o ambiente de testes sobe do zero com um comando.

## B2 — Adaptadores de produção (≈ 22 h)

- [ ] **B2.1** (4) `S3Storage`: SSE-KMS, URLs pré-assinadas com tamanho fixado.
- [ ] **B2.2** (1,5) `FileStorageContractTest` verde no S3.
- [ ] **B2.3** (3) `SesEmailSender`, identidade do domínio `temandei.com.br`, SPF, DKIM e DMARC (remetente `nao-responda@temandei.com.br`).
- [ ] **B2.4** (3) Webhook de bounce e reclamação (SNS → endpoint) ligado ao processamento já testado (5.8).
- [ ] **B2.5** (2,5) Segredos no SSM Parameter Store e perfil `prod`.
- [ ] **B2.6** (3,5) CloudFront: `/` para o Angular no S3, `/api/*` para o servidor, certificado ACM, HSTS.
- [ ] **B2.7** (2) Configuração do Nginx de produção e primeiro deploy manual.
- [ ] **B2.8** (2,5) Fluxo completo em staging: criar solicitação → enviar → validar → baixar.

## B3 — Pagamento real e CI/CD (≈ 24 h)

- [ ] **B3.1** (5) Adaptador do **Asaas**: clientes, assinaturas, cobranças, autenticação do webhook.
- [ ] **B3.2** (3) Mapear os eventos reais para os eventos do `FakeGateway`; reconciliação contra o sandbox.
- [ ] **B3.3** (2) Validar o trial de 14 dias no sandbox e ajustar o modelo, se necessário.
- [ ] **B3.4** (4) NFS-e por assinatura e tratamento dos eventos `INVOICE_*` (confirmar município e código de serviço com o contador).
- [ ] **B3.5** (5) GitHub Actions: build, testes, scans, imagem arm64, ECR, deploy via SSM com OIDC e rollback para a imagem anterior.
- [ ] **B3.6** (1,5) Sentry.
- [ ] **B3.7** (3,5) Logs no CloudWatch e alarmes (5xx, falha de lembrete, taxa anormal de arquivos rejeitados, custo).

**Pronto quando:** um `git push` na branch principal implanta em staging; uma assinatura de teste ativa e cancela a conta.

## B4 — Endurecimento e produção (≈ 17 h)

- [ ] **B4.1** (3) Revisão do IAM; verificação diária da configuração do S3 (nenhum bucket público); CloudTrail ativo.
- [ ] **B4.2** (2) Restauração do RDS testada.
- [ ] **B4.3** (2) Teste de carga em staging e conferência dos custos reais.
- [ ] **B4.4** (1,5) Suíte de acesso cruzado rodando contra staging.
- [ ] **B4.5** (1) Agendar o pentest externo.
- [ ] **B4.6** (3) Ambiente de produção e virada do DNS.
- [ ] **B4.7** (2) Migração dos pilotos.
- [ ] **B4.8** (1,5) Ensaio de incidente (24 h) e fechamento do checklist da Fase B.
- [ ] **B4.9** (1) Reavaliação do antivírus (decisão 8) com os dados reais de arquivos rejeitados.

**Pronto quando:** o checklist da Fase B (seção 9 do plano) está completo.
