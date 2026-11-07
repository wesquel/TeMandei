# Asaas: configuração, teste no sandbox e entrada em produção

## 1. Sandbox no seu computador

1. Gere a chave de API do **sandbox** no painel do Asaas (Integrações > Chaves de API; ela começa com `$aact_hmlg_`).
2. Cole em `backend/application-secrets-asaas.yml` (arquivo fora do git, já criado vazio):
   ```yaml
   temandei:
     billing:
       asaas:
         api-key: '$aact_hmlg_...'
   ```
   O perfil `local` lê esse arquivo e usa o endereço do sandbox (`https://api-sandbox.asaas.com/v3`). Reinicie o backend.
3. `make asaas-smoke` confere a chave e o formato das respostas (cria um cliente e uma assinatura de teste e apaga a assinatura).
   `node tools/asaas-smoke.mjs --manter` deixa a assinatura criada para você abrir a fatura e pagar no sandbox.
4. Na tela **Assinatura**: informe o CNPJ (`11.222.333/0001-81` serve no sandbox), clique em "Assinar o plano ...", depois em
   **Abrir fatura**. Pague no sandbox e toque em **Já paguei, atualizar**: a assinatura passa a Ativa.

Sem webhook (o Asaas não alcança o `localhost`), quem atualiza é a reconciliação (a cada 5 min) e o botão "Já paguei". Para testar o
webhook de verdade no seu computador, abra um túnel HTTPS até a porta 8080 (cloudflared ou ngrok) e cadastre o webhook (passo 2 abaixo).

## 2. Webhook

```
node tools/asaas-webhook.mjs criar https://SEU-ENDERECO/api/webhooks/gateway     # sandbox
node tools/asaas-webhook.mjs listar
```
O token do webhook é o `TEMANDEI_ASAAS_WEBHOOK_TOKEN` que o `make prod-secrets` gerou (o comando o lê de `.run/prod-secrets.env` ou da variável de
ambiente de mesmo nome): **o mesmo valor do Secret do GitHub**, nada a copiar. Só se não houver nenhum dos dois ele inventa um e o imprime uma vez. Eventos: `PAYMENT_CONFIRMED`, `PAYMENT_RECEIVED`, `PAYMENT_OVERDUE`, `PAYMENT_REFUNDED`, `PAYMENT_PARTIALLY_REFUNDED`, `PAYMENT_CHARGEBACK_REQUESTED`, `PAYMENT_RECEIVED_IN_CASH_UNDONE`, `SUBSCRIPTION_DELETED`, entrega em paralelo
(`NON_SEQUENTIALLY`: a aplicação decide pela hora do evento, não pela ordem). Se a fila do webhook pausar no Asaas (15 falhas seguidas),
reative no painel do Asaas; nada se perde porque a reconciliação corrige.

## 3. Produção (quando a conta do Asaas estiver aprovada)

1. Chave **de produção** (`$aact_prod_...`) no Secret `TEMANDEI_ASAAS_API_KEY` e a Variable `TEMANDEI_ASAAS_BASE_URL=https://api.asaas.com/v3`
   (ambiente `production` do GitHub). A aplicação **recusa subir** (e o passo "Montar o .env" do Deploy recusa antes) com chave e endereço de ambientes diferentes.
2. Webhook de produção, no PowerShell (aspas simples: o `$` da chave seria interpretado). **Em produção o Asaas exige um e-mail** (é onde ele avisa que a fila pausou):
   ```powershell
   $env:ASAAS_API_KEY='$aact_prod_...'
   $env:ASAAS_WEBHOOK_EMAIL='contato@temandei.com.br'
   node tools/asaas-webhook.mjs criar https://temandei.com.br/api/webhooks/gateway --producao
   node tools/asaas-webhook.mjs listar --producao
   ```
   O token é o do `.run/prod-secrets.env`, o mesmo do Secret `TEMANDEI_ASAAS_WEBHOOK_TOKEN`: não crie outro.
3. Conferir no painel do Asaas: e-mail de cobrança ligado (o cliente recebe a fatura todo mês), dados da conta, taxas e o prazo de repasse.
4. Os preços (`plano.preco_centavos`) são o que cobra: Essencial R$ 49, Profissional R$ 99, Escritório R$ 199 (provisórios). **Fundador paga 50%
   a menos em qualquer plano, por 12 meses** (ADR 0038): o valor da assinatura no Asaas já é o com desconto (R$ 24,50 / 49,50 / 99,50), na criação e em
   cada troca de plano. Os 12 meses contam da primeira cobrança (`assinatura.desconto_ate`). **Falta, antes do 10º mês do primeiro fundador:** o job que
   avisa por e-mail e, no fim, volta o valor no Asaas para o da tabela (sem ele, o Asaas continuaria cobrando o valor com desconto).
5. Texto jurídico: o Asaas já consta como suboperador em `/legal/suboperadores`; peça ao advogado para revisar antes de cobrar de verdade.

## 4. Quando algo dá errado

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| "Não conseguimos falar com o serviço de pagamento" | Asaas fora, limite de requisições ou **chave recusada** | veja o log: *"O Asaas recusou a chave de API"* = chave errada, expirada ou de outro ambiente |
| "Pagamento não está disponível neste ambiente" | sem `temandei.billing.asaas.api-key` | configure a chave e reinicie |
| Pagou e a conta não voltou | webhook não chegou | toque em "Já paguei, atualizar"; senão a reconciliação corrige em até ~20 min; veja `evento_gateway` (ver operação) |
| Webhook responde 401 em massa | token diferente nos dois lados | alinhe `webhook-token` com o `authToken` do webhook no Asaas |
| Cliente duplicado no Asaas | não deveria: o cliente é achado por `externalReference` (id do escritório) | apague o duplicado no painel e abra um chamado |
| CPF/CNPJ recusado pelo Asaas ("COBRANCA_RECUSADA") | documento inexistente ou de outro titular | o escritório corrige o documento (ainda sem assinatura criada) |
| Escritório cobrado sem querer | assinou a tela errada | cancele a assinatura no painel do Asaas e abra um chamado; reembolso é pelo Asaas |
