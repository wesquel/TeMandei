/*
 * Fluxo de uma solicitação atrasada há muito tempo no navegador: ela sai de "Atrasadas" e do topo do painel e vira "Parada"; o
 * escritório dá um novo prazo, encerra sem concluir (o cliente vê que foi encerrada) e reabre; e os dias de atraso são configuráveis.
 *
 * Pré-requisitos: `make up`, o backend (perfil local, com o cadastro aberto), `make fronts` (painel 4200 e cliente 4201).
 * Uso:  node e2e/flow-closing.mjs     (BASE e CLIENT_BASE mudam os endereços; SHOTS salva capturas de tela)
 *
 * Para fabricar o atraso, o fluxo muda o prazo direto no banco do `make up` (docker compose exec ... psql): a aplicação, de propósito,
 * não deixa criar uma solicitação com prazo no passado.
 */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './require-open-signup.mjs';
import { semTour } from './sem-tour.mjs';

const BASE = process.env.BASE ?? 'http://localhost:4200';
const CLIENT_BASE = process.env.CLIENT_BASE ?? 'http://localhost:4201';
const SHOTS = process.env.SHOTS;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const stamp = Date.now();
const email = `adm-${stamp}@teste.com`;
const password = 'Cafe-com-leite-2026';
const CLIENT_NAME = 'Cliente Parado';

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

const eventually = async (read, expected, ms = 4000) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (typeof expected === 'function' ? expected(value) : value === expected) return true;
    if (Date.now() > end) return false;
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
};

/** Roda um comando SQL no Postgres do `make up` (nada de acento no comando: o Windows estraga o argumento). */
function sql(statement) {
  execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'temandei', '-v', 'ON_ERROR_STOP=1', '-c', statement],
    { cwd: ROOT, stdio: 'pipe' });
}
/** O prazo da solicitação do cliente deste fluxo passa a ser daqui a `dias` dias (negativo = atrasada). */
const prazoEm = (dias) => {
  // a data sai do calendário do computador (o mesmo da tela e do fuso do escritório), não do current_date do banco, que é UTC e
  // vira o dia seguinte às 21h de Brasília
  const d = new Date();
  d.setDate(d.getDate() + dias);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  sql(`update solicitacao set prazo = date '${iso}' where cliente_nome = '${CLIENT_NAME}'`);
};

/** "dd/MM/yyyy" de hoje + dias, no calendário do computador (o mesmo que a tela usa). */
const dataBr = (dias) => {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};

const browser = await chromium.launch();
const errors = [];
const watch = (page) => {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
  });
};
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(450); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); } };

// ------------------------------------------------------------------ conta, cliente e uma solicitação
const admin = await (await semTour(await browser.newContext({ viewport: { width: 1200, height: 900 } }))).newPage();
watch(admin);
await admin.goto(BASE + '/cadastrar');
await admin.getByLabel('Nome do escritório').fill('Escritório Atrasos');
await admin.getByLabel('Seu nome').fill('Ana Silva');
await admin.getByLabel('E-mail').fill(email);
await admin.getByLabel('Senha', { exact: true }).fill(password);
await admin.getByLabel('Confirme a senha').fill(password);
await admin.getByRole('button', { name: 'Criar conta' }).click();
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Ana./ }).waitFor();

await admin.goto(BASE + '/clientes/novo');
await admin.getByLabel('Nome do cliente').fill(CLIENT_NAME);
await admin.getByLabel('Nome do contato').fill('Sr. Joao');
await admin.getByLabel('E-mail').fill('joao@parado.com');
await admin.getByRole('button', { name: 'Criar cliente' }).click();
await admin.getByText('Cliente criado com o contato.').waitFor();

await admin.goto(BASE + '/solicitacoes/nova');
await admin.locator('#cliente').click();
await admin.locator('#cliente').fill('Parado');
await admin.getByRole('option', { name: CLIENT_NAME }).click();
await admin.locator('#modelo').click();
await admin.locator('#modelo').fill('IRPF 2027');
await admin.locator('.combo__option', { hasText: 'IRPF 2027' }).first().click();
await admin.locator('.pick__row').first().waitFor();
await admin.getByRole('button', { name: 'Criar solicitação' }).click();
await admin.getByText('Solicitação criada.').waitFor();
const link = (await admin.locator('.copy-box code').innerText()).trim();
await admin.getByRole('link', { name: 'Ver solicitação' }).click();
await admin.waitForURL(/\/solicitacoes\/[0-9a-f-]{36}$/);
const detailUrl = admin.url();
check('"Ver solicitação" leva à tela de detalhe', /\/solicitacoes\/[0-9a-f-]{36}$/.test(detailUrl), detailUrl);

// ------------------------------------------------------------------ D. atrasada há 100 dias vira "parada"
const estatistica = (rotulo) => admin.locator(`.an-stat:has(.an-stat-label:text-is("${rotulo}")) .an-stat-value`);
prazoEm(-2);
await admin.goto(BASE + '/hoje');
await admin.locator('.stat-grid').waitFor();
check('atrasada há 2 dias: conta em "Atrasadas" e não há cartão de paradas',
  (await estatistica('Atrasadas').innerText()) === '1' && (await admin.locator('[data-paradas]').count()) === 0);
check('atrasada há 2 dias: aparece em "Precisa de você"', (await admin.locator('.rows .row').count()) === 1);

prazoEm(-100);
await admin.goto(BASE + '/hoje');
await admin.locator('.stat-grid').waitFor();
check('atrasada há 100 dias: sai de "Atrasadas"', (await estatistica('Atrasadas').innerText()) === '0');
check('atrasada há 100 dias: aparece o cartão "Paradas" com 1', (await admin.locator('[data-paradas] .an-stat-value').innerText()) === '1');
check('atrasada há 100 dias: continua em andamento, sem sumir', (await estatistica('Em andamento').innerText()) === '1');
check('atrasada há 100 dias: sai do topo do painel ("Precisa de você" vazio)', (await admin.locator('.rows .row').count()) === 0
  && (await admin.getByText('Tudo em dia').count()) === 1);
await shot(admin, '31-painel-com-parada');

await admin.locator('[data-paradas]').click();
await admin.getByRole('heading', { name: 'Solicitações', level: 1 }).waitFor();
check('o cartão leva à lista já filtrada por "Paradas"', /situacao=PARADAS/.test(admin.url())
  && (await admin.locator('.an-tab[aria-pressed="true"]').innerText()).trim() === 'Paradas');
await admin.locator('tbody tr').first().waitFor();
check('a lista mostra a parada com a etiqueta "Parada" (e não "Atrasada")', (await admin.locator('tbody tr [data-parada]').count()) === 1
  && (await admin.locator('tbody tr').getByText('Atrasada', { exact: true }).count()) === 0);
await admin.getByRole('button', { name: 'Atrasadas', exact: true }).click();
await admin.getByText('Nenhuma solicitação com essa situação.').waitFor();
check('o filtro "Atrasadas" não traz a parada', true);

await admin.goto(detailUrl);
await admin.locator('[data-parada-aviso]').waitFor();
check('a tela da solicitação explica: atrasada há 100 dias, em "Paradas"', (await admin.locator('[data-parada-aviso]').innerText()).includes('100 dias'));
check('a etiqueta do cabeçalho é "Parada"', (await admin.locator('.header-side [data-parada]').count()) === 1);
await shot(admin, '32-detalhe-parada');

// ------------------------------------------------------------------ A. novo prazo
await admin.locator('[data-novo-prazo]').click();
await admin.locator('#novo-prazo').waitFor();
check('a janela de novo prazo já vem com uma data válida', await admin.locator('[data-confirmar-prazo]').isEnabled());
await admin.locator('#novo-prazo').fill('2020-01-01');
check('uma data que já passou não deixa confirmar', await eventually(() => admin.locator('[data-confirmar-prazo]').isDisabled(), true));
await admin.getByRole('button', { name: '+30 dias' }).click();
check('o atalho "+30 dias" preenche a data', await eventually(() => admin.locator('#novo-prazo').inputValue(), (v) => v.split('-').reverse().join('/') === dataBr(30)));
await admin.locator('#motivo-prazo').fill('Cliente pediu mais tempo');
await shot(admin, '33-janela-novo-prazo');
await admin.locator('[data-confirmar-prazo]').click();
await admin.getByText(/Prazo atualizado/).waitFor();
check('o novo prazo aparece no cabeçalho', await eventually(() => admin.locator('.meta').innerText(), (t) => t.includes(dataBr(30))));
check('sem atraso: saem o aviso e a etiqueta de parada', (await admin.locator('[data-parada-aviso]').count()) === 0
  && (await admin.locator('[data-parada]').count()) === 0);
await admin.getByRole('button', { name: 'Histórico' }).click();
await admin.getByText('Prazo alterado').waitFor();
check('o histórico guarda o prazo anterior, o novo e o motivo', (await admin.locator('.timeline').innerText()).includes('Cliente pediu mais tempo')
  && (await admin.locator('.timeline').innerText()).includes(dataBr(30)));
await admin.keyboard.press('Escape');
await admin.goto(BASE + '/hoje');
await admin.locator('.stat-grid').waitFor();
check('com o prazo novo, não há mais paradas no painel', (await admin.locator('[data-paradas]').count()) === 0);

// ------------------------------------------------------------------ B. encerrar sem concluir
prazoEm(-100);
await admin.goto(detailUrl);
await admin.locator('[data-encerrar]').click();
await admin.locator('#motivo-encerrar').waitFor();
check('encerrar exige um motivo', await admin.locator('[data-confirmar-encerrar]').isDisabled());
await admin.locator('#motivo-encerrar').fill('ab');
check('um motivo curto demais não vale', await admin.locator('[data-confirmar-encerrar]').isDisabled());
await admin.locator('#motivo-encerrar').fill('O cliente mudou de contador');
await shot(admin, '34-janela-encerrar');
await admin.locator('[data-confirmar-encerrar]').click();
await admin.locator('[data-encerrada]').waitFor();
const banner = await admin.locator('[data-encerrada]').innerText();
check('o aviso de encerrada traz a data e o motivo', banner.includes('O cliente mudou de contador') && banner.includes(dataBr(0)), banner.slice(0, 90));
check('encerrada: somem os botões de editar (novo prazo, encerrar, link, conclusão)', (await admin.locator('[data-novo-prazo]').count()) === 0
  && (await admin.locator('[data-encerrar]').count()) === 0 && (await admin.getByRole('button', { name: 'Concluir solicitação' }).count()) === 0
  && (await admin.getByRole('button', { name: /Gerar novo link/ }).count()) === 0);
check('encerrada: o botão "Reabrir" aparece', await admin.locator('[data-reabrir]').isVisible());
check('encerrada: a etiqueta do cabeçalho é "Encerrada" e não há mais "Parada"', (await admin.locator('.header-side .an-badge', { hasText: 'Encerrada' }).count()) === 1
  && (await admin.locator('[data-parada]').count()) === 0);
check('encerrada: o ZIP e o protocolo continuam disponíveis', (await admin.getByRole('link', { name: /Baixar ZIP/ }).count()) === 1
  && (await admin.getByRole('link', { name: /Protocolo/ }).count()) === 1);
await shot(admin, '35-detalhe-encerrada');

await admin.goto(BASE + '/hoje');
await admin.locator('.stat-grid').waitFor();
check('encerrada: sai do painel (sem paradas, nada em andamento)', (await admin.locator('[data-paradas]').count()) === 0
  && (await estatistica('Em andamento').innerText()) === '0' && (await admin.locator('.rows .row').count()) === 0);
await admin.goto(BASE + '/solicitacoes');
await admin.locator('tbody tr').first().waitFor();
check('encerrada: continua na lista, com a etiqueta "Encerrada"', (await admin.locator('tbody tr .an-badge', { hasText: 'Encerrada' }).count()) === 1);
await admin.getByRole('button', { name: 'Encerradas', exact: true }).click();
check('o filtro "Encerradas" traz a solicitação', await eventually(() => admin.locator('tbody tr').count(), 1));

// o cliente vê que foi encerrada
const phone = await (await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, hasTouch: true })).newPage();
watch(phone);
await phone.goto(link);
await phone.getByText('Pedido encerrado').first().waitFor();
check('o cliente abre o link e vê "Pedido encerrado"', true);
const cobranca = await phone.getByText(/O prazo era|Faltam \d+ dias|prazo até/).allInnerTexts();
const botoes = await phone.getByRole('button', { name: /Enviar|Escolher|Tirar foto/ }).allInnerTexts();
check('o cliente não é cobrado: sem aviso de prazo nem botão de enviar', cobranca.length === 0 && botoes.length === 0,
  JSON.stringify({ cobranca, botoes }).slice(0, 200));
await shot(phone, '36-cliente-encerrada');

// ------------------------------------------------------------------ B. reabrir
await admin.goto(detailUrl);
await admin.locator('[data-reabrir]').click();
await admin.locator('#reabrir-prazo').waitFor();
check('o prazo antigo já passou: a janela de reabrir pede um novo prazo', (await admin.locator('#reabrir-prazo').inputValue()).split('-').reverse().join('/') === dataBr(7));
await admin.locator('[data-confirmar-reabrir]').click();
await admin.getByText('Solicitação reaberta.').waitFor();
check('reaberta: o aviso de encerrada some e voltam os botões', (await admin.locator('[data-encerrada]').count()) === 0
  && (await admin.locator('[data-novo-prazo]').isVisible()) && (await admin.locator('[data-encerrar]').isVisible()));
check('reaberta: com o prazo novo', await eventually(() => admin.locator('.meta').innerText(), (t) => t.includes(dataBr(7))));
await phone.reload();
await phone.locator('.track__panel--on').waitFor();
check('reaberta: o cliente volta a poder responder', (await phone.getByText('Pedido encerrado').count()) === 0);

// ------------------------------------------------------------------ D. os dias de atraso são configuráveis
await admin.goto(BASE + '/configuracoes');
await admin.locator('#cfg-parada').waitFor();
const salvarCartao = (nome) => admin.locator(`[data-cartao="${nome}"]`).getByRole('button', { name: 'Salvar' });
check('o padrão é 30 dias e o cartão só salva depois de uma mudança', (await admin.locator('#cfg-parada').inputValue()) === '30' && (await salvarCartao('atrasos').isDisabled()));
await admin.locator('#cfg-parada').fill('3');
await salvarCartao('atrasos').click();
check('menos de 7 dias é recusado com mensagem', await eventually(() => admin.locator('.an-alert-danger').innerText().catch(() => ''), (t) => t.includes('7 a 365')));
await admin.locator('#cfg-parada').fill('10');
await salvarCartao('atrasos').click();
await admin.getByText('Configurações salvas.').waitFor();
await admin.reload();
await admin.locator('#cfg-parada').waitFor();
check('os dias de atraso ficam salvos', (await admin.locator('#cfg-parada').inputValue()) === '10');
prazoEm(-12);
await admin.goto(BASE + '/hoje');
await admin.locator('.stat-grid').waitFor();
check('com 10 dias, uma atrasada há 12 dias já é "parada"', (await admin.locator('[data-paradas] .an-stat-value').innerText().catch(() => '')) === '1');

check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
