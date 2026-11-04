/*
 * Fluxo da semana 6 no navegador: exportar a solicitação (ZIP e protocolo em PDF), aviso de retenção, Configurações do escritório
 * (retenção, remetente, logo), o logo e a nota de retenção na página do cliente, e o cancelamento com reativação.
 *
 * Pré-requisitos: `make up`, o backend (perfil local), o painel e a página do cliente em execução.
 * Uso:  node e2e/flow-lifecycle.mjs        (BASE, CLIENT_BASE mudam os endereços)
 */
import { chromium } from 'playwright';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { minimalPdf, minimalPng } from './files.mjs';
import './require-open-signup.mjs';
import { semTour } from './sem-tour.mjs';

const BASE = process.env.BASE ?? 'http://localhost:4200';
const CLIENT_BASE = process.env.CLIENT_BASE ?? 'http://localhost:4201';
const stamp = Date.now();
const adminEmail = `ciclo-${stamp}@teste.com`;
const password = 'Cafe-com-leite-2026';

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

async function eventually(read, test, attempts = 40, waitMs = 250) {
  let last;
  for (let i = 0; i < attempts; i++) {
    last = await read();
    if (test(last)) return true;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  console.log('      (última leitura:', JSON.stringify(last)?.slice(0, 160), ')');
  return false;
}

const browser = await chromium.launch();
const errors = [];
const admin = await (await semTour(await browser.newContext({ viewport: { width: 1200, height: 900 } }))).newPage();
admin.on('pageerror', (e) => errors.push(e.message));
admin.on('console', (m) => {
  if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
});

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

/** O cliente envia um PDF e responde um item, pela API pública (o caminho que a página dele usa). */
async function clientFills(link, items) {
  const token = link.split('/').pop();
  const pdf = minimalPdf('Extrato de teste');
  const started = await (await fetch(`${BASE}/api/public/r/${token}/itens/${items.Extrato}/envios`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nome: 'extrato janeiro.pdf', tamanho: pdf.length }),
  })).json();
  const url = started.upload.url.startsWith('http') ? started.upload.url : BASE + started.upload.url;
  await fetch(url, { method: 'PUT', headers: started.upload.cabecalhos, body: pdf });
  await fetch(`${BASE}/api/public/r/${token}/itens/${items.Extrato}/envios/${started.arquivoId}/concluir`, { method: 'POST' });
  await fetch(`${BASE}/api/public/r/${token}/itens/${items.Regime}/resposta`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ texto: 'Simples Nacional' }),
  });
}

// ------------------------------------------------------------------ conta, solicitação e arquivos
await admin.goto(BASE + '/cadastrar');
await admin.getByLabel('Nome do escritório').fill('Escritório Ciclo');
await admin.getByLabel('Seu nome').fill('Cris Ciclo');
await admin.getByLabel('E-mail').fill(adminEmail);
await admin.getByLabel('Senha', { exact: true }).fill(password);
await admin.getByLabel('Confirme a senha').fill(password);
await admin.getByRole('button', { name: 'Criar conta' }).click();
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Cris./ }).waitFor();

const template = await api('POST', '/api/modelos', {
  nome: 'Fechamento de ciclo',
  categoria: 'FECHAMENTO_MENSAL',
  prazoPadraoDias: 7,
  itens: [
    { titulo: 'Extrato', instrucao: 'Baixe no aplicativo do banco.', tipo: 'ARQUIVO', obrigatorio: true },
    { titulo: 'Regime', instrucao: 'Qual o regime.', tipo: 'TEXTO', obrigatorio: true },
  ],
});
const client = await api('POST', '/api/clientes', { nome: 'Mercado Ciclo', etiquetas: [], contatos: [{ nome: 'Dona Rita', email: `rita-${stamp}@teste.com` }] });
const request = await api('POST', '/api/solicitacoes', { clienteId: client.body.id, modeloId: template.body.id, lembretesAutomaticos: false });
check('solicitação de teste criada', request.status === 201);
const requestId = request.body.solicitacao.id;
const items = Object.fromEntries(request.body.solicitacao.itens.map((i) => [i.titulo, i.id]));
const link = request.body.link;
await clientFills(link, items);

// ------------------------------------------------------------------ exportar
await admin.goto(`${BASE}/solicitacoes/${requestId}`);
await admin.getByRole('link', { name: 'Baixar ZIP' }).waitFor();
check('a tela oferece "Baixar ZIP" e "Protocolo (PDF)"', (await admin.getByRole('link', { name: 'Protocolo (PDF)' }).count()) === 1);
check('os botões apontam para o ZIP e o protocolo da solicitação', (await admin.getByRole('link', { name: 'Baixar ZIP' }).getAttribute('href')) === `/api/solicitacoes/${requestId}/zip`
  && (await admin.getByRole('link', { name: 'Protocolo (PDF)' }).getAttribute('href')) === `/api/solicitacoes/${requestId}/protocolo.pdf`);
const zip = await admin.request.get(`${BASE}/api/solicitacoes/${requestId}/zip`);
const zipBytes = await zip.body();
check('o ZIP baixa como anexo e é um ZIP de verdade', zip.ok() && zipBytes.subarray(0, 2).toString('latin1') === 'PK' && (zip.headers()['content-disposition'] ?? '').includes('attachment') && (zip.headers()['content-disposition'] ?? '').includes('.zip'));
check('o ZIP traz o arquivo com nome padronizado (cliente / mês / item)', zipBytes.includes(Buffer.from('Mercado Ciclo/')) && zipBytes.includes(Buffer.from('01 Extrato.pdf')));
const protocol = await admin.request.get(`${BASE}/api/solicitacoes/${requestId}/protocolo.pdf`);
const pdf = await protocol.body();
check('o protocolo é um PDF', protocol.ok() && pdf.subarray(0, 5).toString('latin1') === '%PDF-');
await admin.reload();
await admin.getByRole('button', { name: 'Histórico' }).click();
const history = await admin.getByRole('dialog').innerText();
await admin.keyboard.press('Escape');
await admin.getByRole('dialog').waitFor({ state: 'detached' });
check('o histórico registra quem baixou o ZIP e o protocolo', history.includes('ZIP dos arquivos baixado') && history.includes('Protocolo em PDF baixado'));
const banner = await admin.locator('.an-alert-info', { hasText: 'serão apagados em' }).innerText();
check('a tela avisa quando os arquivos serão apagados', /\d{2}\/\d{2}\/\d{4}/.test(banner));

// ------------------------------------------------------------------ configurações
await admin.getByRole('link', { name: 'Configurações' }).click();
await admin.getByRole('heading', { name: 'Configurações', level: 1 }).waitFor();
await admin.locator('#cfg-retencao').waitFor();
const salvarCartao = (nome) => admin.locator(`[data-cartao="${nome}"]`).getByRole('button', { name: 'Salvar' });
check('as configurações mostram os padrões (retenção de 90 dias, lembretes das 8h às 20h)', (await admin.locator('#cfg-retencao').inputValue()) === '90'
  && (await admin.locator('#cfg-inicio').inputValue()) === '8' && (await admin.locator('#cfg-fim').inputValue()) === '20');
check('sem alteração, nenhum cartão deixa salvar', (await salvarCartao('escritorio').isDisabled()) && (await salvarCartao('emails').isDisabled()) && (await salvarCartao('arquivos').isDisabled()));
check('o fuso aparece com o nome que a pessoa reconhece', (await admin.locator('#cfg-fuso option:checked').innerText()).includes('Brasília'));
await admin.locator('#cfg-retencao').selectOption('30');
check('mexer na retenção só habilita o Salvar do cartão de arquivos', (await salvarCartao('arquivos').isEnabled()) && (await salvarCartao('emails').isDisabled()));
await salvarCartao('arquivos').click();
await admin.getByText('Configurações salvas.').waitFor();
await admin.locator('#cfg-remetente').fill('Contabilidade Ciclo');
await admin.locator('#cfg-fim').selectOption('18');
await salvarCartao('emails').click();
await admin.getByText('Configurações salvas.').waitFor();
await admin.reload();
await admin.locator('#cfg-retencao').waitFor();
check('as configurações ficam salvas depois de recarregar', (await admin.locator('#cfg-retencao').inputValue()) === '30'
  && (await admin.locator('#cfg-remetente').inputValue()) === 'Contabilidade Ciclo' && (await admin.locator('#cfg-fim').inputValue()) === '18');
await admin.locator('#cfg-retencao').selectOption('outro');
await admin.locator('#cfg-retencao-outro').fill('3');
await salvarCartao('arquivos').click();
check('retenção abaixo de 7 dias é recusada com mensagem', await eventually(() => admin.locator('.an-alert-danger').innerText().catch(() => ''), (t) => t.includes('7 dias')));
await admin.locator('#cfg-retencao').selectOption('30');
await admin.locator('#cfg-inicio').selectOption('19');
await salvarCartao('emails').click();
check('hora final antes da inicial é recusada', await eventually(() => admin.locator('.an-alert-danger').innerText().catch(() => ''), (t) => t.includes('depois da inicial')));
await admin.locator('#cfg-inicio').selectOption('8');
check('voltar ao valor gravado desfaz a alteração: o Salvar do cartão volta a ficar desabilitado', await eventually(() => salvarCartao('emails').isDisabled(), (v) => v === true));
check('a equipe não aparece mais nas configurações (o acesso é pelo menu)', (await admin.locator('[data-cartao="equipe"]').count()) === 0 && (await admin.getByRole('link', { name: 'Gerenciar equipe' }).count()) === 0);

// logo
const dir = mkdtempSync(join(tmpdir(), 'temandei-ciclo-'));
const bad = join(dir, 'logo.png');
writeFileSync(bad, 'isto não é uma imagem');
await admin.locator('#cfg-logo').setInputFiles(bad);
check('um "logo" que não é imagem é recusado', await eventually(() => admin.locator('.an-alert-danger').innerText().catch(() => ''), (t) => t.length > 0));
const good = join(dir, 'logo.png');
writeFileSync(good, minimalPng(120, 60, 90));
await admin.locator('#cfg-logo').setInputFiles(good);
await admin.locator('img.logo-preview').waitFor();
check('o logo enviado aparece na pré-visualização', await eventually(() => admin.locator('img.logo-preview').evaluate((img) => img.naturalWidth), (w) => w > 0));

// a mudança de retenção refaz a data de exclusão da solicitação
await admin.goto(`${BASE}/solicitacoes/${requestId}`);
const banner30 = await admin.locator('.an-alert-info', { hasText: 'serão apagados em' }).innerText();
check('a nova retenção muda a data em que os arquivos serão apagados', banner30 !== banner);

// ------------------------------------------------------------------ página do cliente: logo e retenção
const phone = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
await phone.goto(link.replace(/^https?:\/\/[^/]+/, CLIENT_BASE));
await phone.locator('.topbar').waitFor();
check('a página do cliente mostra o logo do escritório', await eventually(() => phone.locator('img.topbar__logo').evaluate((img) => img.complete && img.naturalWidth > 0).catch(() => false), (ok) => ok));
const note = await phone.locator('.story__note').first().innerText().catch(() => '');
check('a página do cliente diz até quando os arquivos ficam guardados', note.includes('ficam guardados até') || note.includes('apagados'), note);

// remover o logo
await admin.goto(BASE + '/configuracoes');
await admin.getByRole('button', { name: 'Remover logo' }).click();
await admin.getByText('Logo removido.').waitFor();
check('removido o logo, a pré-visualização some', (await admin.locator('img.logo-preview').count()) === 0);

// ------------------------------------------------------------------ cancelamento e reativação
await admin.locator('.danger-details summary').click();
check('o cancelamento fica recolhido numa zona de perigo e, aberto, explica os 30 dias', (await admin.locator('.danger-zone').innerText()).includes('30 dias'));
await admin.getByRole('button', { name: 'Cancelar o escritório' }).click();
const dialog = admin.getByRole('dialog');
await dialog.waitFor();
await dialog.locator('#cfg-senha').fill('senha-errada-123');
await dialog.getByRole('button', { name: 'Cancelar o escritório' }).click();
check('com a senha errada o cancelamento é recusado', await eventually(() => dialog.locator('.an-alert-danger').innerText().catch(() => ''), (t) => t.length > 0));
await dialog.locator('#cfg-senha').fill(password);
await dialog.getByRole('button', { name: 'Cancelar o escritório' }).click();
await dialog.waitFor({ state: 'detached' });
await admin.getByText('Cancelamento pedido').waitFor();
check('o aviso de cancelamento mostra até quando dá para exportar', /\d{2}\/\d{2}\/\d{4}/.test(await admin.locator('.an-alert-warning', { hasText: 'Cancelamento pedido' }).innerText()));
const blocked = await api('POST', '/api/solicitacoes', { clienteId: client.body.id, modeloId: template.body.id });
check('com o cancelamento pedido não dá para criar solicitações', blocked.status === 409 && blocked.body?.code === 'ESCRITORIO_CANCELADO');
check('exportar continua funcionando', (await admin.request.get(`${BASE}/api/solicitacoes/${requestId}/zip`)).ok());
await admin.getByRole('button', { name: 'Reativar o escritório' }).click();
await admin.getByText('Escritório reativado.').waitFor();
check('reativar volta ao normal', (await admin.getByText('Cancelamento pedido').count()) === 0 && (await api('POST', '/api/solicitacoes', { clienteId: client.body.id, modeloId: template.body.id, lembretesAutomaticos: false })).status === 201);

check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
