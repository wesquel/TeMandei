/*
 * Medição da página do cliente final (tarefa 3.10): carrega o BUILD DE PRODUÇÃO de `client-page` com rede e CPU
 * reduzidas (Chrome DevTools Protocol) e informa bytes transferidos e tempos até o primeiro item ficar visível.
 * Perfis: "4G lento" (1,6 Mbps, 150 ms, CPU 4x: o perfil móvel do Lighthouse) e "3G lento" (400 kbps, 400 ms, CPU 4x).
 *
 * Pré-requisitos: `make up`, o backend (perfil local) e `npx ng build client-page` (gera frontend/dist/client-page).
 * Uso:  node e2e/measure-client-page.mjs      (sai com erro se passar do orçamento)
 */
import { chromium } from 'playwright';
import { createServer, request as httpRequest } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';

const API = process.env.API ?? 'http://localhost:8080';
const PORT = 4202;
const DIST = join(fileURLToPath(new URL('..', import.meta.url)), 'frontend', 'dist', 'client-page', 'browser');
const BUDGET_GZIP_KB = 120;
const BUDGET_SLOW_4G_MS = 3000;
const BUDGET_SLOW_3G_MS = 8000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon' };

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('Rode antes: cd frontend && npx ng build client-page');
  process.exit(2);
}

// ---------------------------------------------------------------- dados: um pedido real pela API
const jar = new Map();
async function api(method, path, body) {
  const headers = { 'Content-Type': 'application/json', Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
  if (jar.has('XSRF-TOKEN')) headers['X-XSRF-TOKEN'] = decodeURIComponent(jar.get('XSRF-TOKEN'));
  const response = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  for (const cookie of response.headers.getSetCookie()) {
    const [pair] = cookie.split(';');
    const [name, ...value] = pair.split('=');
    jar.set(name, value.join('='));
  }
  return { status: response.status, body: await response.json().catch(() => ({})) };
}
await api('GET', '/api/auth/csrf');
const stamp = Date.now();
const registered = await api('POST', '/api/auth/register', { nomeEscritorio: 'Escritório Medição', nome: 'Ana', email: `med-${stamp}@teste.com`, senha: 'Cafe-com-leite-2026' });
if (registered.status !== 201) throw new Error('cadastro falhou: ' + JSON.stringify(registered.body));
const client = await api('POST', '/api/clientes', { nome: 'Cliente Medição', etiquetas: [], contatos: [{ nome: 'Sr. João', email: 'joao@cliente.com' }] });
const library = await api('GET', '/api/modelos/biblioteca');
const irpf = library.body.find((m) => m.nome.startsWith('IRPF'));
const created = await api('POST', '/api/solicitacoes', { clienteId: client.body.id, modeloId: irpf.id });
const token = created.body.link.split('/').pop();

// ------------------------------------------------- servidor estático (SPA em /r/) com proxy da API
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) {
    const upstream = httpRequest(API + req.url, { method: req.method, headers: { ...req.headers, host: new URL(API).host } }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    req.pipe(upstream);
    return;
  }
  const relative = url.pathname.replace(/^\/r\//, '');
  let file = normalize(join(DIST, relative));
  if (!file.startsWith(DIST) || !existsSync(file) || !statSync(file).isFile()) file = join(DIST, 'index.html');
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  // como o CDN/proxy fará em produção: texto comprimido, fontes (woff2) já vêm comprimidas
  if (/^text\//.test(type)) {
    res.writeHead(200, { 'Content-Type': type, 'Content-Encoding': 'gzip' });
    createReadStream(file).pipe(createGzip()).pipe(res);
  } else {
    res.writeHead(200, { 'Content-Type': type });
    createReadStream(file).pipe(res);
  }
});
await new Promise((resolve) => server.listen(PORT, resolve));

// ---------------------------------------------------------------------------------- medição
const profiles = [
  { name: '4G lento', down: (1.6 * 1024 * 1024) / 8, up: (750 * 1024) / 8, latency: 150, budget: BUDGET_SLOW_4G_MS },
  { name: '3G lento', down: (400 * 1024) / 8, up: (400 * 1024) / 8, latency: 400, budget: BUDGET_SLOW_3G_MS },
];
const browser = await chromium.launch();
let failed = false;
for (const profile of profiles) {
  const context = await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, hasTouch: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, downloadThroughput: profile.down, uploadThroughput: profile.up, latency: profile.latency });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  let wire = 0;
  let fonts = 0;
  const kinds = new Map();
  cdp.on('Network.responseReceived', (e) => kinds.set(e.requestId, e.type));
  cdp.on('Network.loadingFinished', (e) => {
    if (kinds.get(e.requestId) === 'Font') fonts += e.encodedDataLength;
    else wire += e.encodedDataLength;
  });
  const started = Date.now();
  await page.goto(`http://localhost:${PORT}/r/${token}`, { waitUntil: 'commit' });
  await page.locator('.track__panel--on').waitFor({ timeout: 60000 });
  const visible = Date.now() - started;
  const timings = await page.evaluate(() => ({
    fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
    scripts: performance.getEntriesByType('resource').filter((r) => r.initiatorType === 'script').length,
  }));
  const kb = wire / 1024;
  const ok = visible <= profile.budget && kb <= BUDGET_GZIP_KB;
  failed ||= !ok;
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${profile.name}: itens visíveis em ${(visible / 1000).toFixed(1)} s (limite ${profile.budget / 1000} s), ` +
    `FCP ${timings.fcp ? (timings.fcp / 1000).toFixed(1) + ' s' : 'n/d'}, ${kb.toFixed(0)} KB de código e dados na rede (limite ${BUDGET_GZIP_KB} KB) + ${(fonts / 1024).toFixed(0)} KB de fontes, ${timings.scripts} script(s)`);
  await context.close();
}
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
