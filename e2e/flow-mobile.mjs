/*
 * Painel no celular (390 px): o menu é uma gaveta (fechada fica fora do foco e do leitor de tela, abre por botão, fecha por X, fundo,
 * Esc ou ao escolher uma tela), o conteúdo começa logo abaixo da barra do topo, as tabelas viram cartões, nenhuma tela rola para o
 * lado e o editor de modelos usa a largura inteira. De volta ao computador, o menu lateral reaparece.
 *
 * Pré-requisitos: `make up`, o backend (perfil local) e o painel (4200) em execução.
 * Uso:  node e2e/flow-mobile.mjs        (BASE muda o endereço; SHOTS salva capturas de tela)
 */
import { chromium } from 'playwright';
import './require-open-signup.mjs';
import { semTour } from './sem-tour.mjs';

const BASE = process.env.BASE ?? 'http://localhost:4200';
const SHOTS = process.env.SHOTS;
const stamp = Date.now();
const email = `celular-${stamp}@teste.com`;
const password = 'Cafe-com-leite-2026';

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

const browser = await chromium.launch();
const errors = [];
const page = await (await semTour(await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true }))).newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
});
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

async function api(method, path, body) {
  return page.evaluate(async ({ method, path, body }) => {
    const xsrf = document.cookie.split('; ').find((c) => c.startsWith('XSRF-TOKEN='))?.split('=')[1];
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(xsrf ? { 'X-XSRF-TOKEN': decodeURIComponent(xsrf) } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  }, { method, path, body });
}

async function until(read, attempts = 30) {
  for (let i = 0; i < attempts; i++) {
    try { if (await read()) return true; } catch { /* a tela ainda está mudando */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

const hasHorizontalScroll = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
const focusedId = () => page.evaluate(() => document.activeElement?.id ?? '');

// ------------------------------------------------------------------ conta e dados
await page.goto(BASE + '/cadastrar');
await page.getByLabel('Nome do escritório').fill('Escritório Celular');
await page.getByLabel('Seu nome').fill('Celina Celular');
await page.getByLabel('E-mail').fill(email);
await page.getByLabel('Senha', { exact: true }).fill(password);
await page.getByLabel('Confirme a senha').fill(password);
await page.getByRole('button', { name: 'Criar conta' }).click();
await page.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Celina./ }).waitFor();

const client = await api('POST', '/api/clientes', { nome: 'Padaria do Celular', etiquetas: ['mensal'], contatos: [{ nome: 'Rita', email: `rita-${stamp}@teste.com` }] });
const template = await api('POST', '/api/modelos', {
  nome: 'Modelo do celular', categoria: 'FECHAMENTO_MENSAL', prazoPadraoDias: 5, revisadoPorContador: false,
  sequenciaLembretes: [{ ref: 'INICIO', dias: 0, alertaContador: false }],
  itens: [
    { titulo: 'Extrato do banco com um título bem comprido para conferir que ele usa a linha inteira no celular', tipo: 'ARQUIVO', obrigatorio: true },
    { titulo: 'Faturamento do mês', tipo: 'VALOR', obrigatorio: true },
  ],
});
const request = await api('POST', '/api/solicitacoes', { clienteId: client.body.id, modeloId: template.body.id, lembretesAutomaticos: false });
check('dados de teste criados', client.status === 201 && template.status === 201 && request.status === 201);

// ------------------------------------------------------------------ a gaveta do menu
await page.goto(BASE + '/hoje');
await page.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Celina./ }).waitFor();
check('no celular há uma barra no topo com o botão do menu', await page.locator('.topbar-m').isVisible() && await page.locator('#abrir-menu').isVisible());
check('o menu não ocupa a tela: o conteúdo começa logo abaixo da barra (menos de 140 px do topo)', (await page.locator('main').evaluate((el) => el.getBoundingClientRect().top)) < 140);
check('com a gaveta fechada, os links ficam fora da tela e do foco do teclado',
  !(await page.getByRole('link', { name: 'Clientes', exact: true }).isVisible()) && (await page.locator('#menu-principal').getAttribute('inert')) !== null);
check('o botão diz que o menu está fechado', (await page.locator('#abrir-menu').getAttribute('aria-expanded')) === 'false');
await shot('40-celular-hoje');

await page.locator('#abrir-menu').click();
check('o botão abre a gaveta', await until(async () => await page.getByRole('link', { name: 'Clientes', exact: true }).isVisible()));
check('o foco vai para o botão de fechar e o botão do menu diz "aberto"', await until(async () => (await focusedId()) === 'fechar-menu')
  && (await page.locator('#abrir-menu').getAttribute('aria-expanded')) === 'true');
check('o fundo escurece e a página de trás não rola', await page.locator('.menu-backdrop').isVisible() && (await page.evaluate(() => document.body.style.overflow)) === 'hidden');
check('a gaveta traz o usuário, o tema e o sair', await page.locator('.user-card').isVisible() && await page.getByRole('button', { name: 'Sair' }).isVisible());
await shot('41-celular-menu');

await page.keyboard.press('Escape');
check('Esc fecha a gaveta e devolve o foco ao botão que a abriu', await until(async () => !(await page.getByRole('link', { name: 'Clientes', exact: true }).isVisible()) && (await focusedId()) === 'abrir-menu'));

await page.locator('#abrir-menu').click();
await page.getByRole('link', { name: 'Solicitações', exact: true }).click();
await page.waitForURL(/\/solicitacoes$/);
check('escolher uma tela navega e fecha a gaveta', await until(async () => !(await page.getByRole('link', { name: 'Clientes', exact: true }).isVisible())));

await page.locator('#abrir-menu').click();
await page.locator('#fechar-menu').waitFor({ state: 'visible' });
await page.mouse.click(370, 400); // no fundo escurecido, à direita da gaveta
check('tocar no fundo fecha a gaveta', await until(async () => !(await page.getByRole('link', { name: 'Clientes', exact: true }).isVisible())));
check('depois de fechar a página volta a rolar', (await page.evaluate(() => document.body.style.overflow)) === '');

// ------------------------------------------------------------------ telas curtas, tabelas e largura
await page.goto(BASE + '/recorrencias');
await page.getByRole('heading', { name: 'Recorrências' }).waitFor();
const topOfMain = await page.locator('main').evaluate((el) => el.getBoundingClientRect().top);
check('uma tela curta não ganha um vazio entre a barra do topo e o conteúdo', topOfMain <= 60, `conteúdo a ${Math.round(topOfMain)} px`);

await page.goto(BASE + '/solicitacoes');
await page.locator('table tbody tr').first().waitFor();
const row = page.locator('table tbody tr').first();
check('a lista de solicitações vira cartões (a linha é um bloco flexível, sem cabeçalho de tabela)',
  (await row.evaluate((el) => getComputedStyle(el).display)) === 'flex' && (await page.locator('thead').first().evaluate((el) => el.getBoundingClientRect().width)) <= 2);
check('cada dado do cartão diz de que coluna é', (await row.innerText()).length > 0
  && (await row.locator('td[data-label]').count()) >= 2);
await shot('42-celular-solicitacoes');

const pages = [['/hoje', 'início'], ['/solicitacoes', 'solicitações'], ['/clientes', 'clientes'], ['/modelos', 'modelos'], ['/recorrencias', 'recorrências'],
  ['/equipe', 'equipe'], ['/assinatura', 'assinatura'], ['/configuracoes', 'configurações'], ['/minha-conta', 'minha conta'], ['/solicitacoes/nova', 'nova solicitação'],
  ['/clientes/novo', 'novo cliente'], [`/solicitacoes/${request.body.solicitacao.id}`, 'solicitação aberta'], [`/modelos/${template.body.id}`, 'editor de modelo']];
const overflowing = [];
for (const [path, name] of pages) {
  await page.goto(BASE + path);
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(250);
  if (await hasHorizontalScroll()) overflowing.push(name);
}
check('nenhuma tela do painel rola para o lado no celular', overflowing.length === 0, overflowing.join(', '));

// ------------------------------------------------------------------ editor de modelos
await page.goto(BASE + `/modelos/${template.body.id}`);
await page.locator('#item-titulo-0').waitFor();
const titleWidth = await page.locator('#item-titulo-0').evaluate((el) => el.getBoundingClientRect().width);
check('no editor o título do item usa a largura inteira (não fica cortado em 15 letras)', titleWidth > 280, `${Math.round(titleWidth)} px`);
await page.locator('#nome').fill('Modelo do celular (alterado)');
await page.locator('.savebar').waitFor();
const barHeight = await page.locator('.savebar').evaluate((el) => el.getBoundingClientRect().height);
check('a barra de salvar fica compacta (até 140 px, com o botão de arquivar) e não cobre meia tela', barHeight <= 140, `${Math.round(barHeight)} px`);
check('o "Como o cliente vê" vira só o ícone, mas continua com nome para o leitor de tela',
  (await page.locator('#ver-como-cliente .hide-m').isHidden()) && (await page.locator('#ver-como-cliente').getAttribute('aria-label')) === 'Como o cliente vê');
check('Salvar e Salvar e pedir agora cabem na barra', await page.locator('#salvar-modelo').isVisible() && await page.locator('#salvar-e-pedir').isVisible());
await shot('43-celular-editor');
await page.locator('#item-menu-0').click();
check('o menu "⋯" do item cabe na tela', await (async () => {
  const box = await page.locator('.menu__list').boundingBox();
  return !!box && box.x >= 0 && box.x + box.width <= 390;
})());
await page.keyboard.press('Escape');

// ------------------------------------------------------------------ de volta ao computador
await page.setViewportSize({ width: 1200, height: 800 });
await page.goto(BASE + '/hoje');
await page.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Celina./ }).waitFor();
check('no computador o menu lateral está sempre à vista e a barra do topo some',
  await page.getByRole('link', { name: 'Clientes', exact: true }).isVisible() && !(await page.locator('.topbar-m').isVisible())
  && (await page.locator('#menu-principal').getAttribute('inert')) === null);
await page.setViewportSize({ width: 390, height: 844 });
check('voltar a estreitar a janela esconde o menu de novo', await until(async () => !(await page.getByRole('link', { name: 'Clientes', exact: true }).isVisible())));

check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
