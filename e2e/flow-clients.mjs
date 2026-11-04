/*
 * Tela do cliente e dos contatos no navegador: o contato principal é um botão de rádio (marcar um desmarca o outro na hora), edição no
 * próprio cartão com erro por campo, adicionar contato só quando a pessoa pede, confirmação antes de remover, aviso de alterações não
 * salvas, cliente novo já com o primeiro contato e arquivar/restaurar. Também confere no celular.
 *
 * Pré-requisitos: `make up`, o backend (perfil local) e o painel (4200) em execução.
 * Uso:  node e2e/flow-clients.mjs        (BASE muda o endereço; SHOTS salva capturas de tela)
 */
import { chromium } from 'playwright';
import './require-open-signup.mjs';
import { semTour } from './sem-tour.mjs';

const BASE = process.env.BASE ?? 'http://localhost:4200';
const SHOTS = process.env.SHOTS;
const stamp = Date.now();
const email = `clientes-${stamp}@teste.com`;
const password = 'Cafe-com-leite-2026';

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

const browser = await chromium.launch();
const errors = [];
const page = await (await semTour(await browser.newContext({ viewport: { width: 1100, height: 900 } }))).newPage();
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

async function until(read, attempts = 40) {
  for (let i = 0; i < attempts; i++) {
    try { if (await read()) return true; } catch { /* a tela ainda está mudando */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

const card = (nome) => page.locator('app-contact-card', { hasText: nome });
const principalBadges = () => page.locator('app-contact-card .an-badge', { hasText: 'Principal' });
const names = () => page.locator('.contact-card__name').allInnerTexts();
const principalNaApi = async (id) => (await api('GET', `/api/clientes/${id}`)).body.contatos.find((c) => c.principal)?.nome;

// ------------------------------------------------------------------ conta e cliente com três contatos
await page.goto(BASE + '/cadastrar');
await page.getByLabel('Nome do escritório').fill('Escritório Contatos');
await page.getByLabel('Seu nome').fill('Cláudia Contatos');
await page.getByLabel('E-mail').fill(email);
await page.getByLabel('Senha', { exact: true }).fill(password);
await page.getByLabel('Confirme a senha').fill(password);
await page.getByRole('button', { name: 'Criar conta' }).click();
await page.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Cláudia./ }).waitFor();

const created = await api('POST', '/api/clientes', {
  nome: 'Transportadora Boa Viagem', etiquetas: ['Serviços'],
  contatos: [
    { nome: 'Dona Marta', email: 'marta@boaviagem.com', telefone: '(11) 91234-5678', canalPreferido: 'WHATSAPP', principal: true },
    { nome: 'Paula', telefone: '(21) 98888-7777', canalPreferido: 'WHATSAPP', recusouMensagens: true },
    { nome: 'Seu Carlos', email: 'carlos@boaviagem.com', canalPreferido: 'EMAIL' },
  ],
});
const id = created.body.id;
check('cliente de teste criado com três contatos', created.status === 201);

await page.goto(`${BASE}/clientes/${id}`);
await page.locator('[data-cartao="cliente"]').waitFor();
check('o título da tela é o nome do cliente', (await page.locator('h1').innerText()) === 'Transportadora Boa Viagem');
check('há um atalho "Nova solicitação" já com o cliente escolhido', (await page.locator('#nova-solicitacao').getAttribute('href'))?.includes(`cliente=${id}`) === true);
check('cada contato é um cartão com e-mail, telefone formatado e como será avisado', await (async () => {
  const marta = (await card('Dona Marta').innerText());
  return marta.includes('marta@boaviagem.com') && marta.includes('(11) 91234-5678') && marta.includes('avisar por aqui');
})());
check('contato que pediu para não receber mensagens aparece marcado', (await card('Paula').innerText()).includes('Não quer mensagens'));
check('só um contato é o principal', (await principalBadges().count()) === 1 && (await page.locator('app-contact-card input[type=radio]:checked').count()) === 1);
await shot('50-cliente-contatos');

// ------------------------------------------------------------------ o principal é um rádio: escolher um desmarca o outro
const ordemAntes = (await names()).join('|');
await card('Seu Carlos').getByRole('radio', { name: 'Tornar principal' }).check();
check('ao escolher outro contato como principal, o anterior desmarca na hora', await until(async () =>
  !(await card('Dona Marta').getByRole('radio').isChecked()) && (await card('Seu Carlos').getByRole('radio').isChecked()) && (await principalBadges().count()) === 1));
check('o selo "Principal" muda de cartão e o aviso diz quem é', (await card('Seu Carlos').innerText()).includes('Principal')
  && await until(async () => (await page.locator('[data-aviso]').innerText()).includes('Seu Carlos agora é o contato principal')));
check('os cartões não trocam de lugar (o que se mexeu continua onde estava)', (await names()).join('|') === ordemAntes);
check('o servidor confirma o novo principal', (await principalNaApi(id)) === 'Seu Carlos');

// ------------------------------------------------------------------ editar no próprio cartão, com erro por campo
await card('Dona Marta').getByRole('button', { name: 'Editar' }).click();
const emailField = card('Dona Marta').getByLabel('E-mail');
check('a edição abre no cartão, com o telefone já formatado e o foco no nome',
  (await card('Dona Marta').getByLabel('Telefone (WhatsApp)').inputValue()) === '(11) 91234-5678' && await page.evaluate(() => document.activeElement?.tagName === 'INPUT'));
await emailField.fill('marta sem arroba');
await card('Dona Marta').getByRole('button', { name: 'Salvar contato' }).click();
check('e-mail com cara de errado mostra o erro embaixo do campo, sem ir ao servidor',
  await until(async () => (await card('Dona Marta').innerText()).includes('Esse e-mail não parece certo') && (await emailField.getAttribute('aria-invalid')) === 'true'));
await emailField.fill('');
await card('Dona Marta').getByLabel('Telefone (WhatsApp)').fill('');
await card('Dona Marta').getByRole('button', { name: 'Salvar contato' }).click();
check('sem e-mail nem telefone o erro explica que o contato precisa ser avisado por algum canal', await until(async () => (await card('Dona Marta').innerText()).includes('Informe o e-mail ou o telefone')));
await card('Dona Marta').getByLabel('Telefone (WhatsApp)').fill('11 3333-4444');
await card('Dona Marta').getByLabel('Telefone (WhatsApp)').press('Tab');
check('quem só tem telefone passa a ser avisado pelo WhatsApp (o canal acompanha o que foi preenchido)',
  (await card('Dona Marta').getByLabel('Avisar por').inputValue()) === 'WHATSAPP');
await card('Dona Marta').getByLabel('Nome do contato').fill('Marta Souza');
await card('Dona Marta').getByRole('button', { name: 'Salvar contato' }).click();
check('salvar fecha a edição e o cartão mostra os dados novos', await until(async () => (await card('Marta Souza').innerText()).includes('(11) 3333-4444')));
check('editar não muda quem é o principal', (await principalNaApi(id)) === 'Seu Carlos');

await card('Paula').getByRole('button', { name: 'Editar' }).click();
await card('Paula').getByLabel('Nome do contato').fill('Paula (rascunho)');
await page.keyboard.press('Escape');
check('Esc cancela a edição sem salvar', await until(async () => (await card('Paula').innerText()).includes('Paula') && !(await card('Paula').innerText()).includes('rascunho')));

// ------------------------------------------------------------------ adicionar contato só quando se pede
check('o formulário de contato novo não ocupa a tela até a pessoa pedir', await until(async () => (await page.locator('app-contact-card input[type=text]').count()) === 0));
await page.locator('#adicionar-contato').click();
check('o contato novo pergunta se vira o principal (já que há outros)', await until(async () => await page.getByLabel('Tornar este o contato principal').isVisible()));
await page.getByLabel('Nome do contato').fill('Rafael');
await page.getByLabel('E-mail').fill('rafael@boaviagem.com');
await page.getByLabel('Tornar este o contato principal').check();
await page.getByRole('button', { name: 'Adicionar contato' }).click();
check('o contato novo entra no fim da lista e assume o principal', await until(async () => (await names()).at(-1) === 'Rafael' && (await principalNaApi(id)) === 'Rafael'));
check('o formulário se fecha e o botão "Adicionar contato" volta com o foco', await until(async () => (await page.locator('#adicionar-contato').isVisible()) && await page.evaluate(() => document.activeElement?.id === 'adicionar-contato')));
check('depois disso só o Rafael tem o selo "Principal"', (await principalBadges().count()) === 1 && (await card('Rafael').innerText()).includes('Principal'));

// ------------------------------------------------------------------ remover com confirmação
await card('Paula').getByRole('button', { name: 'Remover: Paula' }).click();
await page.getByRole('dialog').waitFor();
check('remover pergunta antes, pelo nome', (await page.getByRole('dialog').innerText()).includes('Remover Paula?'));
await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
check('cancelar mantém o contato', (await card('Paula').count()) === 1);
await card('Rafael').getByRole('button', { name: 'Remover: Rafael' }).click();
check('remover o principal avisa que outro assume', (await page.getByRole('dialog').innerText()).includes('contato principal'));
await page.locator('#confirmar-remocao').click();
check('depois de remover o principal, o mais antigo assume e a tela mostra um só principal', await until(async () =>
  (await card('Rafael').count()) === 0 && (await principalBadges().count()) === 1 && (await principalNaApi(id)) !== undefined));

// ------------------------------------------------------------------ aviso de alterações não salvas
check('o Salvar do cartão do cliente começa desligado', await page.locator('[data-cartao="cliente"] button[type=submit]').isDisabled());
await page.locator('#nome').fill('Transportadora Boa Viagem Ltda');
check('mexer no nome liga o Salvar e avisa "alterações não salvas"', await page.locator('[data-cartao="cliente"] button[type=submit]').isEnabled()
  && await page.locator('[data-cartao="cliente"] [data-nao-salvo]').isVisible());
let perguntou = '';
page.once('dialog', async (dialog) => { perguntou = dialog.message(); await dialog.dismiss(); });
await page.getByRole('link', { name: 'Voltar para clientes' }).click();
await page.waitForTimeout(300);
check('sair com alterações pergunta antes (e cancelar mantém a pessoa na tela)', perguntou.length > 0 && page.url().includes(`/clientes/${id}`));
await page.locator('[data-cartao="cliente"] button[type=submit]').click();
check('salvar grava, mostra o novo nome no título e desliga o botão', await until(async () => (await page.locator('h1').innerText()) === 'Transportadora Boa Viagem Ltda'
  && await page.locator('[data-cartao="cliente"] button[type=submit]').isDisabled()));

// ------------------------------------------------------------------ arquivar e restaurar
await page.locator('.danger-details summary').click();
await page.getByRole('button', { name: 'Arquivar', exact: true }).click();
await page.locator('.archived-banner').waitFor();
check('arquivado: aparece o aviso com "Restaurar" e some o atalho "Nova solicitação"', (await page.locator('#nova-solicitacao').count()) === 0
  && (await page.locator('.archived-banner').innerText()).includes('arquivado'));
await page.locator('.archived-banner').getByRole('button', { name: 'Restaurar' }).click();
check('restaurar volta ao normal', await until(async () => (await page.locator('.archived-banner').count()) === 0 && (await page.locator('#nova-solicitacao').count()) === 1));

// ------------------------------------------------------------------ cliente novo, já com o primeiro contato
await page.goto(BASE + '/clientes/novo');
await page.getByLabel('Nome do cliente').fill('Mercado Novo');
await page.getByLabel('Nome do contato').fill('Dona Lúcia');
await page.getByLabel('E-mail').fill('lucia@mercado');
await page.getByRole('button', { name: 'Criar cliente' }).click();
check('no cliente novo, o e-mail do primeiro contato é conferido antes de criar', await until(async () => (await page.locator('app-contact-fields').innerText()).includes('Esse e-mail não parece certo')
  && page.url().endsWith('/clientes/novo')));
await page.getByLabel('E-mail').fill('lucia@mercado.com.br');
await page.getByRole('button', { name: 'Criar cliente' }).click();
await page.getByText('Cliente criado com o contato.').waitFor();
check('o cliente nasce com o contato, já como principal', (await principalBadges().count()) === 1 && (await card('Dona Lúcia').count()) === 1);

await page.goto(BASE + '/clientes/novo');
await page.getByLabel('Nome do cliente').fill('Só o nome');
await page.getByRole('button', { name: 'Criar cliente' }).click();
await page.getByText('Cliente criado. Agora adicione um contato.').waitFor();
check('sem contato, o cliente é criado e a tela já pede o primeiro (formulário aberto, sem "cancelar")',
  (await page.locator('app-contact-card input[type=text]').count()) === 1 && (await page.getByRole('button', { name: 'Cancelar' }).count()) === 0);

await page.goto(BASE + '/clientes/novo');
await page.getByLabel('Nome do cliente').fill('Rascunho de cliente');
let perguntouNovo = '';
page.once('dialog', async (dialog) => { perguntouNovo = dialog.message(); await dialog.dismiss(); });
await page.getByRole('link', { name: 'Voltar para clientes' }).click();
await page.waitForTimeout(300);
check('cliente novo preenchido e abandonado também pergunta antes de sair', perguntouNovo.length > 0 && page.url().endsWith('/clientes/novo'));

// ------------------------------------------------------------------ celular
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/clientes/${id}`);
await page.locator('[data-cartao="cliente"]').waitFor();
await page.waitForTimeout(400);
check('no celular a tela do cliente não rola para o lado', !(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)));
await card('Paula').getByRole('button', { name: 'Editar' }).click();
check('no celular a edição cabe na tela, com os campos empilhados', await (async () => {
  const box = await card('Paula').getByLabel('E-mail').boundingBox();
  return !!box && box.x >= 0 && box.x + box.width <= 390;
})());
await shot('51-cliente-celular');

check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
