/*
 * Acessibilidade automática (axe-core, regras WCAG 2.x A e AA) nas telas do painel, na página do cliente e na landing, no tema
 * claro e no escuro. Pega o que máquina pega (contraste, nome acessível, rótulo de campo, ARIA inválido, ordem de títulos);
 * NÃO substitui o teste com leitor de tela de verdade (NVDA, VoiceOver), que continua pendente.
 *
 * Pré-requisitos: `make up`, o backend (perfil local) e `make fronts` em execução.
 * Uso:  node e2e/flow-a11y.mjs        (BASE, CLIENT_BASE e LANDING mudam os endereços; AXE_VERBOSE=1 lista os elementos)
 */
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './require-open-signup.mjs';
import { semTour } from './sem-tour.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Comando SQL no Postgres do `make up`: a aplicação não deixa criar solicitação com prazo no passado, então o atraso é fabricado aqui. */
function sql(statement) {
  execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'temandei', '-v', 'ON_ERROR_STOP=1', '-c', statement],
    { cwd: ROOT, stdio: 'pipe' });
}

const BASE = process.env.BASE ?? 'http://localhost:4200';
const CLIENT_BASE = process.env.CLIENT_BASE ?? 'http://localhost:4201';
const LANDING = process.env.LANDING ?? 'http://localhost:4300';
const VERBOSE = !!process.env.AXE_VERBOSE;
const stamp = Date.now();
const email = `a11y-${stamp}@teste.com`;
const password = 'Cafe-com-leite-2026';

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

const browser = await chromium.launch();
const context = await semTour(await browser.newContext({ viewport: { width: 1200, height: 900 } }));
const admin = await context.newPage();

async function api(page, method, path, body) {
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

/** Roda o axe na página como está e conta as violações (todas, de qualquer gravidade). */
async function audit(page, name, theme = 'claro') {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const summary = violations.map((v) => `${v.id} (${v.impact}, ${v.nodes.length}x)`).join('; ');
  check(`${name} [${theme}]: sem violações de acessibilidade`, violations.length === 0, summary);
  if (VERBOSE) {
    for (const v of violations) {
      console.log(`      ${v.id}: ${v.help}`);
      for (const n of v.nodes.slice(0, 3)) console.log(`        ${n.target.join(' ')}  ${n.failureSummary?.split('\n')[1] ?? ''}`);
    }
  }
}

async function setTheme(page, theme) {
  await page.evaluate((t) => {
    // sem transição de cor: o axe mediria um meio-termo entre o tema claro e o escuro
    if (!document.getElementById('sem-transicao')) {
      const style = document.createElement('style');
      style.id = 'sem-transicao';
      style.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
      document.head.appendChild(style);
    }
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('temandei-tema', t); } catch { /* sem armazenamento */ }
  }, theme);
  await page.waitForTimeout(150);
}

/** Visita a tela, espera ela assentar e audita nos dois temas. */
async function visit(page, base, path, name, ready) {
  await page.goto(base + path);
  if (ready) await ready(page);
  await page.waitForLoadState('networkidle').catch(() => undefined);
  for (const theme of ['light', 'dark']) {
    await setTheme(page, theme);
    await audit(page, name, theme === 'light' ? 'claro' : 'escuro');
  }
  await setTheme(page, 'light');
}

// ------------------------------------------------------------------ telas sem login
await visit(admin, BASE, '/entrar', 'login', (p) => p.getByRole('button', { name: 'Entrar', exact: true }).waitFor());
await visit(admin, BASE, '/cadastrar', 'cadastro', (p) => p.getByRole('button', { name: 'Criar conta' }).waitFor());
await visit(admin, BASE, '/esqueci-senha', 'esqueci a senha', (p) => p.locator('h1').waitFor());
await visit(admin, BASE, '/legal/privacidade', 'política de privacidade', (p) => p.locator('h1').waitFor());

// ------------------------------------------------------------------ conta e dados de teste
await admin.goto(BASE + '/cadastrar');
await admin.getByLabel('Nome do escritório').fill('Escritório Acesso');
await admin.getByLabel('Seu nome').fill('Aline Acesso');
await admin.getByLabel('E-mail').fill(email);
await admin.getByLabel('Senha', { exact: true }).fill(password);
await admin.getByLabel('Confirme a senha').fill(password);
await admin.getByRole('button', { name: 'Criar conta' }).click();
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Aline./ }).waitFor();

const client = await api(admin, 'POST', '/api/clientes', { nome: 'Padaria Acesso', etiquetas: ['mensal'], contatos: [{ nome: 'Rita', email: `rita-${stamp}@teste.com` }] });
const template = await api(admin, 'POST', '/api/modelos', {
  nome: 'Modelo de acesso', categoria: 'FECHAMENTO_MENSAL', prazoPadraoDias: 5, revisadoPorContador: false,
  sequenciaLembretes: [{ ref: 'INICIO', dias: 0, alertaContador: false }, { ref: 'PRAZO', dias: 0, alertaContador: true }],
  itens: [
    { titulo: 'Extrato do banco', instrucao: 'Baixe no aplicativo do banco.', porQue: 'Para conferir as receitas.', tipo: 'ARQUIVO', obrigatorio: true },
    { titulo: 'Faturamento do mês', tipo: 'VALOR', obrigatorio: true, exemplo: '12000,00' },
    { titulo: 'Houve movimento em dinheiro?', tipo: 'SIM_NAO', obrigatorio: false, pedeArquivoSeSim: true },
  ],
});
const request = await api(admin, 'POST', '/api/solicitacoes', { clienteId: client.body.id, modeloId: template.body.id, lembretesAutomaticos: false });
check('dados de teste criados', client.status === 201 && template.status === 201 && request.status === 201);

// ------------------------------------------------------------------ painel
await visit(admin, BASE, '/hoje', 'início', (p) => p.locator('h1').waitFor());
await visit(admin, BASE, '/clientes', 'clientes', (p) => p.locator('table tbody tr').first().waitFor());
await visit(admin, BASE, '/clientes/novo', 'novo cliente', (p) => p.locator('h1').waitFor());
await visit(admin, BASE, '/clientes/importar', 'importar clientes', (p) => p.locator('h1').waitFor());
await visit(admin, BASE, `/clientes/${client.body.id}`, 'cliente com contatos (um em edição)', async (p) => {
  await p.locator('app-contact-card').first().waitFor();
  await p.getByRole('button', { name: 'Editar' }).first().click();
  await p.locator('app-contact-fields').waitFor();
});
await visit(admin, BASE, '/solicitacoes', 'solicitações', (p) => p.locator('table tbody tr').first().waitFor());
await visit(admin, BASE, '/solicitacoes/nova', 'nova solicitação', (p) => p.locator('#cliente').waitFor());
await visit(admin, BASE, `/solicitacoes/${request.body.solicitacao.id}`, 'solicitação aberta', (p) => p.locator('h1').waitFor());

// atrasada há muito tempo: "Paradas" no painel e na lista, o aviso na solicitação e as janelas de novo prazo, encerrar e reabrir
const requestUrl = `/solicitacoes/${request.body.solicitacao.id}`;
const auditBoth = async (name) => {
  for (const theme of ['light', 'dark']) {
    await setTheme(admin, theme);
    await audit(admin, name, theme === 'light' ? 'claro' : 'escuro');
  }
  await setTheme(admin, 'light');
};
const hoje = new Date();
hoje.setDate(hoje.getDate() - 100); // calendário do computador, como a tela: o current_date do banco é UTC e adianta o dia à noite
sql(`update solicitacao set prazo = date '${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}' where id = '${request.body.solicitacao.id}'`);
await visit(admin, BASE, '/hoje', 'início com solicitação parada', (p) => p.locator('[data-paradas]').waitFor());
await visit(admin, BASE, '/solicitacoes?situacao=PARADAS', 'solicitações paradas', (p) => p.locator('table tbody tr [data-parada]').waitFor());
await visit(admin, BASE, requestUrl, 'solicitação parada (aviso)', (p) => p.locator('[data-parada-aviso]').waitFor());
await admin.locator('[data-novo-prazo]').click();
await admin.locator('#novo-prazo').waitFor();
await auditBoth('janela de novo prazo');
await admin.keyboard.press('Escape');
await admin.locator('[data-encerrar]').click();
await admin.locator('#motivo-encerrar').fill('O cliente mudou de contador');
await auditBoth('janela de encerrar');
await admin.locator('[data-confirmar-encerrar]').click();
await admin.locator('[data-encerrada]').waitFor();
await auditBoth('solicitação encerrada');
await admin.locator('[data-reabrir]').click();
await admin.locator('#reabrir-prazo').waitFor();
await auditBoth('janela de reabrir');
await admin.locator('[data-confirmar-reabrir]').click();
await admin.locator('[data-novo-prazo]').waitFor(); // reaberta: as telas seguintes contam com a solicitação em andamento

await visit(admin, BASE, '/modelos', 'modelos', (p) => p.locator('article').first().waitFor());
await visit(admin, BASE, '/modelos/novo', 'novo modelo (escolha de começo)', (p) => p.locator('[data-comecar]').waitFor());
await visit(admin, BASE, `/modelos/${template.body.id}`, 'editor de modelo', async (p) => {
  await p.locator('#nome').waitFor();
  await p.locator('[data-resumo]').waitFor();
  await p.getByRole('button', { name: 'Mais opções' }).first().click(); // item aberto
  await p.getByRole('button', { name: 'Personalizar' }).click(); // lembretes abertos
  await p.locator('#item-menu-0').click(); // menu aberto
});
await visit(admin, BASE, '/recorrencias', 'recorrências', (p) => p.locator('h1').waitFor());
await visit(admin, BASE, '/equipe', 'equipe', (p) => p.locator('h1').waitFor());
await visit(admin, BASE, '/assinatura', 'assinatura', (p) => p.locator('h1').waitFor());
await visit(admin, BASE, '/configuracoes', 'configurações', (p) => p.locator('[data-cartao]').first().waitFor());
await visit(admin, BASE, '/minha-conta', 'minha conta', (p) => p.locator('[data-cartao]').first().waitFor());

// painel no celular: a lista em cartões, o menu em gaveta aberta e o editor com a barra de salvar
await admin.setViewportSize({ width: 390, height: 844 });
await visit(admin, BASE, '/solicitacoes', 'solicitações no celular (cartões)', (p) => p.locator('table tbody tr').first().waitFor());
await visit(admin, BASE, `/modelos/${template.body.id}`, 'editor de modelo no celular', async (p) => {
  await p.locator('#nome').fill('Modelo de acesso (alterado)');
  await p.locator('.savebar').waitFor();
});
await admin.goto(BASE + '/hoje');
await admin.locator('#abrir-menu').click();
await admin.locator('#fechar-menu').waitFor({ state: 'visible' });
for (const theme of ['light', 'dark']) {
  await setTheme(admin, theme);
  await audit(admin, 'menu em gaveta aberto (celular)', theme === 'light' ? 'claro' : 'escuro');
}
await setTheme(admin, 'light');
await admin.keyboard.press('Escape');
await admin.setViewportSize({ width: 1200, height: 900 });

// janelas (diálogos): biblioteca de itens e "Como o cliente vê"
await admin.goto(BASE + `/modelos/${template.body.id}`);
await admin.locator('#abrir-biblioteca').click();
await admin.locator('#biblioteca-busca').waitFor();
for (const theme of ['light', 'dark']) {
  await setTheme(admin, theme);
  await audit(admin, 'janela da biblioteca de itens', theme === 'light' ? 'claro' : 'escuro');
}
await setTheme(admin, 'light');
await admin.keyboard.press('Escape');
await admin.locator('#ver-como-cliente').click();
await admin.locator('[data-previa-cliente]').waitFor();
await audit(admin, 'janela "Como o cliente vê"');
await admin.keyboard.press('Escape');

// ------------------------------------------------------------------ página do cliente (celular) e landing
const link = request.body.link.replace(/^https?:\/\/[^/]+/, CLIENT_BASE);
const phone = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage();
await visit(phone, '', link, 'página do cliente', (p) => p.getByText('Extrato do banco').first().waitFor({ timeout: 20000 }));

const landing = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
await visit(landing, LANDING, '/', 'landing', (p) => p.locator('h1').first().waitFor());

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
