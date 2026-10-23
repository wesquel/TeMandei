// Teste de fumaça do Asaas SANDBOX, com a chave de verdade: cria um cliente e uma assinatura (do mesmo jeito que o TeMandei faz), lê as
// cobranças e o endereço da fatura, e apaga a assinatura. Serve para conferir a chave, a conexão e a forma das respostas antes de
// ligar o TeMandei ao Asaas. Não mexe no banco do TeMandei.
//
// Uso:   node tools/asaas-smoke.mjs                 (a chave vem de ASAAS_API_KEY ou de backend/application-secrets-asaas.yml)
//        node tools/asaas-smoke.mjs --receber       (depois de criar, marca a fatura como recebida: o sandbox avisa o webhook, se houver)
//        node tools/asaas-smoke.mjs --manter        (não apaga a assinatura no fim; abra a fatura no navegador e pague no sandbox)
//
// Só funciona com chave do SANDBOX ($aact_hmlg_...): chave de produção é recusada de propósito.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));

function loadKey() {
  if (process.env.ASAAS_API_KEY) return process.env.ASAAS_API_KEY.trim();
  const file = join(root, 'backend', 'application-secrets-asaas.yml');
  if (!existsSync(file)) return '';
  const match = readFileSync(file, 'utf8').match(/^\s*api-key:\s*['"]?([^'"\s#]+)/m);
  return match ? match[1] : '';
}

const key = loadKey();
if (!key) {
  console.error('Sem chave: coloque a chave do sandbox em backend/application-secrets-asaas.yml (api-key) ou em ASAAS_API_KEY.');
  process.exit(2);
}
if (!key.startsWith('$aact_hmlg_')) {
  console.error('Esta ferramenta só aceita chave do SANDBOX ($aact_hmlg_...). Não use chave de produção aqui.');
  process.exit(2);
}

const BASE = 'https://api-sandbox.asaas.com/v3';
const stamp = Date.now();
let failed = false;

function ok(text, extra = '') {
  console.log(`OK    ${text}${extra ? '  -> ' + extra : ''}`);
}
function fail(text, extra = '') {
  failed = true;
  console.log(`FALHA ${text}${extra ? '  -> ' + extra : ''}`);
}

async function call(method, path, body) {
  const response = await fetch(BASE + path, {
    method,
    headers: { access_token: key, 'Content-Type': 'application/json', 'User-Agent': 'TeMandei/1.0 (temandei.com.br) smoke' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* corpo que não é JSON */ }
  return { status: response.status, json, text };
}

const erros = (r) => (r.json?.errors ?? []).map((e) => e.description).join(' | ') || r.text.slice(0, 200);

// 1. a chave
const conta = await call('GET', '/customers?limit=1');
if (conta.status !== 200) {
  fail('a chave foi aceita pelo sandbox', `${conta.status} ${erros(conta)}`);
  process.exit(1);
}
ok('a chave foi aceita pelo sandbox');

// 2. cliente (CNPJ do exemplo clássico, válido nos dígitos verificadores)
const cliente = await call('POST', '/customers', {
  name: `TeMandei fumaça ${stamp}`, cpfCnpj: '11222333000181', email: `fumaca-${stamp}@exemplo.com`, externalReference: `temandei-fumaca-${stamp}`,
});
if (cliente.status !== 200 || !cliente.json?.id) {
  fail('criar o cliente', `${cliente.status} ${erros(cliente)}`);
  process.exit(1);
}
ok('cliente criado', cliente.json.id);

const achado = await call('GET', `/customers?externalReference=${encodeURIComponent(`temandei-fumaca-${stamp}`)}&limit=1`);
achado.json?.data?.[0]?.id === cliente.json.id ? ok('o cliente é achado pela referência (é assim que o TeMandei evita duplicar)') : fail('achar o cliente pela referência', erros(achado));

// 3. assinatura mensal, primeiro vencimento em 14 dias (o fim do teste grátis)
const vencimento = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
const assinatura = await call('POST', '/subscriptions', {
  customer: cliente.json.id, billingType: 'UNDEFINED', value: 49.0, nextDueDate: vencimento, cycle: 'MONTHLY',
  description: 'TeMandei - plano Essencial (fumaça)', externalReference: `temandei-fumaca-${stamp}`,
});
if (assinatura.status !== 200 || !assinatura.json?.id) {
  fail('criar a assinatura', `${assinatura.status} ${erros(assinatura)}`);
  process.exit(1);
}
ok('assinatura criada', `${assinatura.json.id}, vence em ${assinatura.json.nextDueDate}, status ${assinatura.json.status}`);

// 4. a primeira cobrança já existe e tem fatura?
const cobrancas = await call('GET', `/subscriptions/${assinatura.json.id}/payments?limit=100`);
const primeira = cobrancas.json?.data?.[0];
cobrancas.status === 200 && primeira ? ok('a primeira cobrança já existe', `${primeira.id}, ${primeira.status}, vence ${primeira.dueDate}`) : fail('listar as cobranças da assinatura', erros(cobrancas));
primeira?.invoiceUrl ? ok('a cobrança tem fatura para o cliente pagar', primeira.invoiceUrl) : fail('a cobrança tem invoiceUrl');

// 5. trocar o valor só para as próximas cobranças
const novoValor = await call('PUT', `/subscriptions/${assinatura.json.id}`, { value: 99.0, description: 'TeMandei - plano Profissional (fumaça)', updatePendingPayments: false });
novoValor.status === 200 && Number(novoValor.json?.value) === 99 ? ok('trocar o valor da assinatura (updatePendingPayments=false)') : fail('trocar o valor', `${novoValor.status} ${erros(novoValor)}`);

// 6. opcional: marcar a fatura como recebida (só existe no sandbox para testar)
if (args.has('--receber') && primeira) {
  const hoje = new Date().toISOString().slice(0, 10);
  const recebida = await call('POST', `/payments/${primeira.id}/receiveInCash`, { paymentDate: hoje, value: 49.0, notifyCustomer: false });
  recebida.status === 200 ? ok('fatura marcada como recebida', recebida.json?.status) : fail('marcar como recebida', `${recebida.status} ${erros(recebida)}`);
  const depois = await call('GET', `/subscriptions/${assinatura.json.id}/payments?limit=100`);
  console.log('      estado das cobranças agora:', (depois.json?.data ?? []).map((p) => p.status).join(', '));
}

// 7. apagar (como o TeMandei faz ao cancelar)
if (args.has('--manter')) {
  console.log(`\nAssinatura MANTIDA no sandbox: ${assinatura.json.id}\nAbra a fatura, pague no sandbox e veja o webhook chegar: ${primeira?.invoiceUrl ?? '(sem fatura)'}`);
} else {
  const apagada = await call('DELETE', `/subscriptions/${assinatura.json.id}`);
  apagada.status === 200 ? ok('assinatura apagada') : fail('apagar a assinatura', `${apagada.status} ${erros(apagada)}`);
  const depois = await call('GET', `/subscriptions/${assinatura.json.id}`);
  console.log(`      depois de apagar, consultar devolve ${depois.status}${depois.json?.deleted !== undefined ? ` (deleted=${depois.json.deleted})` : ''}`);
}

console.log(failed ? '\nFalhou: veja as linhas FALHA acima.' : '\nTudo certo com o sandbox do Asaas.');
process.exit(failed ? 1 : 0);
