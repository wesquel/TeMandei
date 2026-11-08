/*
 * A jornada principal do produto, do começo ao fim, com celulares emulados de verdade (agente de usuário, toque, densidade de tela):
 *   o escritório cria a solicitação -> o cliente abre o link no celular -> envia o arquivo e responde -> o escritório vê "Tudo enviado"
 *   -> baixa o ZIP e o protocolo.
 * Roda duas vezes o lado do cliente: num iPhone 13 (WebKit-like viewport, toque) e num Pixel 7 (Android).
 * Os fluxos maiores (flow-requests, flow-lifecycle) cobrem os detalhes; este é o que tem que passar sempre, curto e legível.
 *
 * Pré-requisitos: `make up`, o backend (perfil local), o painel (4200) e a página do cliente (4201) em execução.
 * Uso:  node e2e/flow-journey.mjs        (BASE e CLIENT_BASE mudam os endereços)
 */
import { chromium, devices } from 'playwright';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { minimalPdf } from './files.mjs';
import './require-open-signup.mjs';
import { semTour } from './sem-tour.mjs';

const BASE = process.env.BASE ?? 'http://localhost:4200';
const CLIENT_BASE = process.env.CLIENT_BASE ?? 'http://localhost:4201';
const stamp = Date.now();
const email = `jornada-${stamp}@teste.com`;
const password = 'Cafe-com-leite-2026';

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

/** O modelo é um campo que lista e busca: digita parte do nome e toca na opção. */
async function pickModel(page, name, input = '#modelo') {
  await page.locator(input).click();
  await page.locator(input).fill(name);
  await page.locator('.combo__option', { hasText: name }).first().click();
}

const browser = await chromium.launch();
const errors = [];
const watch = (page) => {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
  });
};

// ------------------------------------------------------------------ escritório: conta, cliente e modelo
const admin = await (await semTour(await browser.newContext({ viewport: { width: 1200, height: 900 } }))).newPage();
watch(admin);
await admin.goto(BASE + '/cadastrar');
await admin.getByLabel('Nome do escritório').fill('Escritório Jornada');
await admin.getByLabel('Seu nome').fill('Jô Jornada');
await admin.getByLabel('E-mail').fill(email);
await admin.getByLabel('Senha', { exact: true }).fill(password);
await admin.getByLabel('Confirme a senha').fill(password);
await admin.getByRole('button', { name: 'Criar conta' }).click();
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Jô./ }).waitFor();

// o e-mail precisa estar confirmado para a plataforma mandar avisos (inclusive a boas-vindas): abre o link do e-mail de confirmação
let confirmation = '';
for (let tries = 0; tries < 60 && !confirmation; tries++) {
  const list = await (await fetch('http://localhost:8025/api/v1/messages?limit=50')).json();
  const found = list.messages.find((m) => m.To.some((a) => a.Address === email) && m.Subject.includes('Confirme o seu e-mail'));
  if (found) confirmation = (await (await fetch(`http://localhost:8025/api/v1/message/${found.ID}`)).json()).Text;
  else await new Promise((resolve) => setTimeout(resolve, 500));
}
const confirmationLink = confirmation.match(/https?:\/\/\S+\/verificar-email\/[\w-]+/)?.[0] ?? '';
check('o e-mail de confirmação chegou', confirmationLink !== '');
const confirmPage = await (await browser.newContext()).newPage();
await confirmPage.goto(confirmationLink);
await confirmPage.locator('[data-email-confirmado]').waitFor();
await confirmPage.close();

// ------------------------------------------------------------------ onboarding: a tela de boas-vindas ainda sem nada feito
await admin.locator('app-onboarding-steps li').first().waitFor();
check('a conta nova abre com os 3 primeiros passos, nenhum feito', (await admin.locator('app-onboarding-steps li').count()) === 3 && (await admin.locator('.steps__done').count()) === 0);

async function api(method, path, body) {
  return admin.evaluate(async ({ method, path, body }) => {
    const xsrf = document.cookie.split('; ').find((c) => c.startsWith('XSRF-TOKEN='))?.split('=')[1];
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(xsrf ? { 'X-XSRF-TOKEN': decodeURIComponent(xsrf) } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  }, { method, path, body });
}

await api('POST', '/api/modelos', {
  nome: 'Fechamento da jornada',
  categoria: 'FECHAMENTO_MENSAL',
  prazoPadraoDias: 7,
  itens: [
    { titulo: 'Extrato bancário', instrucao: 'Baixe o PDF no aplicativo do banco.', tipo: 'ARQUIVO', obrigatorio: true },
    { titulo: 'Regime tributário', instrucao: 'Qual o regime da empresa?', tipo: 'TEXTO', obrigatorio: true },
  ],
});
const created = [];
for (const [name, contact] of [['Padaria Jornada iPhone', 'Sr. Iago'], ['Mercado Jornada Android', 'Dona Alice']]) {
  const client = await api('POST', '/api/clientes', { nome: name, etiquetas: [], contatos: [{ nome: contact, email: `${contact.split(' ')[1].toLowerCase()}-${stamp}@cliente.com` }] });
  created.push({ name, contact, id: client.body.id });
}

await admin.goto(BASE + '/hoje');
await admin.locator('[data-onboarding]').waitFor();
check('depois do primeiro cliente, o painel mostra o checklist com 1 de 3 feitos', (await admin.locator('[data-onboarding] h2').innerText()).includes('1 de 3 feitos') && (await admin.locator('[data-onboarding] [data-step="CLIENTE"].steps__done').count()) === 1);

// ------------------------------------------------------------------ 1. o escritório cria a solicitação (pela tela)
async function createRequest(clientName) {
  await admin.goto(BASE + '/solicitacoes/nova');
  await admin.locator('#cliente').click();
  await admin.getByRole('option', { name: clientName }).click();
  await admin.locator('#contato').waitFor();
  await pickModel(admin, 'Fechamento da jornada');
  await admin.getByRole('button', { name: 'Criar solicitação' }).click();
  await admin.getByText('Solicitação criada.').waitFor();
  const link = (await admin.locator('.copy-box code').innerText()).trim();
  await admin.getByRole('link', { name: 'Ver solicitação' }).click();
  await admin.waitForURL(/\/solicitacoes\/[0-9a-f-]{36}$/);
  return { link, detailUrl: admin.url() };
}

const dir = mkdtempSync(join(tmpdir(), 'temandei-jornada-'));
const requests = [];
for (const client of created) {
  const request = await createRequest(client.name);
  requests.push({ ...client, ...request });
  check(`o escritório criou a solicitação de "${client.name}" e recebeu o link do cliente`, new RegExp(`^${CLIENT_BASE}/r/[\\w-]{40,}$`).test(request.link));
}

// ------------------------------------------------------------------ 2. o cliente, em cada celular
const phones = [['iPhone 13', 0], ['Pixel 7', 1]];
for (const [deviceName, index] of phones) {
  const r = requests[index];
  const context = await browser.newContext({ ...devices[deviceName] });
  const phone = await context.newPage();
  watch(phone);
  const external = [];
  phone.on('request', (req) => { if (!req.url().startsWith(CLIENT_BASE)) external.push(req.url()); });
  await phone.goto(r.link);
  const on = phone.locator('.track__panel--on');
  const bar = phone.locator('.actions-bar');
  const press = (name) => bar.getByRole('button', { name, exact: true }).click();

  await on.getByRole('heading', { level: 1 }).waitFor();
  check(`[${deviceName}] a página cumprimenta o contato pelo nome`, new RegExp(`(Bom dia|Boa tarde|Boa noite), ${r.contact.replace('.', '\\.')}!`).test(await on.getByRole('heading', { level: 1 }).innerText()));
  check(`[${deviceName}] a página cabe na tela do celular, sem rolar para o lado`, await phone.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));

  await press('Próximo');
  await on.getByRole('heading', { name: 'Documentos obrigatórios' }).waitFor();
  await press('Começar');
  const pdf = join(dir, `extrato-${index}.pdf`);
  writeFileSync(pdf, minimalPdf(`Extrato do ${deviceName} ${stamp}`));
  await on.locator('input[type="file"]:not([capture])').setInputFiles(pdf);
  await on.getByText(`extrato-${index}.pdf`).waitFor();
  await press('Continuar');
  await on.locator('textarea').fill('Simples Nacional');
  await on.getByRole('button', { name: 'Salvar e continuar' }).click();
  await on.getByRole('heading', { name: /obrigado/i }).waitFor();
  check(`[${deviceName}] o cliente enviou o arquivo, respondeu e a página agradeceu`, true);
  check(`[${deviceName}] a página do cliente não chamou nenhum domínio externo`, external.length === 0, external.join(', '));
  await context.close();
}

// ------------------------------------------------------------------ 3. o escritório vê completo e exporta
for (const r of requests) {
  await admin.goto(r.detailUrl);
  await admin.locator('.an-badge', { hasText: 'Tudo enviado' }).first().waitFor();
  const text = await admin.locator('.page').innerText();
  check(`[${r.name}] o escritório vê a solicitação completa, com a resposta e o arquivo`, text.includes('Simples Nacional') && text.includes('extrato-'));

  check(`[${r.name}] a tela dá a dica de abrir os arquivos em um computador seguro, com o link para saber mais`, (await admin.locator('[data-sem-antivirus]').innerText()).includes('computador seguro') && (await admin.locator('[data-sem-antivirus] a').getAttribute('href')) === '/legal/seguranca');

  const [download] = await Promise.all([admin.waitForEvent('download'), admin.getByRole('link', { name: 'Baixar ZIP' }).click()]);
  const zipPath = join(dir, `${r.name.replace(/\W+/g, '-')}.zip`);
  await download.saveAs(zipPath);
  const { readFileSync } = await import('node:fs');
  const zip = readFileSync(zipPath);
  check(`[${r.name}] o ZIP baixa como arquivo .zip de verdade`, download.suggestedFilename().endsWith('.zip') && zip.subarray(0, 2).toString('latin1') === 'PK');
  check(`[${r.name}] o ZIP traz a pasta do cliente e o extrato com nome padronizado`, zip.includes(Buffer.from(`${r.name}/`)) && zip.includes(Buffer.from('Extrato banc')));

  const pdfResponse = await admin.request.get(`${BASE}${new URL(r.detailUrl).pathname.replace('/solicitacoes/', '/api/solicitacoes/')}/protocolo.pdf`);
  const protocol = await pdfResponse.body();
  check(`[${r.name}] o protocolo em PDF baixa e é um PDF`, pdfResponse.ok() && protocol.subarray(0, 5).toString('latin1') === '%PDF-');
}

// ------------------------------------------------------------------ onboarding: tudo feito, o checklist some; e o e-mail de boas-vindas
await admin.goto(BASE + '/hoje');
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Jô./ }).waitFor();
await admin.locator('.stat-grid').waitFor();
check('com os 3 passos feitos (cliente, pedido e envio), o checklist some do painel', (await admin.locator('[data-onboarding]').count()) === 0);

const mailpit = 'http://localhost:8025/api/v1';
let welcome = null;
for (let tries = 0; tries < 150 && !welcome; tries++) { // o agendador roda a cada 30 s
  const list = await (await fetch(`${mailpit}/messages?limit=50`)).json();
  welcome = list.messages.find((m) => m.To.some((a) => a.Address === email) && m.Subject.includes('Bem-vindo(a) ao TeMandei'));
  if (!welcome) await new Promise((resolve) => setTimeout(resolve, 500));
}
const welcomeBody = welcome ? (await (await fetch(`${mailpit}/message/${welcome.ID}`)).json()).Text : '';
check('o e-mail de boas-vindas chegou ao administrador, com os 3 passos e o link do painel', welcomeBody.includes('Olá, Jô Jornada!') && welcomeBody.includes('Cadastrar o primeiro cliente') && welcomeBody.includes('/hoje') && welcomeBody.includes('Dicas de início'));

check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
if (failed.length > 0) process.exit(1);
