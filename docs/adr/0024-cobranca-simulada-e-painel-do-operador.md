# 0024. Cobrança simulada, limites por plano e painel do operador (semana 7)

Status: aceita; **a parte do gateway simulado foi substituída pelo ADR 0031** (Asaas). Planos, limites, painel do operador e páginas
legais continuam valendo como escrito aqui, **exceto o armazenamento**: ele virou um limite "mole" que nunca barra o cliente final (ADR 0039).

## Planos e assinatura

- `plano` (tabela, não código): Essencial (50 clientes ativos, 2 usuários, 5 GB, R$ 49), Profissional (150, 5, 20 GB, R$ 99) e
  Escritório (400, 15, 60 GB, R$ 199). **Valores provisórios de partida**; mudar é uma linha na tabela.
- `assinatura` (uma por escritório, com RLS): `TRIAL` → `ATIVA` ⇄ `ATRASADA` → `CANCELADA`. O cadastro abre o trial de **14 dias, sem
  cartão** (30 dias para fundadores, ver ADR 0030; evento `OfficeCreated`). A assinatura no gateway só é criada quando o administrador pede (ADR 0031).
- Acesso: `TRIAL` e `ATIVA` podem criar coisas; **`ATRASADA` e `CANCELADA` só leem e exportam** (não criam solicitações, os lembretes,
  o resumo e as recorrências param). O **cliente final nunca é punido**: ele continua enviando o que já foi pedido; só o limite de
  armazenamento do plano pode barrá-lo. Pagou, volta na hora.
- Cancelar (pelo gateway ou pelo escritório em Configurações) inicia os 30 dias de exportação do ADR 0023 e vice-versa: cancelar o
  escritório cancela a assinatura no gateway, que avisa por webhook. Assinar de novo cria uma assinatura nova "aguardando pagamento"
  e desfaz o cancelamento do escritório.

## Limites (decisão 5, ADR 0005)

Clientes ativos no mês, usuários (com convites pendentes) e armazenamento: aviso por e-mail aos administradores a **80% e a 100%** (um
por recurso, nível e mês), **tolerância de 10%**, e acima dela só se barra o que é novo: cliente que ainda não teve solicitação no mês,
mais um usuário, mais arquivos. Cliente que já conta no mês nunca é bloqueado. Reenviar um convite ao mesmo e-mail não ocupa outra
vaga. Trocar para um plano onde o uso atual não cabe é recusado. A regra mora em `UsageService` (`PlanGuard` para os demais módulos;
`InvitePolicy` é o gancho que a identidade consulta sem conhecer planos).

## O gateway (simulado, até o ADR 0031) e o caminho do webhook

- `PaymentGateway` (porta) → `FakeGateway`: estado "do lado de lá" em tabelas `fake_*` fora do alcance da aplicação comum, trial
  modelado como primeira cobrança com vencimento em 14 dias (como se espera do Asaas), e os mesmos nomes de evento do Asaas
  (`PAYMENT_CONFIRMED`, `PAYMENT_OVERDUE`, `SUBSCRIPTION_DELETED`, `INVOICE_AUTHORIZED`, `INVOICE_ERROR`...).
- **Webhook** (`POST /api/webhooks/gateway`): confere a assinatura HMAC (com janela de 5 minutos), **grava** em `evento_gateway`
  (chave = id do evento, idempotente) e **responde 200 sem processar**. Assinatura errada: 401; corpo ilegível: 400. Campos e tipos
  desconhecidos são tolerados (gravados e ignorados).
- **Processamento** (job, um evento por transação, `FOR UPDATE SKIP LOCKED`): `SubscriptionRules` decide pelo **instante em que o
  evento ocorreu**, nunca pela ordem de chegada: evento mais velho que o que definiu o estado atual é ignorado; confirmação vence atraso
  no empate; cancelamento é definitivo e vale mesmo chegando tarde. Propriedade testada com todas as 720 ordens de seis eventos.
  Assinatura ainda não registrada (o gateway avisou antes de gravarmos o id): tenta de novo algumas vezes e desiste.
- **Reconciliação** (job a cada poucos minutos): para assinaturas sem evento esperando, pergunta o estado ao gateway e corrige com
  um evento sintético `RECONCILIACAO`. É o que recupera a fila pausada e o trial vencido sem aviso.
- Defeitos do gateway real reproduzíveis na tela **Simulador de cobrança** (só com `temandei.billing.fake.enabled=true`): evento
  entregue duas vezes, do mais novo para o mais antigo, falha de entrega e **fila pausada depois de 5 falhas seguidas**.
- Tudo isso atravessa escritórios por natureza (o webhook chega sem usuário), então usa o papel de sistema (`GatewayStore`,
  `@SystemScope`, transação própria em `SystemJdbc`); a aplicação comum não lê `evento_gateway` nem as tabelas `fake_*` (testado).

## Painel do operador

`/api/operador/{resumo,escritorios,erros,funil}` com token próprio (`temandei.operator.token`, cabeçalho `X-Operator-Token`; sem token a
rota responde 404), fora do login dos escritórios, no papel de sistema e **só com números e metadados**: escritórios (nome, plano,
assinatura, usuários, clientes ativos, armazenamento, solicitações, última atividade), receita mensal, erros (gateway, e-mails,
lembretes, fila de webhooks) e funil (lista de espera → cadastros → com cliente → com solicitação → cliente completou → concluída →
pagante). **Nunca** consulta clientes finais, títulos, arquivos, respostas, e-mails ou telefones: um teste cria valores sentinela em todos
esses lugares e confere que nenhuma resposta do painel os contém.

## Páginas legais

Termos, Privacidade, DPA, suboperadores, retenção e segurança, públicas (`/legal/...`), com aviso de **rascunho até o advogado
revisar**. Descrevem o que o sistema faz (retenção, 30 dias, trial, limites) e dizem com todas as letras que **não há antivírus**.
Os pontos que dependem de decisão externa ficam entre colchetes.

## Descoberta de passagem: e-mail lento por DNS

Cada e-mail demorava 10 a 20 s na máquina de desenvolvimento: o Jakarta Mail fazia consulta reversa de DNS do nome da máquina para o
Message-ID e para o EHLO. `mail.host` e `mail.smtp.localhost` agora vêm configurados (`temandei.local`; no perfil `smtp-real`, o domínio
do remetente). Em produção use o domínio de envio verificado.

## Consequências

- `RequestService`, `PublicRequestService` e o motor de notificações consultam o `PlanGuard`; a identidade consulta o `InvitePolicy`.
- A Fase B troca `FakeGateway` pelo adaptador do Asaas (mesmos eventos) e liga o webhook real; a emissão de NFS-e entra aí.
- Faltam decisões de negócio: preços e limites finais, texto jurídico, texto de e-mail de cobrança definitivo.
