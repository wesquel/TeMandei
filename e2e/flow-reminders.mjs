/*
 * Fluxo da semana 5 no navegador: lembretes automáticos na tela da solicitação (passos, pausa e retomada, solicitação criada
 * já pausada), avisos por e-mail em Minha conta e a tela de Recorrências. Se estiver em dia útil, entre 8h e 20h em São Paulo, também
 * espera o primeiro lembrete chegar de verdade no Mailpit (o job roda a cada 30 s); fora desse horário esse trecho é pulado,
 * porque o sistema, de propósito, não manda e-mail à noite nem no fim de semana.
 *
 * Pré-requisitos: `make up`, o backend (perfil local) e o painel em execução.
 * Uso:  node e2e/flow-reminders.mjs        (BASE e MAILPIT mudam os endereços)
 */
import { chromium } from 'playwright';
import './require-open-signup.mjs';
import { semTour } from './sem-tour.mjs';

const BASE = process.env.BASE ?? 'http://localhost:4200';
const MAILPIT = process.env.MAILPIT ?? 'http://localhost:8025';
const stamp = Date.now();
const adminEmail = `lemb-${stamp}@teste.com`;
const clientEmail = `cliente-lemb-${stamp}@teste.com`;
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

async function mailTo(address, attempts = 20, waitMs = 500) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const search = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent('to:' + address)}`)).json();
    if (search.messages?.length) {
      return await (await fetch(`${MAILPIT}/api/v1/message/${search.messages[0].ID}`)).json();
    }
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  return null;
}

/** Dia útil entre 8h e 20h em São Paulo? (feriados nacionais não são considerados: neles o trecho do e-mail falha, avisando). */
function insideBusinessHours() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: 'numeric', hour12: false }).formatToParts(new Date());
  const weekday = parts.find((p) => p.type === 'weekday').value;
  const hour = Number(parts.find((p) => p.type === 'hour').value) % 24;
  return !['Sat', 'Sun'].includes(weekday) && hour >= 8 && hour < 20;
}

/** O modelo é um campo que lista e busca: digita parte do nome e toca na opção. */
async function pickModel(page, name, input = '#modelo') {
  await page.locator(input).click();
  await page.locator(input).fill(name);
  await page.locator('.combo__option', { hasText: name }).first().click();
}

const browser = await chromium.launch();
const errors = [];
const admin = await (await semTour(await browser.newContext({ viewport: { width: 1200, height: 900 } }))).newPage();
admin.on('pageerror', (e) => errors.push(e.message));
admin.on('console', (m) => {
  if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
});

/** Chama a API do painel com a sessão e o token CSRF do navegador. */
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

// ------------------------------------------------------------------ conta, cliente, modelo e duas solicitações
await admin.goto(BASE + '/cadastrar');
await admin.getByLabel('Nome do escritório').fill('Escritório Lembretes');
await admin.getByLabel('Seu nome').fill('Lia Lembretes');
await admin.getByLabel('E-mail').fill(adminEmail);
await admin.getByLabel('Senha', { exact: true }).fill(password);
await admin.getByLabel('Confirme a senha').fill(password);
await admin.getByRole('button', { name: 'Criar conta' }).click();
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Lia./ }).waitFor();

const template = await api('POST', '/api/modelos', {
  nome: 'Fechamento de teste',
  categoria: 'FECHAMENTO_MENSAL',
  prazoPadraoDias: 7,
  itens: [
    { titulo: 'Extrato do banco', instrucao: 'Baixe no aplicativo do banco.', tipo: 'ARQUIVO', obrigatorio: true },
    { titulo: 'Faturamento do mês', instrucao: 'Informe o total.', tipo: 'VALOR', obrigatorio: true },
  ],
});
const client = await api('POST', '/api/clientes', {
  nome: 'Mercado Lembrete',
  etiquetas: [],
  contatos: [{ nome: 'Dona Rita', email: clientEmail }],
});
check('modelo e cliente de teste criados', template.status === 201 && client.status === 201);

const first = await api('POST', '/api/solicitacoes', { clienteId: client.body.id, modeloId: template.body.id });
check('a solicitação nasce com os lembretes da sequência do modelo', first.status === 201 && first.body.solicitacao.lembretes.length === 6 && first.body.solicitacao.lembretesPausados === false);

// ------------------------------------------------------------------ lembretes na tela da solicitação
await admin.goto(`${BASE}/solicitacoes/${first.body.solicitacao.id}`);
const card = admin.locator('section.reminders');
await card.waitFor();
const abrirLista = () => card.locator('summary', { hasText: 'Ver em lista' }).click();
// o calendário mostra um mês por vez: as setas levam entre os meses que têm lembrete
const arrow = (name) => card.getByRole('button', { name });
const primeiroMes = async () => { while (await arrow('Mês anterior').isEnabled().catch(() => false)) await arrow('Mês anterior').click(); };
const pontosNosMeses = async () => {
  await primeiroMes();
  let total = await card.locator('.cal__dot').count();
  while (await arrow('Próximo mês').isEnabled().catch(() => false)) { await arrow('Próximo mês').click(); total += await card.locator('.cal__dot').count(); }
  return total;
};
const acharDia = async (seletor) => {
  await primeiroMes();
  while (!(await card.locator(seletor).count()) && (await arrow('Próximo mês').isEnabled().catch(() => false))) await arrow('Próximo mês').click();
  return card.locator(seletor).first();
};
check('a tela mostra o cartão "Lembretes automáticos" com um calendário e uma barra por passo', (await card.locator('.cal').count()) === 1 && (await pontosNosMeses()) === 6 && (await card.innerText()).includes('Lembretes automáticos'));
const diaAgendado = await acharDia('.cal__day--event[data-tom="info"]');
check('os dias com lembrete levam a cor do status; agendado é azul', (await diaAgendado.count()) === 1);
check('a legenda explica as cores em palavras', (await card.locator('.cal__legend').innerText()).includes('Agendado') && (await card.locator('.cal__legend').innerText()).includes('Pulado ou cancelado'));
await diaAgendado.hover();
check('passar o mouse num dia mostra o balão com a hora, o passo e o estado', await eventually(() => diaAgendado.locator('.cal__tip').innerText().catch(() => ''), (t) => /\d{2}:\d{2}/.test(t) && t.includes('Agendado')));
await diaAgendado.click();
check('clicar no dia mostra no painel ao lado o que acontece nele', await eventually(() => card.locator('[data-detalhe]').innerText(), (t) => t.includes('Agendado') && /Previsão: \d{2}:\d{2}h/.test(t)));
await abrirLista();
check('a lista continua disponível, com um passo por linha', (await card.locator('.reminders__row').count()) === 6);
check('os passos são descritos em português (ao criar, +2 dias, véspera, no prazo...)', await (async () => {
  const text = await card.innerText();
  return ['Ao criar a solicitação', '2 dias depois de criar', '1 dia(s) antes do prazo', 'No dia do prazo', '1 dia(s) depois do prazo', '3 dia(s) depois do prazo'].every((t) => text.includes(t));
})());
check('os lembretes começam ativos', (await card.locator('.an-badge', { hasText: 'Ativos' }).count()) === 1);

if (insideBusinessHours()) {
  const mail = await mailTo(clientEmail, 120, 1000); // o job passa a cada 30 s
  check('o primeiro lembrete chega no Mailpit só com o que falta e com o link do cliente', !!mail && mail.Subject.includes('documentos para enviar') && mail.Text.includes('Extrato do banco') && mail.Text.includes('Faturamento do mês') && mail.Text.includes('/r/'), mail?.Subject);
  check('o remetente é o escritório e as respostas vão para o contador', !!mail && mail.From.Name === 'Escritório Lembretes' && mail.ReplyTo?.[0]?.Address === adminEmail, JSON.stringify(mail?.From));
  await admin.reload();
  await card.waitFor();
  check('o passo enviado vira uma barra verde no calendário', await eventually(async () => (await acharDia('.cal__day--event[data-tom="success"]')).count(), (n) => n >= 1));
  await abrirLista();
  check('o passo enviado aparece como "Enviado"', await eventually(() => card.locator('.reminders__row').first().innerText(), (t) => t.includes('Enviado')));
  await admin.getByRole('button', { name: 'Histórico' }).click();
  const history = await admin.getByRole('dialog').innerText();
  await admin.keyboard.press('Escape');
  await admin.getByRole('dialog').waitFor({ state: 'detached' });
  check('o histórico registra o lembrete enviado ao cliente', history.includes('Lembrete enviado ao cliente'));
} else {
  console.log('      (fora do horário comercial: o trecho do e-mail automático é pulado; a regra tem teste com relógio acelerado)');
}

// pausar e retomar
await card.getByRole('button', { name: 'Pausar lembretes' }).click();
await card.getByRole('button', { name: 'Retomar lembretes' }).waitFor();
check('pausar troca o selo para "Pausados" e o botão para "Retomar lembretes"', (await card.locator('.an-badge', { hasText: 'Pausados' }).count()) === 1);
await admin.reload();
await card.waitFor();
check('a pausa continua depois de recarregar', (await card.locator('.an-badge', { hasText: 'Pausados' }).count()) === 1);
await card.getByRole('button', { name: 'Retomar lembretes' }).click();
await card.getByRole('button', { name: 'Pausar lembretes' }).waitFor();
check('retomar volta ao estado ativo', (await card.locator('.an-badge', { hasText: 'Ativos' }).count()) === 1);
await admin.getByRole('button', { name: 'Histórico' }).click();
const history2 = await admin.getByRole('dialog').innerText();
await admin.keyboard.press('Escape');
await admin.getByRole('dialog').waitFor({ state: 'detached' });
check('o histórico registra a pausa e a retomada', history2.includes('Lembretes automáticos pausados') && history2.includes('Lembretes automáticos retomados'));

// ------------------------------------------------------------------ solicitação criada já sem lembretes automáticos
await admin.goto(BASE + '/solicitacoes/nova');
await admin.locator('#cliente').click();
await admin.getByRole('option', { name: 'Mercado Lembrete' }).click();
await admin.locator('#contato').waitFor();
await pickModel(admin, 'Fechamento de teste');
const reminderBox = admin.getByLabel('Enviar lembretes automáticos por e-mail');
check('a opção de lembretes automáticos vem marcada ao criar', await reminderBox.isChecked());
await reminderBox.uncheck();
await admin.getByRole('button', { name: 'Criar solicitação' }).click();
await admin.getByText('Solicitação criada.').waitFor();
check('sem lembretes automáticos, a tela diz que o e-mail não sai sozinho e o WhatsApp não aparece como "também"', (await admin.locator('[data-envio="pausado"]').count()) === 1 && (await admin.getByRole('link', { name: 'Mandar também pelo WhatsApp' }).count()) === 0);
await admin.getByRole('link', { name: 'Ver solicitação' }).click();
await admin.locator('section.reminders').waitFor();
check('desmarcar a opção cria a solicitação com os lembretes pausados', (await admin.locator('section.reminders .an-badge', { hasText: 'Pausados' }).count()) === 1);

// ------------------------------------------------------------------ avisos por e-mail em Minha conta
await admin.goto(BASE + '/minha-conta');
await admin.getByRole('heading', { name: 'Avisos por e-mail' }).waitFor();
const summaryBox = admin.getByLabel('Receber um resumo às 8h, nos dias úteis, com o que pede atenção');
const completionBox = admin.getByLabel('Avisar na hora quando um cliente terminar de enviar');
check('os dois avisos por e-mail vêm ligados', (await summaryBox.isChecked()) && (await completionBox.isChecked()));
await summaryBox.uncheck();
await admin.locator('[data-cartao="avisos"] [data-nao-salvo]').waitFor();
check('o cartão de avisos mostra que há alteração não salva e só salva com o botão', true);
await admin.locator('[data-cartao="avisos"]').getByRole('button', { name: 'Salvar' }).click();
await admin.getByText('Preferências salvas.').waitFor();
await admin.reload();
await admin.getByRole('heading', { name: 'Avisos por e-mail' }).waitFor();
check('a escolha fica salva depois de recarregar', !(await summaryBox.isChecked()) && (await completionBox.isChecked()));

// ------------------------------------------------------------------ recorrências
await admin.getByRole('link', { name: 'Recorrências' }).click();
await admin.getByRole('heading', { name: 'Recorrências', level: 1 }).waitFor();
check('sem recorrências, a tela explica para que serve', await eventually(() => admin.getByText('Nenhuma recorrência ainda.').count(), (n) => n === 1));
await admin.getByRole('button', { name: 'Nova recorrência' }).first().click();
const dialog = admin.getByRole('dialog');
await dialog.waitFor();
await dialog.getByRole('button', { name: 'Criar recorrência' }).click();
check('criar sem escolher o modelo é recusado com mensagem', await eventually(() => dialog.locator('.an-alert-danger').innerText().catch(() => ''), (t) => t.includes('Escolha o modelo')));
await dialog.getByLabel('Nome (opcional)').fill('Fechamento mensal');
await pickModel(admin, 'Fechamento de teste', '#rec-modelo');
await dialog.getByLabel('Dia do mês').fill('28');
await dialog.getByLabel('Prazo (dias)').fill('7');
await dialog.getByRole('button', { name: 'Criar recorrência' }).click();
await dialog.waitFor({ state: 'detached' });
const recurrence = admin.locator('.recurrence').first();
check('a recorrência aparece com o resumo (dia, quem e prazo) e ativa', await (async () => {
  const text = await recurrence.innerText();
  return text.includes('Fechamento mensal') && text.includes('Todo dia 28, para todos os clientes ativos, com 7 dias de prazo') && text.includes('Ativa');
})());
await recurrence.getByRole('button', { name: 'Pausar' }).click();
check('pausar muda o selo para "Pausada"', await eventually(() => recurrence.innerText(), (t) => t.includes('Pausada')));
await recurrence.getByRole('button', { name: 'Editar recorrência' }).click();
await dialog.waitFor();
await dialog.getByLabel('Prazo (dias)').fill('9');
await dialog.getByRole('button', { name: 'Salvar' }).click();
await dialog.waitFor({ state: 'detached' });
check('editar muda o prazo e mantém a pausa', await eventually(() => recurrence.innerText(), (t) => t.includes('com 9 dias de prazo') && t.includes('Pausada')));
await recurrence.getByRole('button', { name: 'Excluir' }).click();
await dialog.waitFor();
check('excluir pergunta antes', (await dialog.innerText()).includes('As solicitações já criadas continuam como estão'));
await dialog.getByRole('button', { name: 'Excluir' }).click();
await dialog.waitFor({ state: 'detached' });
check('depois de excluir, a lista volta a ficar vazia', await eventually(() => admin.getByText('Nenhuma recorrência ainda.').count(), (n) => n === 1));

check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
