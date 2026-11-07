// Cadastra (ou lista) o webhook do TeMandei no Asaas, pela API, em vez de pelo painel.
//
// Uso:   node tools/asaas-webhook.mjs listar
//        node tools/asaas-webhook.mjs criar https://SEU-DOMINIO/api/webhooks/gateway [--producao]
//
// - A chave vem de ASAAS_API_KEY ou de backend/application-secrets-asaas.yml (sandbox). Para produção, ASAAS_API_KEY=$aact_prod_... e --producao.
// - `criar` cadastra o webhook com um token (o Asaas o manda no cabeçalho asaas-access-token). O token é, nesta ordem: a variável de ambiente
//   TEMANDEI_ASAAS_WEBHOOK_TOKEN, a linha de mesmo nome em .run/prod-secrets.env (o que `make prod-secrets` gerou: é o MESMO que vai no Secret do GitHub)
//   ou, se não houver nenhum dos dois, um aleatório novo, que é impresso uma vez e você precisa copiar para o Secret. Quem usa o token é o TeMandei,
//   para conferir que o aviso veio mesmo do Asaas.
// - O endereço precisa ser público (HTTPS). No seu computador, use um túnel (por exemplo cloudflared ou ngrok) até a porta 8080.
import { existsSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [comando, url] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const producao = process.argv.includes('--producao');

function loadKey() {
  if (process.env.ASAAS_API_KEY) return process.env.ASAAS_API_KEY.trim();
  const file = join(root, 'backend', 'application-secrets-asaas.yml');
  if (!existsSync(file)) return '';
  const match = readFileSync(file, 'utf8').match(/^\s*api-key:\s*['"]?([^'"\s#]+)/m);
  return match ? match[1] : '';
}

const key = loadKey();
if (!key) {
  console.error('Sem chave do Asaas (ASAAS_API_KEY ou backend/application-secrets-asaas.yml).');
  process.exit(2);
}
if (producao !== key.startsWith('$aact_prod_')) {
  console.error(producao ? 'Com --producao a chave precisa ser $aact_prod_...' : 'Sem --producao a chave precisa ser do sandbox ($aact_hmlg_...).');
  process.exit(2);
}
const BASE = producao ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3';

async function call(method, path, body) {
  const response = await fetch(BASE + path, {
    method,
    headers: { access_token: key, 'Content-Type': 'application/json', 'User-Agent': 'TeMandei/1.0 (temandei.com.br) webhook' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* corpo que não é JSON */ }
  return { status: response.status, json, text };
}

if (comando === 'listar') {
  const r = await call('GET', '/webhooks');
  if (r.status !== 200) {
    console.error('Falhou:', r.status, r.text.slice(0, 300));
    process.exitCode = 1;
  } else {
    const itens = r.json?.data ?? [];
    console.log(itens.length ? '' : 'Nenhum webhook cadastrado.');
    for (const w of itens) {
      console.log(`${w.id}  ${w.enabled ? 'ligado' : 'DESLIGADO'}${w.interrupted ? '  FILA PAUSADA' : ''}  ${w.url}  [${(w.events ?? []).join(', ')}]`);
    }
  }
} else if (comando === 'criar' && url?.startsWith('https://')) {
  const doArquivo = (() => {
    const f = join(root, '.run', 'prod-secrets.env');
    return existsSync(f) ? readFileSync(f, 'utf8').match(/^TEMANDEI_ASAAS_WEBHOOK_TOKEN=(\S+)/m)?.[1] : undefined;
  })();
  const origem = process.env.TEMANDEI_ASAAS_WEBHOOK_TOKEN ? 'da variável TEMANDEI_ASAAS_WEBHOOK_TOKEN' : doArquivo ? 'do arquivo .run/prod-secrets.env' : null;
  const token = process.env.TEMANDEI_ASAAS_WEBHOOK_TOKEN || doArquivo || randomBytes(24).toString('hex'); // 48 caracteres
  if (token.length < 32) {
    console.error('O token do webhook precisa ter 32 caracteres ou mais.');
    process.exit(2);
  }
  // Em produção o Asaas exige um e-mail: é onde ele avisa que a fila do webhook pausou. No sandbox é opcional.
  const email = (process.env.ASAAS_WEBHOOK_EMAIL || '').trim();
  if (producao && !email) {
    console.error("Em produção o Asaas exige um e-mail para os avisos da fila. Defina antes:\n  $env:ASAAS_WEBHOOK_EMAIL='contato@temandei.com.br'");
    process.exit(2);
  }
  const r = await call('POST', '/webhooks', {
    name: 'TeMandei',
    url,
    email: email || undefined,
    enabled: true,
    interrupted: false,
    apiVersion: 3,
    authToken: token,
    // O TeMandei aplica os eventos pela hora em que ocorreram, não pela ordem de chegada; então a entrega pode ser paralela.
    sendType: 'NON_SEQUENTIALLY',
    events: ['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED', 'PAYMENT_OVERDUE', 'PAYMENT_REFUNDED', 'PAYMENT_PARTIALLY_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED',
      'PAYMENT_RECEIVED_IN_CASH_UNDONE', 'SUBSCRIPTION_DELETED'],
  });
  if (r.status !== 200) {
    console.error('Falhou:', r.status, (r.json?.errors ?? []).map((e) => e.description).join(' | ') || r.text.slice(0, 300));
    process.exitCode = 1; // sem process.exit(): no Windows ele derruba o Node com "Assertion failed" por causa da conexão ainda aberta
  } else {
    console.log(`Webhook criado (${r.json?.id}) para ${url}`);
    if (origem) {
      console.log(`\nO token do webhook veio ${origem}: é o mesmo que deve estar no Secret TEMANDEI_ASAAS_WEBHOOK_TOKEN do GitHub. Nada a copiar.`);
    } else {
      console.log('\nTOKEN DO WEBHOOK (aparece só agora; guarde no Secret TEMANDEI_ASAAS_WEBHOOK_TOKEN do GitHub):\n' + token);
    }
  }
} else {
  console.error('Uso: node tools/asaas-webhook.mjs listar | criar https://SEU-DOMINIO/api/webhooks/gateway [--producao]');
  process.exit(2);
}
