/*
 * Fluxo da semana 7 no navegador: assinatura (teste grátis, uso, planos), o simulador do gateway (pagar, atrasar, cancelar e os
 * defeitos do gateway real), o bloqueio por inadimplência, o painel do operador e as páginas legais.
 *
 * Pré-requisitos: `make up`, o backend (perfil local, com o simulador ligado) e o painel em execução.
 * Uso:  node e2e/flow-billing.mjs        (BASE muda o endereço do painel)
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:4200';
const OPERATOR_TOKEN = process.env.OPERATOR_TOKEN ?? 'operador-local-so-para-desenvolvimento';
const stamp = Date.now();
const adminEmail = `cobranca-${stamp}@teste.com`;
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
const admin = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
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

// ------------------------------------------------------------------ cadastro e teste grátis
await admin.goto(BASE + '/cadastrar');
await admin.getByLabel('Nome do escritório').waitFor();
// código de fundador: o campo fica recolhido, o link ?fundador= já o abre preenchido e um código desconhecido recusa o cadastro
check('o cadastro comum não mostra o campo de código de fundador, só o atalho', (await admin.getByLabel('Código de fundador').count()) === 0 && (await admin.getByRole('button', { name: 'Tenho um código de fundador' }).count()) === 1);
const convite = await admin.context().newPage();
await convite.goto(`${BASE}/cadastrar?fundador=codigo-que-nao-existe`);
check('o link de convite abre o campo já preenchido', (await convite.getByLabel('Código de fundador').inputValue()) === 'codigo-que-nao-existe');
await convite.getByLabel('Nome do escritório').fill('Escritório Recusado');
await convite.getByLabel('Seu nome').fill('Recusado');
await convite.getByLabel('E-mail').fill(`recusado-${stamp}@teste.com`);
await convite.getByLabel('Senha', { exact: true }).fill(password);
await convite.getByLabel('Confirme a senha').fill(password);
await convite.getByRole('button', { name: 'Criar conta' }).click();
await convite.getByText('Este código de fundador não é válido ou já foi usado.').first().waitFor();
check('um código de fundador inválido recusa o cadastro com aviso no campo', /cadastrar/.test(convite.url()));
await convite.close();
await admin.getByLabel('Nome do escritório').fill('Escritório Cobrança');
await admin.getByLabel('Seu nome').fill('Bia Cobrança');
await admin.getByLabel('E-mail').fill(adminEmail);
await admin.getByLabel('Senha', { exact: true }).fill(password);
await admin.getByLabel('Confirme a senha').fill(password + 'x');
await admin.getByRole('button', { name: 'Criar conta' }).click();
await admin.getByText('As duas senhas precisam ser iguais.').waitFor();
check('o cadastro pede a senha duas vezes e não envia quando são diferentes', /cadastrar/.test(admin.url()));
await admin.getByLabel('Confirme a senha').fill(password);
await admin.getByText('As duas senhas precisam ser iguais.').waitFor({ state: 'detached' });
check('o cadastro oferece os Termos e a Privacidade', (await admin.getByRole('link', { name: 'Termos de uso' }).count()) === 1 && (await admin.getByRole('link', { name: 'Política de privacidade' }).count()) === 1);
await admin.getByRole('button', { name: 'Criar conta' }).click();
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Bia./ }).waitFor();

const template = await api('POST', '/api/modelos', {
  nome: 'Fechamento de cobrança', categoria: 'OUTRO', prazoPadraoDias: 7,
  itens: [{ titulo: 'Extrato', instrucao: 'Baixe no banco.', tipo: 'TEXTO', obrigatorio: true }],
});
const client = await api('POST', '/api/clientes', { nome: 'Mercado Cobrança', etiquetas: [], contatos: [{ nome: 'Rita', email: `rita-${stamp}@teste.com` }] });
check('modelo e cliente de teste criados', template.status === 201 && client.status === 201);

await admin.getByRole('link', { name: 'Assinatura' }).click();
await admin.getByRole('heading', { name: 'Assinatura', level: 1 }).waitFor();
await admin.getByText('Teste grátis: faltam 14 dia(s).').waitFor();
check('o escritório novo começa em teste grátis de 14 dias, sem cartão', (await admin.locator('.an-badge', { hasText: 'Teste grátis' }).count()) === 1);
check('mostra o uso do plano ("1 de 2" usuários, "0 de 50" clientes)', await (async () => {
  const text = await admin.locator('.usage').first().innerText();
  const all = (await admin.locator('.usage').allInnerTexts()).join(' ');
  return text.includes('0 de 50') && all.includes('1 de 2');
})());
check('lista os três planos com preço e limites', (await admin.locator('.plan').count()) === 3 && (await admin.locator('.plan').first().innerText()).includes('R$'));
check('o plano atual aparece marcado', (await admin.locator('.plan--current', { hasText: 'Essencial' }).count()) === 1);

// ------------------------------------------------------------------ trocar de plano
await admin.locator('.plan', { hasText: 'Profissional' }).getByRole('button', { name: 'Escolher este plano' }).click();
await admin.getByText('Plano trocado para Profissional.').waitFor();
check('trocar de plano atualiza os limites (0 de 150 clientes)', await eventually(() => admin.locator('.usage').first().innerText(), (t) => t.includes('0 de 150')));

// ------------------------------------------------------------------ simulador: pagar, atrasar, pagar, cancelar
await admin.getByRole('link', { name: 'Simulador de cobrança' }).click();
await admin.getByRole('heading', { name: 'Simulador de cobrança', level: 1 }).waitFor();
const state = admin.locator('[data-testid="estado-app"]');
await state.waitFor();
check('o simulador começa com a assinatura em teste grátis nos dois lados', (await state.innerText()) === 'Teste grátis' && (await admin.locator('[data-testid="estado-gateway"]').innerText()) === 'TRIAL');

async function simular(botao, esperado) {
  await admin.getByRole('button', { name: botao, exact: true }).click();
  await admin.getByRole('button', { name: 'Entregar webhooks agora' }).click();
  return eventually(() => state.innerText(), (t) => t === esperado);
}

check('pagamento confirmado: a assinatura fica ativa', await simular('Pagamento confirmado', 'Ativa'));
check('pagamento em atraso: a assinatura fica em atraso', await simular('Pagamento em atraso', 'Em atraso'));

// em atraso: so le e exporta
const blocked = await api('POST', '/api/solicitacoes', { clienteId: client.body.id, modeloId: template.body.id });
check('em atraso, criar solicitação é recusado com o motivo', blocked.status === 409 && blocked.body?.code === 'ASSINATURA_ATRASADA');
check('em atraso, consultar continua funcionando', (await api('GET', '/api/solicitacoes')).status === 200);
await admin.goto(BASE + '/assinatura');
check('a tela de assinatura avisa o atraso', await eventually(() => admin.locator('.an-alert-warning', { hasText: 'Pagamento em atraso' }).count(), (n) => n === 1));

await admin.goto(BASE + '/simulacao');
await state.waitFor();
check('pagou: o acesso volta na hora', await simular('Pagamento confirmado', 'Ativa'));
check('e voltou a poder criar solicitações', (await api('POST', '/api/solicitacoes', { clienteId: client.body.id, modeloId: template.body.id, lembretesAutomaticos: false })).status === 201);

// defeitos do gateway real
await admin.locator('label', { hasText: 'Entregar o próximo evento duas vezes' }).locator('input').check();
await admin.getByRole('button', { name: 'Aplicar comportamento' }).click();
await admin.getByRole('button', { name: 'Nota fiscal autorizada', exact: true }).click();
await admin.getByRole('button', { name: 'Entregar webhooks agora' }).click();
await admin.getByRole('button', { name: 'Aplicar comportamento' }).waitFor();
check('um evento entregue duas vezes não muda nada (continua ativa)', (await state.innerText()) === 'Ativa');
await admin.goto(BASE + '/assinatura');
await admin.getByRole('heading', { name: 'Histórico da assinatura' }).waitFor();
check('a nota fiscal aparece uma única vez no histórico', await eventually(async () => (await admin.locator('.plain-list__row', { hasText: 'Nota fiscal emitida' }).count()), (n) => n === 1));

await admin.goto(BASE + '/simulacao');
await state.waitFor();
await admin.locator('label', { hasText: 'Entregar o próximo evento duas vezes' }).locator('input').uncheck();
await admin.locator('#sim-falhas').fill('6');
await admin.getByRole('button', { name: 'Aplicar comportamento' }).click();
await admin.getByRole('button', { name: 'Pagamento em atraso', exact: true }).click();
for (let i = 0; i < 4; i++) await admin.getByRole('button', { name: 'Nota fiscal autorizada', exact: true }).click();
await admin.getByRole('button', { name: 'Entregar webhooks agora' }).click(); // 5 eventos, 5 falhas seguidas: a fila pausa
check('depois de falhas seguidas a fila do gateway pausa', await eventually(() => admin.getByText(/fila do gateway está pausada/).count(), (n) => n === 1));
check('com a fila pausada o TeMandei não soube do atraso (ainda ativa)', (await state.innerText()) === 'Ativa');
await admin.getByRole('button', { name: 'Reconciliar agora' }).click();
check('a reconciliação consulta o gateway e corrige o estado sem webhook', await eventually(() => state.innerText(), (t) => t === 'Em atraso'));
await admin.locator('#sim-falhas').fill('0');
await admin.getByRole('button', { name: 'Aplicar comportamento' }).click();
await admin.getByRole('button', { name: 'Retomar a fila' }).click();
await admin.getByRole('button', { name: 'Entregar webhooks agora' }).click();
check('retomada a fila, tudo converge (em atraso, nada corrompido)', await eventually(() => state.innerText(), (t) => t === 'Em atraso'));

await simular('Pagamento confirmado', 'Ativa');
check('cancelar no gateway cancela a assinatura', await simular('Cancelar no gateway', 'Cancelada'));
await admin.goto(BASE + '/assinatura');
check('cancelada: a tela oferece assinar de novo', await eventually(() => admin.locator('.an-alert-danger', { hasText: 'Assinatura cancelada' }).count(), (n) => n === 1) && (await admin.getByRole('button', { name: 'Assinar este plano' }).count()) === 3);
await admin.goto(BASE + '/configuracoes');
await admin.getByText('Cancelamento pedido').waitFor();
check('o cancelamento da assinatura iniciou os 30 dias para exportar o escritório', true);

await admin.goto(BASE + '/assinatura');
await admin.locator('.plan', { hasText: 'Essencial' }).getByRole('button', { name: 'Assinar este plano' }).click();
await admin.getByText('Assinatura criada.').waitFor();
check('assinar de novo deixa a assinatura aguardando o pagamento (em atraso)', (await admin.locator('.an-badge', { hasText: 'Em atraso' }).count()) === 1);
await admin.goto(BASE + '/simulacao');
await state.waitFor();
check('pagando de novo ela volta a ficar ativa', await simular('Pagamento confirmado', 'Ativa'));
await admin.goto(BASE + '/configuracoes');
await admin.locator('#cfg-retencao').waitFor();
check('e o cancelamento do escritório é desfeito junto', (await admin.getByText('Cancelamento pedido').count()) === 0);

// ------------------------------------------------------------------ painel do operador
const operator = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
operator.on('pageerror', (e) => errors.push(e.message));
await operator.goto(BASE + '/operador');
await operator.getByLabel('Token do operador').fill('token-errado');
await operator.getByRole('button', { name: 'Entrar' }).click();
check('com o token errado o painel do operador recusa', await eventually(() => operator.locator('.an-alert-danger').innerText().catch(() => ''), (t) => t.includes('Token inválido')));
await operator.getByLabel('Token do operador').fill(OPERATOR_TOKEN);
await operator.getByRole('button', { name: 'Entrar' }).click();
await operator.getByRole('heading', { name: 'Funil' }).waitFor();
check('o painel mostra escritórios, assinaturas, erros e funil', (await operator.locator('.kpi').count()) >= 6 && (await operator.getByRole('heading', { name: 'Erros' }).count()) === 1);
const row = operator.locator('tbody tr', { hasText: 'Escritório Cobrança' }).first();
check('o escritório do teste aparece com plano, assinatura e contagens', await eventually(async () => (await row.innerText().catch(() => '')), (t) => t.includes('ESSENCIAL') && t.includes('ATIVA')));
const operatorText = await operator.locator('main').innerText();
check('o painel não mostra e-mail nem dados de clientes finais', !operatorText.includes(adminEmail) && !operatorText.includes('@'));

// ------------------------------------------------------------------ páginas legais (públicas)
const visitor = await (await browser.newContext({ viewport: { width: 1000, height: 900 } })).newPage();
await visitor.goto(BASE + '/legal/termos');
await visitor.getByRole('heading', { name: 'Termos de uso', level: 1 }).waitFor();
check('as páginas legais abrem sem login e avisam que são rascunho', (await visitor.locator('[role="note"]').innerText()).includes('RASCUNHO'));
const docs = ['Política de privacidade', 'Acordo de tratamento de dados (DPA)', 'Suboperadores', 'Retenção e exclusão de dados', 'Segurança da informação'];
let allOpen = true;
for (const titulo of docs) {
  await visitor.locator('.legal__nav').getByRole('link', { name: titulo }).click();
  await visitor.getByRole('heading', { name: titulo, level: 1 }).waitFor();
  if ((await visitor.locator('.legal__section').count()) < 3) allOpen = false;
}
check('os seis documentos (termos, privacidade, DPA, suboperadores, retenção, segurança) abrem com suas seções', allOpen);
check('a página de segurança diz com todas as letras que não há antivírus', (await visitor.locator('.legal__body').innerText()).includes('NÃO faz varredura de vírus'));

check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
