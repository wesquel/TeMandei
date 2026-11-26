/*
 * Fluxo da assinatura no navegador: teste grátis, uso, planos, o cartão de pagamento do Asaas (CPF/CNPJ), o painel do operador e as
 * páginas legais. A cobrança de ponta a ponta (assinar, pagar, atrasar, cancelar, webhooks) é testada no backend contra um Asaas de
 * teste e, contra o sandbox de verdade, por `make asaas-smoke`.
 *
 * Pré-requisitos: `make up`, o backend (perfil local; com a chave do sandbox ele mostra o cartão de CPF/CNPJ, sem ela o aviso de
 * pagamento indisponível) e o painel em execução.
 * Uso:  node e2e/flow-billing.mjs        (BASE muda o endereço do painel)
 */
import { chromium } from 'playwright';
import './require-open-signup.mjs';
import { semTour } from './sem-tour.mjs';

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
check('mostra só o uso de clientes ("0 de 50"); usuários e armazenamento não têm limite (ADR 0040)', await (async () => {
  const text = await admin.locator('.usage').first().innerText();
  const all = (await admin.locator('.usage').allInnerTexts()).join(' ');
  return text.includes('0 de 50') && (await admin.locator('.usage').count()) === 1 && !all.includes('Armazenamento') && !all.includes('Usuários');
})());
check('lista os três planos com preço e limite de clientes, sem falar de usuários nem de armazenamento',
  (await admin.locator('.plan').count()) === 3 && (await admin.locator('.plan').first().innerText()).includes('R$') && !(await admin.locator('.plan').first().innerText()).includes('GB'));
check('o plano atual aparece marcado', (await admin.locator('.plan--current', { hasText: 'Essencial' }).count()) === 1);

// ------------------------------------------------------------------ trocar de plano
await admin.locator('.plan', { hasText: 'Profissional' }).getByRole('button', { name: 'Escolher este plano' }).click();
await admin.getByText('Plano trocado para Profissional.').waitFor();
check('trocar de plano atualiza os limites (0 de 150 clientes)', await eventually(() => admin.locator('.usage').first().innerText(), (t) => t.includes('0 de 150')));

// ------------------------------------------------------------------ pagamento (Asaas): CPF/CNPJ e assinar
// Com a chave do sandbox em backend/application-secrets-asaas.yml o cartão "Pagamento" pede o CPF/CNPJ e oferece "Assinar"; sem ela, avisa
// que o pagamento não está disponível. O botão "Assinar" NÃO é clicado aqui: ele cria cliente e assinatura de verdade no sandbox do Asaas
// (isso é testado no backend, contra um Asaas de teste, e por `make asaas-smoke`, contra o sandbox).
const estado = await api('GET', '/api/assinatura');
const comPagamento = estado.body?.pagamentoDisponivel === true;
check('a tela diz se o pagamento está disponível neste ambiente', (await admin.locator('[data-pagamento]').count()) === 1);
if (comPagamento) {
  check('com a chave do Asaas, o cartão pede o CPF ou CNPJ e ainda não oferece assinar', (await admin.locator('[data-pagamento="dados"]').count()) === 1 && (await admin.locator('#assinar').count()) === 0);
  await admin.locator('#documento').fill('11.222.333/0001-82');
  await admin.getByRole('button', { name: 'Salvar', exact: true }).click();
  check('um CNPJ com dígito errado é recusado com o motivo', await eventually(() => admin.locator('.an-alert-danger').innerText().catch(() => ''), (t) => t.includes('CPF ou CNPJ válido')));
  await admin.locator('#documento').fill('11.222.333/0001-81');
  await admin.getByRole('button', { name: 'Salvar', exact: true }).click();
  await admin.getByText('CPF/CNPJ salvo.').waitFor();
  check('com o CNPJ salvo aparece "Assinar o plano Profissional" e a data da primeira cobrança', await eventually(async () => {
    const texto = await admin.locator('[data-pagamento="dados"]').innerText();
    return texto.includes('Assinar o plano Profissional') && texto.includes('A primeira cobrança vence em');
  }, Boolean));
  await admin.reload();
  await admin.locator('#documento').waitFor();
  check('o CNPJ fica guardado e volta formatado', (await admin.locator('#documento').inputValue()) === '11.222.333/0001-81');
} else {
  check('sem a chave do Asaas, o cartão avisa que o pagamento não está disponível', (await admin.locator('[data-pagamento="indisponivel"]').count()) === 1);
}
check('o simulador de cobrança não existe mais', (await admin.getByRole('link', { name: 'Simulador de cobrança' }).count()) === 0);
const semSimulador = await api('GET', '/api/simulacao/gateway');
check('e a rota do simulador também sumiu', semSimulador.status === 404);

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
check('o escritório do teste aparece com plano, assinatura e contagens', await eventually(async () => (await row.innerText().catch(() => '')), (t) => t.includes('PROFISSIONAL') && t.includes('TRIAL')));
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
