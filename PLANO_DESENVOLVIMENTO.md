# Plano de desenvolvimento — TeMandei: pedido e coleta de documentos para escritórios contábeis

Base: `contexto/Analise_Coleta_de_Documentos_Contabilidade_v1.1.pdf` (seções 2, 10, 11, 12, 13, 14.1, 21).
Escopo deste plano: **somente construção do software**. Validação, marketing e negócio estão fora.

> **Portão de entrada.** O documento recomenda não programar antes da validação (seção 18.5: ≥ 3 pagantes no teste manual, ≥ 50% dos clientes finais concluindo pelo link). Este plano assume que o portão foi passado.

> **Regra de interface.** Toda tela parte dos componentes e tokens do design system **Anil** (`contexto/anil-design-system/`; no código, `frontend/shared/design/anil`).

> **Regra desta versão: a nuvem é a última etapa.** Tudo que depende de AWS ou de serviço externo (S3, SES, RDS, CloudFront, EC2, gateway de pagamento real, GitHub Actions, Sentry, login Google) fica na **Fase B**. Na **Fase A**, o produto inteiro roda e é testado na máquina local, com Docker. Nada na Fase A exige conta em nuvem.

---

## 1. Escopo do MVP

**Dentro** (seção 10.1)
- Escritório: cadastro/login com 2FA, clientes (import por planilha), modelos (biblioteca + edição), nova solicitação, painel "Hoje", lista e detalhe da solicitação, configurações, assinatura.
- Cliente final (sem login): página do link, upload por item (câmera/arquivos, vários por item), resposta em texto, "não se aplica", confirmação.
- Funcionalidades: itens obrigatórios/opcionais, prazos, recorrência mensal simples, lembretes por e-mail, WhatsApp "um clique" (`wa.me`), notificação imediata + resumo diário, pedir correção, ZIP com nomes padronizados, protocolo em PDF, retenção/exclusão automáticas, trilha de auditoria.
- Plataforma: cobrança recorrente (simulada na Fase A, real na Fase B), painel administrativo do operador (sem acesso ao conteúdo), páginas legais.

**Fora do MVP** (seção 10.3): WhatsApp via API oficial, validação por IA/OCR, extração de dados, Drive/OneDrive, responsável por item, código de verificação no link, app nativo, assinatura eletrônica, integração com sistemas contábeis, idiomas além de pt-BR (só preparado), API pública/SSO, login com Google, **antivírus**.

**Regra de corte:** funcionalidade que exige conhecer regra tributária fica fora; só "lista de itens" entra.

---

## 2. Princípio: portas e adaptadores

Todo contato com o mundo externo fica atrás de uma interface no domínio. Na Fase A existe só o adaptador local; na Fase B escreve-se o adaptador de nuvem **sem alterar regra de negócio**.

| Porta (interface) | Adaptador local — Fase A | Adaptador de produção — Fase B |
|---|---|---|
| `FileStorage` | Disco local; URLs assinadas por HMAC (operação, chave, tamanho, validade) servidas pelo próprio backend | S3 privado + SSE-KMS, URLs pré-assinadas |
| `EmailSender` | SMTP para **Mailpit** (caixa de teste local) | Amazon SES |
| `VirusScanner` | `NoopVirusScanner` (marca o arquivo como `NOT_SCANNED`; **sem antivírus no MVP**) | Idem. Porta reservada para ligar ClamAV ou outro motor depois, sem mudar o fluxo |
| `PaymentGateway` | `FakeGateway`: simulador de assinatura, cobrança, falha e webhooks assinados | Gateway real (Stripe ou brasileiro) |
| `NotificationChannel` | `EMAIL` e `WHATSAPP_CLICK` (gera texto/link, não envia) | Mesmos; `WHATSAPP_API` e `SMS` entram depois |
| `Clock` | Relógio injetável (testes aceleram o tempo) | Relógio do sistema |
| Configuração/segredos | `application-local.yml` + `.env` fora do git | SSM Parameter Store |

Consequências práticas:
- **Testes de contrato compartilhados.** Uma classe abstrata `FileStorageContractTest` define o comportamento esperado (URL expirada falha, tamanho divergente falha, chave inexistente falha). O adaptador local passa nela agora; o S3 passa nela na Fase B. Isso evita surpresa na migração.
- O fluxo de upload é idêntico nos dois ambientes; só muda quem assina e recebe a URL.
- O antivírus não faz parte do MVP. A porta `VirusScanner` existe só para que um scanner possa ser ligado depois sem mexer no fluxo de upload nem no modelo de dados.

---

## 3. Decisões técnicas

| Tema | Decisão | Fase |
|---|---|---|
| Backend | **Java 25 (LTS) e Spring Boot 4.1.x** (a linha 3.x já saiu do suporte aberto; ver nota abaixo da tabela), **monolito modular** (`identity`, `clients`, `templates`, `requests`, `files`, `notifications`, `billing`, `platform`), fronteiras verificadas por ArchUnit | A |
| Banco | PostgreSQL em Docker + Flyway | A (RDS na B) |
| Front do escritório | Angular | A |
| Página do cliente final | **Projeto Angular separado (`client-page`) com orçamento rígido de ~120 KB gzip**; plano B: Preact/TypeScript puro | A |
| i18n | Spring `MessageSource` + **Transloco** (idioma em runtime, por escritório) | A |
| Auth escritório | E-mail/senha (Argon2id), TOTP; sessão por cookie HttpOnly + CSRF | A |
| Auth cliente final | Token de 32 bytes (base64url); só o hash SHA-256 no banco | A |
| Roteamento local | Nginx em Docker: `/` → Angular, `/api/*` → backend (mesma origem, sem CORS) | A (CloudFront na B) |
| Agendador | Spring Scheduling + ShedLock + `FOR UPDATE SKIP LOCKED` | A |
| Qualidade local | `make check` roda build, testes, ArchUnit, dependência (Trivy/OWASP) e gitleaks; hook de pré-commit | A |
| Infra como código | Terraform | B |
| CI/CD | GitHub Actions → ECR → deploy via SSM, autenticação AWS por OIDC | B |
| Observabilidade | Logs JSON sem dados pessoais (local); Sentry, CloudWatch, AWS Budgets | B |

**Nota sobre Java 25 e Spring Boot.** Decisão: usar **Java 25** (LTS). Segundo fontes de terceiros consultadas em outubro de 2026 (confirmar na página oficial de suporte do Spring), o Spring Boot 3.5 saiu do suporte aberto em 30/06/2026, o 4.0 vai até 31/12/2026 e o **4.1** é a linha atual, com suporte até 31/07/2027 e compatibilidade com Java 17 a 26. Por isso o plano passa de "Spring Boot 3" para **Spring Boot 4.1.x**. Consequências:
- Spring Framework 7, Spring Security 7 e Hibernate 7: revisar o que a minha descrição assume (por exemplo Spring Session JDBC, Flyway e ShedLock), pois bibliotecas e starters mudaram de nome ou de módulo. Fazer um **spike de compatibilidade** na semana 0 (tarefa 0.7).
- Versões mínimas para Java 25: ArchUnit 1.4.1 ou superior; Mockito 5.19 ou superior (ByteBuddy atualizado); confirmar Flyway nas notas da versão.
- Imagem Docker de produção em `eclipse-temurin:25-jre` (existe para arm64/Graviton); Maven com plugins atualizados para `--release 25`.
- Os recursos novos (threads virtuais, entre outros) ficam como otimização opcional; não são necessários para o MVP.

---

## 4. Arquitetura

### 4.1 Estrutura do repositório
```
/backend      Spring Boot (pacote por módulo; portas em cada módulo, adaptadores em /adapters)
/frontend     Angular workspace: office-app, client-page (+ libs compartilhadas)
/docs         ADRs curtas, runbooks, política de segurança
/infra        (vazio na Fase A) Terraform e Dockerfile de produção entram na Fase B
docker-compose.yml   Postgres, Mailpit, Nginx
Makefile             up, down, check, seed, e2e
```

### 4.2 Fluxo de upload (o mais crítico)
1. Cliente abre `/r/{token}`. API valida hash do token, validade, revogação e rate limit.
2. Para cada arquivo: `POST /public/r/{token}/items/{itemId}/uploads` com nome, tipo e **tamanho exato**. A API valida tipo e limites (25 MB/arquivo, 300 MB/solicitação), cria `arquivo` com `status=UPLOADING` e chave aleatória, e pede ao `FileStorage` uma URL de PUT válida por 15 min com tamanho fixado.
3. O navegador envia o arquivo a essa URL (local: endpoint assinado do backend que grava em disco; produção: S3).
4. `POST .../uploads/{id}/complete`: a API confere tamanho, lê os primeiros bytes (tipo real por magic bytes), calcula SHA-256 e executa as **validações estruturais baratas** (seção 4.9). Duplicidade por hash é sinalizada.
5. Arquivo aprovado fica com `status_av = NOT_SCANNED` e o item vai a "Enviado". Arquivo reprovado nas validações é rejeitado na hora, com mensagem ao cliente, e o evento vai para a auditoria. (A porta `VirusScanner` está reservada; hoje só o `NoopVirusScanner` responde.)
6. Download pelo escritório: URL de GET de 1 a 5 min, sempre como anexo, com registro na auditoria. **O link do cliente nunca baixa.**
7. Fotos: remover EXIF/GPS.

### 4.3 Lembretes
- Ao criar a solicitação, gerar linhas em `lembrete` a partir da sequência do modelo (dia 0, +2 dias, véspera, no prazo, +1, +3).
- Job a cada minuto, sob ShedLock. **No envio**, reavalia: ainda há pendência? pausada? contato recusou? dia útil (tabela `feriado`) e 8h–20h no fuso do contato? limite semanal? Se não, reagenda ou cancela.
- A mensagem lista só o que falta. Ao completar, cancelar os lembretes futuros.
- Bounce/complaint de e-mail: o processamento é escrito contra eventos de formato definido e testado com fixtures na Fase A; a ligação real com o SES é da Fase B.

### 4.4 Recorrência
Tabela `recorrencia` (modelo, filtro de clientes, dia, prazo relativo). Job diário cria solicitações com **idempotência por (recorrência, competência)**.

### 4.5 Retenção e exclusão
Job diário: aviso 7 dias antes, depois apaga arquivos (e versões, quando o adaptador as tiver), marca `apagado_em`, registra evento. O protocolo permanece. Cancelamento: 30 dias para exportar e exclusão total.

### 4.6 Protocolo e ZIP
- PDF do protocolo a partir de `evento` + `lembrete` + `arquivo` (OpenPDF ou openhtmltopdf).
- ZIP em streaming, nomes `Cliente / 2026-09 Fechamento / 01 Extrato Banco X.pdf`, com sanitização e tratamento de colisões.

### 4.7 Multi-tenancy
- `escritorio_id` em toda tabela de dado de escritório; contexto resolvido da sessão, nunca do corpo da requisição.
- Repositórios só expõem métodos que recebem `escritorioId`; regra ArchUnit proíbe consultas sem ele.
- **Row-Level Security completo no MVP** (segunda camada, no banco): política em toda tabela com `escritorio_id`, com `FORCE ROW LEVEL SECURITY`.
  - A aplicação conecta com um usuário do banco que **não é dono** das tabelas.
  - Cada requisição abre a transação e executa `SET LOCAL app.escritorio_id = ...` antes de qualquer consulta; o contexto nunca atravessa requisições do pool.
  - Jobs que atravessam escritórios (lembretes, retenção, recorrência, resumo diário) e o painel do operador usam um **papel de sistema** separado, com permissões mínimas, nunca acionado por requisição de usuário.
  - Migrações Flyway rodam com um terceiro papel (dono), fora da aplicação.

### 4.9 Validações estruturais de arquivo (substituem o antivírus no MVP)
Camadas baratas, sem motor de assinaturas, aplicadas em `complete`:
- Lista de tipos permitidos (PDF, JPG, PNG, HEIC, XLSX, CSV, XML, OFX); tipo real conferido pelos bytes, nunca pela extensão. Nenhum executável, script, `.xlsm` ou `.docm`.
- **XLSX:** é um ZIP; rejeitar se contiver `vbaProject.bin` (macros), se o tamanho descompactado ou a razão de compressão for suspeita (zip bomb) ou se houver arquivos aninhados fora do esperado.
- **PDF:** rejeitar (ou sinalizar) se contiver marcadores ativos, como `/JavaScript`, `/JS`, `/Launch` ou `/EmbeddedFile`.
- **Imagens:** decodificar e **recodificar** (remove EXIF/GPS e qualquer carga embutida), limitando dimensões.
- **CSV/XML/OFX:** limite de tamanho e profundidade, sem resolução de entidades externas (XXE).
- Download sempre como anexo, `Content-Type` fixo, nunca renderizar o que foi enviado, e chaves de objeto aleatórias.
- A interface do escritório avisa que os arquivos **não passam por antivírus**, e os Termos de Uso refletem isso.

### 4.8 Cobrança (porta `PaymentGateway`)
- Fase A: `FakeGateway` com tela/CLI de simulação (assinar, pagar, falhar, cancelar) que dispara webhooks assinados contra o endpoint real da aplicação. Cobre planos, trial de 14 dias sem cartão, estados `trial/ativa/atrasada/cancelada`, bloqueio por inadimplência e limites por plano.
- Fase B: adaptador do gateway escolhido, mapeando os mesmos eventos.

---

## 5. Modelo de dados (Flyway)

Tabelas da seção 10.2 do documento, com acréscimos marcados por (+).

| Tabela | Campos principais |
|---|---|
| `escritorio` | id, nome, logo, fuso, idioma, país, moeda, plano, dias_retencao, região |
| `usuario` | id, escritorio_id, nome, email, senha_hash, papel (ADMIN/COLAB), segredo_2fa (cifrado), ultimo_acesso |
| `cliente` | id, escritorio_id, nome/razão, etiquetas |
| `contato` | id, cliente_id, nome, email, telefone (E.164), canal_preferido, recusou_mensagens |
| `modelo`, `modelo_item` | escritório (ou global), idioma, país; itens: título, instrução, tipo, obrigatório, sensível, ordem; sequência de lembretes |
| `recorrencia` (+) | modelo_id, filtro de clientes, dia, prazo relativo, ativa |
| `solicitacao` | escritorio_id, cliente_id, contato_id, modelo_id, título, prazo, status, concluida_em, apagar_em |
| `solicitacao_item` | solicitacao_id, título, instrução, tipo, obrigatório, status, motivo_correcao, resposta_texto |
| `arquivo` | item_id, chave (aleatória), nome_original, tipo, tamanho, sha256, status_av (`NOT_SCANNED` no MVP), apagado_em |
| `link_acesso` | solicitacao_id, hash_token, expira_em, revogado_em |
| `lembrete` | solicitacao_id, agendado_para, canal, status, erro |
| `notificacao_envio` (+) | destinatário, canal, template, id_provedor, status de entrega/bounce |
| `evento` | escritorio_id, solicitacao_id, tipo, ator, ip, detalhes, criado_em — **somente inserção** (revogar UPDATE/DELETE do usuário da aplicação) |
| `assinatura` | escritorio_id, id_gateway, plano, status, proximo_vencimento |
| `cliente_ativo_mes` (+) | escritorio_id, competencia (AAAA-MM no fuso do escritório), cliente_id — chave única; insere com `ON CONFLICT DO NOTHING` ao criar solicitação; base dos limites de plano |
| `feriado` (+) | data, abrangência |
| `shedlock`, sessões (+) | infraestrutura (Spring Session JDBC) |

Convenções: datas em UTC, fuso IANA por escritório e contato; dinheiro em centavos + código ISO 4217; preço por mercado em tabela; nenhum texto de interface no código.

Status: **item** Pendente → Enviado → Aceito | Correção pedida | Não se aplica. **Solicitação** Aberta → Parcial → Completa ("Tudo enviado" na tela) → Concluída, mais Atrasada (derivado do prazo).

---

## 6. API (resumo)

**Escritório** (sessão + CSRF, tudo filtrado por tenant)
- `/auth/*` — cadastro, login, 2FA, recuperação, convite de usuário
- `/clientes`, `/clientes/import` (CSV/XLSX), `/contatos`
- `/modelos`, `/modelos/{id}/itens`, `/recorrencias`
- `/solicitacoes` (criar, listar, filtrar), `/solicitacoes/{id}` (detalhe, linha do tempo)
- `/solicitacoes/{id}/itens/{i}/aceitar | corrigir`
- `/solicitacoes/{id}/link/revogar | renovar`, `/lembretes/pausar`, `/wa-link`
- `/arquivos/{id}/download`, `/solicitacoes/{id}/zip`, `/solicitacoes/{id}/protocolo.pdf`
- `/hoje`, `/configuracoes`, `/assinatura`

**Público** (token do link, rate limit por link e IP)
- `GET /public/r/{token}` — status e itens
- `POST .../uploads`, `POST .../uploads/{id}/complete`, `DELETE` de upload próprio ainda não revisado
- `PUT .../items/{id}/resposta`, `POST .../items/{id}/nao-se-aplica`

**Plataforma e integrações**
- `/admin/*` (papel de operador; métricas, assinaturas, erros; **sem** acesso a arquivos)
- `/webhooks/gateway`, `/webhooks/email` (idempotentes, assinatura verificada)
- Endpoint local de arquivos assinados (só ativo com o adaptador local)

---

## 7. Segurança como requisito de cada tarefa

**Fase A (aplicação)**
- Tipo conferido pelos bytes; lista de tipos permitida; nunca renderizar HTML/SVG enviado; limites por arquivo, solicitação e plano.
- Senhas com Argon2id, bloqueio progressivo, sessões que expiram, alerta de login em dispositivo novo, 2FA opcional ativável na tela de Segurança (ADR 0012; política "exigir 2FA" por escritório antes do mercado externo).
- Token só como hash; links com validade e revogação; rate limit por link e IP.
- Logs sem dados pessoais; nenhum rastreador na página do cliente; aviso de retenção visível.
- Varredura de dependências e de segredos no `make check`.

**Fase B (infraestrutura)**
- TLS 1.2+ e HSTS; bucket que recusa requisição sem TLS; bloqueio de acesso público na conta; chaves de objeto sem dados do cliente.
- IAM com menor privilégio, contas AWS separadas (produção e testes), 2FA na conta raiz, nenhuma chave fixa, CloudTrail ligado.

---

## 8. Cronograma

Premissa do documento: 15 a 20 horas por semana. Em tempo integral, divida as durações por cerca de dois. Todas as horas são estimativas.

## FASE A — Produto completo, 100% local (8 semanas + 2 de reserva ≈ 120–160 h + reserva)

> **Detalhamento por tarefa:** a lista semanal da Fase A (concluída) foi removida do repositório e continua no histórico do git (`TAREFAS_POR_SEMANA.md`). Somadas, as tarefas deram ≈ 195 h, acima da faixa acima.

### Semana 0 — Preparação sem nuvem
- Decidir pontos da seção 11 que afetam a Fase A (página do cliente, sessão, RLS).
- Combinar com advogado de privacidade e contador revisor (revisão chega na semana 7–8).
- Repositório git, Docker instalado, convenções de código.

### Semana 1 — Fundação local e autenticação
- Monorepo, `docker-compose` (Postgres, Mailpit, Nginx), Makefile, Flyway, módulos e regras ArchUnit.
- Interfaces das portas (seção 2) e adaptadores locais em esqueleto; `Clock` injetável.
- `make check` com testes, scans de dependência e de segredos; hook de pré-commit.
- Autenticação do escritório: cadastro, login, TOTP, convite de usuário, papéis, sessão + CSRF.
- Tenant context e primeiro teste de isolamento entre dois escritórios.
- **RLS:** papéis do banco (dono para migrações, aplicação sem privilégio de dono, sistema para jobs), política padrão aplicada por migração a toda tabela com `escritorio_id`, e interceptor transacional que define `app.escritorio_id`. Teste que prova que uma consulta sem filtro devolve só as linhas do próprio escritório.
- **Pronto quando:** `make up` sobe tudo; dois escritórios isolados no código e no banco; 2FA funcionando; `make check` verde.
- Se o RLS estourar a semana, a regra por código segue valendo e o RLS termina na reserva (semanas 9–10), antes de qualquer dado real.

### Semana 2 — Clientes e modelos
- CRUD de clientes e contatos; importação por planilha com relatório de erros.
- Modelos e itens; biblioteca inicial (IRPF, fechamento mensal, admissão, abertura) como seed em pt-BR, editável e revisável.
- Telas Angular correspondentes; Transloco desde já.
- **Pronto quando:** escritório importa 100 clientes e edita um modelo.

### Semana 3 — Solicitação, link e upload (semana mais pesada)
- Criar solicitação a partir de modelo, geração do token e `link_acesso`.
- API pública, página do cliente final (bundle mínimo), upload via `FileStorage` local (seção 4.2), respostas em texto, "não se aplica".
- Rate limit por link e IP.
- **Pronto quando:** arquivo enviado de um celular (na rede local) fica gravado com chave aleatória e metadados no banco; `FileStorageContractTest` passa.
- Se estourar, mover resposta em texto/valor/data para a semana 4.

### Semana 4 — Validação e painel
- Validações estruturais de arquivo (seção 4.9): magic bytes, tamanho, duplicidade, detecção de PDF com senha, checagem de macros em XLSX e marcadores ativos em PDF, recodificação de imagens. `NoopVirusScanner` na porta.
- Máquina de estados de item e solicitação; pedir correção; painel "Hoje"; lista com filtros; detalhe com linha do tempo.
- Auditoria de visualização e download.
- **Pronto quando:** um `.pdf` que é executável, um XLSX com macro, um PDF com JavaScript e um zip bomb são rejeitados com mensagem clara; uma foto é recodificada sem EXIF.

### Semana 5 — Lembretes e notificações
- Gerador de lembretes; job com ShedLock; regras de horário, dia útil, limite semanal e parada automática.
- E-mail via SMTP para o Mailpit; notificação imediata e resumo diário às 8h; processamento de bounce com fixtures.
- WhatsApp "um clique": texto pronto com a lista do que falta.
- Recorrência mensal.
- **Pronto quando:** uma solicitação percorre toda a sequência de lembretes com relógio acelerado e para ao completar.

### Semana 6 — Entrega e ciclo de vida
- ZIP em streaming com nomes padronizados; protocolo em PDF.
- Retenção e exclusão automáticas com aviso de 7 dias; exportação e exclusão no cancelamento.
- Configurações (logo, horários, retenção, usuários).
- **Pronto quando:** ZIP de 300 MB sai sem estourar memória; arquivo vencido é apagado do disco e do banco de metadados.

### Semana 7 — Cobrança simulada e páginas legais
- `FakeGateway`: assinatura, trial de 14 dias, falha de pagamento, cancelamento, webhooks idempotentes assinados, entrega "pelo menos uma vez" (eventos repetidos e fora de ordem, como `OVERDUE` antes de `CONFIRMED`), fila pausada após falhas consecutivas, job de reconciliação, evento de nota fiscal emitida/com erro (`INVOICE_*`), bloqueio por inadimplência, limites por plano (clientes ativos conforme a decisão 5, usuários, armazenamento), painel de uso ("112 de 150") e avisos a 80% e 100%.
- Painel do operador: escritórios, assinaturas, uso, erros, funil (sem acesso a conteúdo).
- Termos, Privacidade, DPA, lista de suboperadores, página de segurança e política de retenção como páginas do próprio app (texto final do advogado).
- **Pronto quando:** simular assinar, falhar pagamento e cancelar altera o acesso corretamente.

### Semana 8 — Endurecimento e ensaio local
- Suíte de acesso cruzado completa; revisão manual de cada rota que devolve arquivo.
- Teste de carga local (upload concorrente e job de lembretes) e de memória do ZIP.
- Backup e restauração do Postgres local (`pg_dump`/restore) ensaiados e documentados.
- E2E completo no Playwright; conta de demonstração com dados de exemplo; onboarding (checklist de 3 passos, e-mails no Mailpit).
- Runbooks e plano de resposta a incidentes escritos.
- **Pronto quando:** checklist da seção 9 (Fase A) completo.

### Semanas 9–10 — Reserva
Com 15–20 h/semana, as semanas 3 e 7 dificilmente cabem. Use a reserva em vez de cortar segurança. Se sobrar, adiante a lista de ferramentas públicas (seção 10).

---

## FASE B — Nuvem (última etapa, ≈ 4 semanas, 75–95 h)

Só começa com a Fase A fechada e o `make check` verde. Estimativas minhas, a calibrar.

### Pedidos com prazo externo
Aprovações do SES (saída do sandbox), da conta do gateway e do domínio levam dias. **Sugestão de calendário:** abrir esses pedidos na semana 8 ou 9 da Fase A, só como solicitação, sem desenvolver nada. Se preferir não antecipar, a semana B1 fica esperando as aprovações.

### Semana B1 — Base na AWS
- Contas AWS separadas (produção e testes), 2FA na conta raiz, AWS Budgets, domínio e DNS (`temandei.com.br`, já registrado; ADR 0029).
- Terraform: rede simples, RDS PostgreSQL (1 AZ, backup 7–14 dias, criptografado), S3 privado com KMS e bloqueio de acesso público na conta, ECR, EC2 Graviton, Route 53, IAM de menor privilégio.
- Dimensionar a instância só para a aplicação (sem ClamAV), o que mantém o custo da seção 11.3 do documento.
- **Pronto quando:** `terraform apply` reproduz o ambiente de testes do zero.

### Semana B2 — Adaptadores de produção
- `S3Storage` (SSE-KMS, URLs pré-assinadas, versionamento com expiração de 7 dias) passando no `FileStorageContractTest`.
- `SesEmailSender` + SPF/DKIM/DMARC; ligação do webhook de bounce/complaint ao processamento já testado.
- Segredos no SSM Parameter Store; perfil `prod` do Spring.
- CloudFront (`/` → Angular em S3, `/api/*` → servidor) com TLS e HSTS.
- **Pronto quando:** o fluxo completo (criar solicitação → enviar arquivo → validações → download) funciona em staging.

### Semana B3 — Pagamento real e CI/CD
- Adaptador do **Asaas**, mapeando os eventos já simulados no `FakeGateway`; webhooks reais em staging contra o sandbox; emissão de NFS-e por assinatura e tratamento dos eventos `INVOICE_*`; ajuste de taxas e do trial conforme o comportamento real.
- GitHub Actions: build, testes, scans, imagem arm64, push ao ECR, deploy via SSM, autenticação por OIDC, rollback para a imagem anterior.
- Sentry, logs no CloudWatch, alarmes (5xx, falha de lembrete, taxa anormal de arquivos rejeitados, custo).
- **Pronto quando:** `git push` na branch principal implanta em staging; assinatura real de teste ativa e cancela a conta.

### Semana B4 — Endurecimento e produção
- Revisão de IAM e da configuração do S3 (verificação diária de bucket público); CloudTrail ativo.
- Restauração do RDS testada; teste de carga em staging; checagem de custos reais.
- Suíte de acesso cruzado rodando contra staging; pentest externo agendado.
- Produção, migração dos pilotos, ensaio de incidente de 24 h.
- **Pronto quando:** checklist da seção 9 (Fase B) completo.

---

## 9. Checklists de "pronto"

**Fase A — pronto localmente**
- [x] `make up`, `make check`, `make e2e` verdes de ponta a ponta
- [x] Testes de acesso cruzado verdes e rotas de arquivo revisadas à mão
- [x] Validações estruturais de arquivo (seção 4.9) cobertas por testes; aviso "sem antivírus" na interface e nos Termos
- [x] Retenção e exclusão testadas ponta a ponta
- [x] Limites por plano, trial e inadimplência verificados com o `FakeGateway`
- [x] Logs sem dados pessoais; segredos fora do git
- [~] Termos, Privacidade, DPA e suboperadores publicados no app (**como rascunho**); modelos revisados por contador *(falta a revisão do advogado e do contador, que é externa)*
- [x] Backup/restauração local e runbooks documentados

**Fase B — pronto para produção**
- [ ] Nenhum bucket público; bloqueio de acesso público na conta; verificação diária
- [ ] `FileStorageContractTest` verde no adaptador S3
- [ ] SES fora do sandbox, domínio autenticado, bounces tratados
- [x] MFA na conta raiz da AWS; sem chaves fixas *(resolvido por decisão em 2026-11-06: o acesso diário é pelo IAM Identity Center, com MFA sempre ativo; a raiz da conta de produção segue sem MFA, risco aceito por ser conta de membro; CloudTrail dispensado, vale o histórico de 90 dias da AWS; chaves fixas só as duas de propósito: a chave SMTP do SES, trocada a cada 6 meses, e o token de leitura do GHCR, que vence em 1 ano)*
- [ ] Backup do RDS com restauração testada
- [ ] Deploy e rollback ensaiados; alarmes e AWS Budgets ativos
- [ ] Pentest externo agendado antes de escalar além dos pilotos

---

## 10. Estratégia de testes

| Camada | O que cobrir | Ferramentas |
|---|---|---|
| Unidade | Estados, geração de lembretes (horário/dia útil/limite), nomes de arquivo | JUnit 5 |
| Integração | Repositórios, upload, webhooks, jobs | Testcontainers (Postgres), Mailpit |
| Contrato dos adaptadores | Mesmo conjunto de testes para `FileStorage` local e S3 | Classe abstrata de teste |
| **Acesso cruzado** | Usuário/token do escritório A recebe 404 em leitura, escrita e exclusão de recurso do B; os mesmos testes rodam **com o filtro do código desligado** para provar que o RLS sozinho bloqueia | Testes parametrizados + ArchUnit |
| RLS | Toda tabela com `escritorio_id` tem política; consulta sem contexto devolve zero linhas; papel de sistema só acessa o que precisa; contexto não vaza entre requisições do pool | JUnit + Testcontainers |
| Segurança | Token inválido/expirado/revogado, rate limit, `.pdf` que é executável, XLSX com macro, PDF com JavaScript, zip bomb, URL assinada expirada | JUnit + scripts |
| Front | Componentes críticos | Vitest/Jest |
| E2E | Criar solicitação → abrir link no celular emulado → enviar → escritório vê completo → ZIP | Playwright |
| Carga | Uploads concorrentes, job de lembretes, memória do ZIP | k6 |

Metas (minhas, a calibrar): página do cliente final carrega em poucos segundos em 4G simulado; p95 da API abaixo de ~300 ms em operações comuns.

---

## 11. Decisões em aberto

**Antes da Fase A**
1. ~~Página do cliente final~~ — **Decidido: opção 2a.** `client-page` é um segundo projeto Angular no mesmo workspace (standalone, sem Material e sem Router, dicionário de textos simples, sem `zone.js` se a versão permitir), com orçamento rígido de ~120 KB gzip no `make check`. Medir na semana 3 (Lighthouse, 4G lento, CPU reduzida); se estourar, reescrever só essa página em Preact ou TypeScript puro.
2. ~~Sessão vs. JWT~~ — **Decidido: sessão por cookie com Spring Session JDBC** (`HttpOnly`, `Secure` em produção, `SameSite=Lax`, CSRF do Spring Security com o Angular, mesma origem). Expiração por inatividade e por tempo máximo; sessão invalidada ao trocar senha ou 2FA; tela de sessões ativas (dispositivo, IP, último acesso) com "sair de todos". JWT só se surgir app nativo ou API pública.
3. ~~RLS já no MVP?~~ — **Decidido: RLS completo no MVP** (seção 4.7), com três papéis de banco (dono/migrações, aplicação, sistema) e contexto por transação.
4. ~~Spring Modulith ou ArchUnit puro~~ — **Decidido: ArchUnit puro, com conjunto pequeno de regras** (para não complicar o MVP), ativas no `make check` desde a semana 1: (a) cada módulo expõe só o pacote raiz, o resto fica em `internal`; (b) nenhum módulo acessa o `internal` de outro; (c) sem ciclos entre módulos; (d) repositórios só têm métodos que recebem `escritorioId`; (e) comunicação entre módulos por interfaces ou eventos do Spring. Reavaliar o Modulith na Fase 4, se a comunicação entre módulos crescer.
5. ~~Medição de "cliente ativo"~~ — **Decidido: opção C.** Cliente (não contato) é ativo no mês se teve solicitação criada ou ainda não concluída em algum momento do mês-calendário, no fuso do escritório. Registro em `cliente_ativo_mes`. Limite suave: aviso a 80% e 100%, tolerância de ~10%, e só então bloqueio da criação de solicitações para clientes **novos** no mês; cliente já contado nunca é bloqueado. Uso visível no app; pacote extra de +100 clientes.
6. ~~WhatsApp API no MVP?~~ — **Decidido: MVP com e-mail automático + WhatsApp "um clique".** A API oficial fica fora, com a porta pronta (`NotificationChannel`, `recusou_mensagens`, `notificacao_envio`). Regra de entrada: se na validação 3 ou mais escritórios piloto disserem que só pagariam com envio automático por WhatsApp, o adaptador `WHATSAPP_API` sobe para a Fase B (≈ 1 semana a mais). Opcional: abrir o pedido de verificação do negócio na Meta junto dos demais pedidos externos (semana 8–9 da Fase A), só como solicitação.

**Antes da Fase B**
7. ~~Gateway de pagamento~~ — **Decidido: Asaas para o MVP brasileiro, implementado só depois do `FakeGateway`.** Ordem: (1) `FakeGateway` completo na semana 7 da Fase A; (2) adaptador Asaas na B3, mapeando os mesmos eventos. Stripe fica como candidato para o mercado externo (Fase 6), via novo adaptador. Cuidados já previstos: webhook que grava e responde 200 rápido e processa de forma assíncrona, idempotência pelo `id` do evento, tolerância a campos novos, job de reconciliação que consulta o status das assinaturas, estado "atrasada" voltando a "ativa", trial de 14 dias modelado como primeira cobrança vencendo em 14 dias (validar no sandbox) e emissão de NFS-e por assinatura (confirmar município e código de serviço com o contador). Confirmar as taxas do contrato na conta Asaas.
8. ~~Antivírus~~ — **Decidido: sem antivírus no MVP** (GuardDuty descartado por custo variável; ClamAV descartado pelo custo de servidor e de operação). A porta `VirusScanner` e a coluna `status_av` ficam reservadas (`NOT_SCANNED`), para ligar um motor depois sem refazer o fluxo. Compensações: validações estruturais da seção 4.9, lista de tipos sem executáveis nem macros, recodificação de imagens, download sempre como anexo, aviso "sem antivírus" na interface e nos Termos. **Risco residual aceito:** PDF, XLSX ou imagem com exploração de vulnerabilidade do leitor do escritório. Reavaliar ao chegar na Fase 4, ao ter a segunda instância (~300 clientes), ou se um cliente exigir.
9. ~~Login com Google~~ — **Decidido: fora do MVP.** Reconsiderar na Fase 4 se os pilotos apontarem o cadastro por e-mail e senha como obstáculo. Regras para quando entrar: vincular conta só com e-mail verificado pelo Google e usuário já autenticado pelo outro método; o 2FA próprio continua opcional (ADR 0012).

---

## 12. Depois do MVP (backlog técnico)

| Fase | Itens |
|---|---|
| Logo após o lançamento | Ferramentas públicas do funil: gerador de checklist com marca, calculadora de tempo, biblioteca de mensagens (reaproveitam modelos e PDF); eventos de funil com UTM |
| Fase 4 (2–3 meses) | WhatsApp Cloud API com modelos aprovados e limites por plano; validação básica de arquivo (legibilidade, período); sincronização com Google Drive/OneDrive; recorrência avançada; login com Google (se justificado pelos pilotos) |
| Fases 5–6 | Responsável por item e vários contatos; código de verificação para itens sensíveis; modelos por nicho; instância por região (UE/EUA); Merchant of Record; DPA padrão GDPR |
| Escala (> ~300 clientes) | 2ª instância com balanceador, RDS em duas zonas, SQS para lembretes, chave KMS por escritório |

Extração de dados (extrato → planilha/OFX) e IA só como módulo opcional, ativado pelo escritório (seção 13.8 do documento).

---

## 13. Riscos técnicos

| Risco | Mitigação |
|---|---|
| Adaptador local se comporta diferente da nuvem e a migração quebra | Testes de contrato compartilhados; fluxo de upload idêntico nos dois ambientes; staging na B1–B2 antes de produção |
| Falha de autorização expõe documentos entre escritórios | Filtro obrigatório, ArchUnit, testes de acesso cruzado, revisão manual por rota, RLS depois |
| Semanas 3 e 7 estouram | Reserva de 2 semanas; adiar resposta em texto e relatórios, nunca segurança |
| Aprovações de SES/gateway atrasam a Fase B | Abrir os pedidos na semana 8–9 da Fase A (só solicitação) |
| Arquivo malicioso chega ao computador do escritório (sem antivírus) | Validações estruturais (4.9), tipos restritos, recodificação de imagens, download como anexo, aviso nos Termos; reavaliar o motor na Fase 4 ou diante de incidente |
| Lembrete duplicado ou fora de hora | ShedLock + `SKIP LOCKED`, reavaliação no envio, idempotência, relógio injetado nos testes |
| Upload mobile instável (4G, fotos grandes) | Reenvio por item, compressão de foto no cliente, mensagens claras, uploads retomáveis |
| Teste local não reproduz comportamento do gateway real | `FakeGateway` baseado na documentação do gateway escolhido; validação com sandbox real na B3 |
| Dependência de uma pessoa | Documentação em `/docs`, runbooks, deploy automatizado na B3 |
