// Carga: muitos clientes finais enviando arquivo ao mesmo tempo, com o escritorio consultando o painel no meio.
//
//   make load            (precisa de make up e do backend com TEMANDEI_RATE_LIMIT_ENABLED=false; veja load/README.md)
//
// Cada iteracao e um cliente diferente (um link diferente): abre a pagina, pede a URL de envio, envia um PDF de verdade,
// conclui e abre a pagina de novo. Os limites de requisicao por IP ficam desligados no backend de teste porque aqui todos os
// clientes saem do mesmo IP; o limite em si tem teste proprio (RateLimitIntegrationTest).
import http from 'k6/http';
import { check, fail, sleep } from 'k6';
import exec from 'k6/execution';
import { Trend } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://host.docker.internal:8080';
const CLIENTS = Number(__ENV.CLIENTS || 120);
// 8 clientes enviando ao mesmo tempo ja e muito para um escritorio piloto; com mais que isso (VUS=25) e um teste de estresse e as
// metas de latencia nao valem: so erros e a taxa de checagens.
const VUS = Number(__ENV.VUS || 8);
const STRESS = VUS > 12;
const SENHA = 'Cafe-com-leite-2026';

const concludeTime = new Trend('upload_concluir_ms', true);

export const options = {
  noCookiesReset: true, // o escritorio entra uma vez por VU e mantem a sessao
  setupTimeout: '5m',
  scenarios: {
    clientes_enviando: {
      executor: 'shared-iterations',
      exec: 'clienteEnviando',
      vus: VUS,
      iterations: CLIENTS,
      maxDuration: '5m',
    },
    escritorio_olhando: {
      executor: 'constant-vus',
      exec: 'escritorioOlhando',
      vus: Number(__ENV.OFFICE_VUS || 2),
      duration: __ENV.OFFICE_DURATION || '60s',
    },
  },
  thresholds: Object.assign({
    // erro de verdade (5xx/queda); 4xx esperado nao existe neste roteiro
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  }, STRESS ? {} : {
    // metas do plano (a calibrar): p95 abaixo de ~300 ms nas operacoes comuns
    'http_req_duration{name:ver}': ['p(95)<300'],
    'http_req_duration{name:iniciar-envio}': ['p(95)<300'],
    'http_req_duration{name:painel-hoje}': ['p(95)<300'],
    'http_req_duration{name:lista-solicitacoes}': ['p(95)<300'],
    // concluir le o arquivo inteiro, confere o tipo e grava varias linhas; o cliente ve uma barra de progresso
    'http_req_duration{name:concluir}': ['p(95)<800'],
    'http_req_duration{name:enviar-bytes}': ['p(95)<500'],
  }),
};

// ------------------------------------------------------------------------------------------------ apoio

function jsonHeaders(xsrf) {
  const h = { 'Content-Type': 'application/json' };
  if (xsrf) h['X-XSRF-TOKEN'] = xsrf;
  return h;
}

function xsrfOf(jar) {
  const cookies = jar.cookiesForURL(BASE + '/');
  return cookies['XSRF-TOKEN'] ? cookies['XSRF-TOKEN'][0] : '';
}

function csrf(jar) {
  http.get(BASE + '/api/auth/csrf');
  return xsrfOf(jar);
}

/** Um PDF minimo e valido (xref correto), diferente a cada semente, para nao cair na regra de arquivo repetido. */
function pdf(seed) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << >> >>',
  ];
  const content = `0 0 m 100 100 l S % ${seed}`;
  objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  let out = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.forEach((o) => {
    out += `${String(o).padStart(10, '0')} 00000 n \n`;
  });
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

// ------------------------------------------------------------------------------------------------ montagem

export function setup() {
  const jar = http.cookieJar();
  const stamp = Date.now();
  const email = `carga-${stamp}@teste.com`;
  let res = http.post(BASE + '/api/auth/register',
    JSON.stringify({ nomeEscritorio: `Carga ${stamp}`, nome: 'Ana Carga', email, senha: SENHA }), { headers: jsonHeaders(csrf(jar)) });
  if (res.status !== 201) fail(`cadastro: ${res.status} ${res.body}`);
  const x = () => xsrfOf(jar);

  // 400 clientes cabem no plano Escritorio; o Essencial barraria o 56o
  res = http.post(BASE + '/api/assinatura/plano', JSON.stringify({ plano: 'ESCRITORIO' }), { headers: jsonHeaders(x()) });
  if (res.status !== 200) fail(`plano: ${res.status} ${res.body}`);

  res = http.post(BASE + '/api/modelos', JSON.stringify({
    nome: `Carga ${stamp}`, categoria: 'OUTRO', prazoPadraoDias: 7,
    itens: [{ titulo: 'Extrato', instrucao: 'Envie o extrato', tipo: 'ARQUIVO', obrigatorio: true }],
  }), { headers: jsonHeaders(x()) });
  if (res.status !== 201) fail(`modelo: ${res.status} ${res.body}`);
  const modeloId = res.json('id');

  const requests = [];
  for (let i = 0; i < CLIENTS; i++) {
    const c = http.post(BASE + '/api/clientes', JSON.stringify({
      nome: `Cliente de carga ${i}`, etiquetas: [],
      contatos: [{ nome: 'Contato', email: `contato-${stamp}-${i}@cliente.com` }],
    }), { headers: jsonHeaders(x()) });
    if (c.status !== 201) fail(`cliente ${i}: ${c.status} ${c.body}`);
    const r = http.post(BASE + '/api/solicitacoes', JSON.stringify({ clienteId: c.json('id'), modeloId }), { headers: jsonHeaders(x()) });
    if (r.status !== 201) fail(`solicitacao ${i}: ${r.status} ${r.body}`);
    const link = r.json('link');
    requests.push({ token: link.substring(link.lastIndexOf('/') + 1), itemId: r.json('solicitacao.itens.0.id') });
  }
  return { email, requests };
}

// ------------------------------------------------------------------------------------------------ cenarios

export function clienteEnviando(data) {
  const n = exec.scenario.iterationInTest;
  const { token, itemId } = data.requests[n % data.requests.length];
  const pub = `${BASE}/api/public/r/${token}`;

  let res = http.get(pub, { tags: { name: 'ver' } });
  check(res, { 'pagina do cliente abre': (r) => r.status === 200 });

  const body = pdf(`carga-${n}-${Date.now()}`);
  res = http.post(`${pub}/itens/${itemId}/envios`, JSON.stringify({ nome: `extrato-${n}.pdf`, tamanho: body.length }),
    { headers: jsonHeaders(), tags: { name: 'iniciar-envio' } });
  if (!check(res, { 'envio iniciado': (r) => r.status === 201 })) return;
  const url = res.json('upload.url');
  const fileId = res.json('arquivoId');

  res = http.put(BASE + url, body, { headers: { 'Content-Type': 'application/pdf' }, tags: { name: 'enviar-bytes' } });
  if (!check(res, { 'bytes aceitos': (r) => r.status === 200 || r.status === 201 || r.status === 204 })) return;

  res = http.post(`${pub}/itens/${itemId}/envios/${fileId}/concluir`, null, { headers: jsonHeaders(), tags: { name: 'concluir' } });
  concludeTime.add(res.timings.duration);
  check(res, { 'arquivo aceito pela inspecao': (r) => r.status === 200 });

  res = http.get(pub, { tags: { name: 'ver' } });
  check(res, { 'pagina continua abrindo depois do envio': (r) => r.status === 200 });
}

let logged = false;

export function escritorioOlhando(data) {
  const jar = http.cookieJar();
  if (!logged) {
    const res = http.post(BASE + '/api/auth/login', JSON.stringify({ email: data.email, senha: SENHA }), { headers: jsonHeaders(csrf(jar)) });
    check(res, { 'escritorio entrou': (r) => r.status === 200 });
    logged = true;
  }
  let res = http.get(BASE + '/api/painel/hoje', { tags: { name: 'painel-hoje' } });
  check(res, { 'painel hoje': (r) => r.status === 200 });
  res = http.get(BASE + '/api/solicitacoes', { tags: { name: 'lista-solicitacoes' } });
  check(res, { 'lista de solicitacoes': (r) => r.status === 200 });
  sleep(0.3);
  http.get(BASE + '/api/clientes?busca=Cliente%20de%20carga%201', { tags: { name: 'busca-clientes' } });
}
