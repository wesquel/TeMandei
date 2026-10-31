# 0031. Asaas no lugar do gateway simulado

Status: aceita (substitui o `FakeGateway` do ADR 0024; cumpre o ADR 0007)

## Decisão

O `FakeGateway`, a tela "Simulador de cobrança" e as tabelas `fake_*` foram **removidos**. O único gateway é o **Asaas** (API v3),
atrás da mesma porta `PaymentGateway` e com os mesmos nomes de evento. Quem não tem chave de API (testes, desenvolvimento sem o arquivo de
segredos) usa só o **teste grátis**: a tela Assinatura avisa que o pagamento não está disponível ali, e nada tenta falar com o Asaas.

## Como o Asaas encaixa (e por que o desenho mudou)

- **O Asaas exige CPF/CNPJ para criar o cliente.** O escritório informa o documento na tela Assinatura (`escritorio.documento_cobranca`,
  V21; aceita CPF e CNPJ, inclusive o alfanumérico, conferindo os dígitos). Depois que a assinatura existe, o documento só muda por
  suporte (o cliente já foi criado no Asaas com ele).
- **A assinatura nasce quando o administrador pede, não no cadastro.** Antes ela era criada no gateway sozinha; agora o cadastro só abre o
  teste grátis, e `POST /api/assinatura/assinar` cria cliente e assinatura. Nenhum escritório que nunca assina vira cliente do Asaas. A
  criação trava a linha da assinatura (`FOR UPDATE`): dois cliques não geram duas assinaturas, e o cliente é procurado por
  `externalReference` (o id do escritório) antes de ser criado, então tentar de novo depois de uma falha não o duplica.
- **O Asaas não tem teste grátis**: o **primeiro vencimento é o último dia do teste** (o Asaas já gera a primeira cobrança, que fica
  pendente). Quem assina depois do teste, ou depois de cancelar, tem o primeiro vencimento **hoje**. Quem paga antes do fim do teste fica
  ativo na hora.
- **Cobrança por fatura (`billingType=UNDEFINED`)**: o escritório paga por Pix, boleto ou cartão na página da fatura do Asaas, que também chega
  por e-mail todo mês. O TeMandei **nunca vê dado de cartão** (continua fora do escopo PCI). O botão "Abrir fatura" busca o `invoiceUrl` da
  cobrança em aberto (a atrasada primeiro). **Limite conhecido:** o cartão não é recorrente automático; cada mês é uma fatura nova. Cobrança
  automática no cartão exigiria coletar o cartão pelo Asaas (checkout de assinatura) e fica para depois de validar o fluxo com os fundadores.
- **Trocar de plano** muda o valor da assinatura no Asaas só para as próximas cobranças (`updatePendingPayments=false`); se o Asaas falhar,
  o plano não muda.
- **Cancelar** (pelo escritório em Configurações) manda `DELETE /subscriptions/{id}`; o estado só vira `CANCELADA` quando o webhook
  `SUBSCRIPTION_DELETED` chega (ou a reconciliação vê a assinatura apagada), como antes.

## Webhook

`POST /api/webhooks/gateway` confere o token do cabeçalho **`asaas-access-token`** (o `authToken` que se cadastra no webhook do Asaas,
`temandei.billing.asaas.webhook-token`, 32 caracteres ou mais, comparação em tempo constante; sem token configurado todo webhook é
recusado). O resto do caminho é o do ADR 0024: grava (idempotente pelo `id` do evento), responde 200, processa depois pelo **instante em
que o evento ocorreu**. O `dateCreated` do Asaas vem como `yyyy-MM-dd HH:mm:ss` **no horário de Brasília**; é lido assim. Eventos tratados:
`PAYMENT_CONFIRMED`/`PAYMENT_RECEIVED` (ativa), `PAYMENT_OVERDUE` (atrasada) e `SUBSCRIPTION_DELETED` (cancelada); os demais (dezenas) são
gravados e ignorados. `PAYMENT_REFUSED` deixou de existir: recusa de cartão não é atraso, quem vence é o `PAYMENT_OVERDUE` do dia seguinte.

**Dinheiro que volta** (decidido: estorno total *suspende*, não cancela, porque cancelar inicia a exclusão do escritório e o engano é reversível).
`PAYMENT_REFUNDED`, `PAYMENT_CHARGEBACK_REQUESTED` e `PAYMENT_RECEIVED_IN_CASH_UNDONE` levam a conta a ATRASADA (só leitura), com e-mail próprio aos
administradores ("estornado ou contestado"); um pagamento depois reativa, como no atraso. `PAYMENT_PARTIALLY_REFUNDED` só fica no histórico
(`ESTORNO_PARCIAL`) e o acesso não muda. Na conferência diária vale a cobrança decidida **mais recente** (por vencimento): estorno de uma cobrança
antiga não derruba quem pagou a seguinte, e chargeback revertido a favor volta a "recebida" e reativa. Perder a disputa de um chargeback depois de
o evento já ter suspendido não exige nada além disso; cancelar a conta por inadimplência continua sendo ação do operador.

## Reconciliação e teste que acaba sem assinatura

- **Reconciliação** (a cada 5 min; cada assinatura é conferida no máximo a cada `reconcile-stale-after`, 15 min): consulta a assinatura e as
  cobranças dela. Estado = apagada → cancelada; **alguma cobrança vencida** → atrasada; alguma paga → ativa; só pendentes → ainda no teste.
  Assinatura *inativa/expirada* no Asaas vira **atrasada, não cancelada** (cancelar inicia a exclusão do escritório; não se faz isso por um
  estado ambíguo). Sem webhook nenhum (por exemplo no computador do desenvolvedor, sem túnel) é a reconciliação que atualiza, e o botão
  **"Já paguei, atualizar"** faz o mesmo na hora.
- **Teste sem assinatura**: o Asaas nunca avisaria quem nunca assinou, então um job (`expireTrials`) leva à **atrasada** (só leitura) o
  teste que passou 1 dia do fim, com o evento local `TRIAL_EXPIRADO` e um e-mail próprio ("O teste grátis terminou"). Só vale para quem
  ainda está em `TRIAL`.

## Segurança e erros

- Chave de API só em configuração (`temandei.billing.asaas.api-key`, no local em `backend/application-secrets-asaas.yml`, fora do git); nunca
  em log nem em resposta. A subida **falha** se a chave e o endereço forem de ambientes diferentes (chave `$aact_prod_` com sandbox, ou o
  contrário). O padrão do endereço é o **sandbox**.
- Erros do Asaas viram: 400 com `errors[].description` → `COBRANCA_RECUSADA` com o texto dele (já em português, por exemplo CPF/CNPJ inválido);
  401/403 (chave errada), 429, 5xx e rede → `PAGAMENTO_INDISPONIVEL` (503, "tente de novo"), com a causa só no log.

## Testes

Um servidor HTTP local que fala a API v3 (`AsaasStub`, **só na pasta de testes**) faz o adaptador real conversar pela rede: assinar, fatura,
reconciliação, falhas, troca de plano, cancelamento, reassinatura, webhooks fora de ordem/repetidos/com fuso. Contra o sandbox de verdade:
`make asaas-smoke` (cria cliente e assinatura, lê a fatura, apaga) e `make asaas-webhook ...` para cadastrar o webhook. A chave do
sandbox nunca entra no `make check`.

## Consequências

- Sem simulador não há como "forçar" um atraso na tela; no sandbox, deixe a fatura vencer ou use `make asaas-smoke --receber`/o painel do Asaas.
- Pendente (Fase B): emissão de NFS-e pelo Asaas, cobrança automática no cartão e a chave de **produção** (exige conta Asaas aprovada).
- O ADR 0030 já avisava do dia 30 do primeiro fundador: agora, ao fim do teste, a primeira fatura (ou o aviso de "teste terminou") existe de verdade.
