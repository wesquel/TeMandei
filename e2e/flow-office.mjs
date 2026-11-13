/*
 * Fluxo do painel no navegador (semana 2): convite de colaborador por e-mail (lido no Mailpit), cliente com
 * contato, importação de planilha CSV (validar, importar e repetir sem duplicar) e modelos (biblioteca,
 * cópia, edição e ordem dos itens).
 *
 * Pré-requisitos: `make up`, o backend (perfil local) e `npx ng serve office-app` em execução.
 * Uso:  node e2e/flow-office.mjs        (BASE e MAILPIT mudam os endereços; SHOTS salva capturas de tela)
 */
import { chromium } from 'playwright';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import './require-open-signup.mjs';
import { semTour } from './sem-tour.mjs';

const BASE = process.env.BASE ?? 'http://localhost:4200';
const MAILPIT = process.env.MAILPIT ?? 'http://localhost:8025';
const SHOTS = process.env.SHOTS;
const stamp = Date.now();
const adminEmail = `adm-${stamp}@teste.com`;
const colabEmail = `colab-${stamp}@teste.com`;
const password = 'Cafe-com-leite-2026';

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

async function mailTo(address) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const search = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent('to:' + address)}`)).json();
    if (search.messages?.length) {
      return await (await fetch(`${MAILPIT}/api/v1/message/${search.messages[0].ID}`)).json();
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return null;
}

const browser = await chromium.launch();
const errors = [];
const watch = (page) => {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
  });
};

const admin = await (await semTour(await browser.newContext({ viewport: { width: 1200, height: 900 } }))).newPage();
watch(admin);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

// ------------------------------------------------------------------ conta do administrador
await admin.goto(BASE + '/cadastrar');
await admin.getByLabel('Nome do escritório').fill('Escritório Silva');
await admin.getByLabel('Seu nome').fill('Ana Silva');
await admin.getByLabel('E-mail').fill(adminEmail);
await admin.getByLabel('Senha', { exact: true }).fill(password);
await admin.getByLabel('Confirme a senha').fill(password);
await admin.getByRole('button', { name: 'Criar conta' }).click();
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Ana./ }).waitFor();
check('menu lateral com as áreas do painel', (await admin.locator('.an-nav').allInnerTexts()).join('|') === 'Início|Solicitações|Clientes|Modelos|Recorrências|Equipe|Assinatura|Configurações|Minha conta|Termos e privacidade');
check('título da aba é traduzido', (await admin.title()) === 'Início · TeMandei', await admin.title());

// ------------------------------------------------------------------------- equipe e convite
await admin.getByRole('link', { name: 'Equipe', exact: true }).click();
await admin.getByRole('heading', { name: 'Equipe' }).waitFor();
await admin.getByLabel('E-mail').fill('isto-nao-e-email');
await admin.getByRole('button', { name: 'Enviar convite' }).click();
await admin.getByText('Informe um e-mail válido.').waitFor();
check('e-mail inválido é recusado antes de enviar', true);
await admin.getByLabel('E-mail').fill(colabEmail);
await admin.getByRole('button', { name: 'Enviar convite' }).click();
await admin.getByText(/Convite enviado para/).waitFor();
await shot(admin, '11-equipe-convite');
const mail = await mailTo(colabEmail);
check('o convite chegou ao Mailpit', !!mail, mail?.Subject);
const link = mail?.Text?.match(/https?:\/\/\S+\/convite\/\S+/)?.[0] ?? '';
check('o e-mail traz o link do convite', link.startsWith(`${BASE}/convite/`), link.slice(0, 50));
check('o convite mostra o convite pendente na lista', (await admin.locator('table').nth(1).innerText()).includes(colabEmail));

// ----------------------------------------------------------- o convidado aceita em outro navegador
const guest = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
watch(guest);
await guest.goto(link);
await guest.getByRole('heading', { name: 'Você foi convidado' }).waitFor();
check('página do convite mostra o escritório', (await guest.locator('main').innerText()).includes('Escritório Silva'));
await guest.getByLabel('Seu nome').fill('Caio Colaborador');
await guest.getByLabel('Crie uma senha').fill(password);
await guest.getByLabel('Confirme a senha').fill(password + 'x');
await guest.getByRole('button', { name: 'Aceitar convite' }).click();
await guest.getByText('As duas senhas precisam ser iguais.').waitFor();
check('o convite pede a senha duas vezes e avisa quando as duas são diferentes', /convite/.test(guest.url()));
await guest.getByLabel('Crie uma senha').fill('1234567890');
await guest.getByLabel('Confirme a senha').fill('1234567890');
await guest.getByRole('button', { name: 'Aceitar convite' }).click();
await guest.getByText(/muito comum/).waitFor();
check('senha comum é recusada no convite', true);
await guest.getByLabel('Crie uma senha').fill(password);
await guest.getByLabel('Confirme a senha').fill(password);
await guest.getByRole('button', { name: 'Aceitar convite' }).click();
await guest.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Caio./ }).waitFor();
check('o convidado entra logado como colaborador', (await guest.locator('.user-card').innerText()).includes('colaborador'));
check('o colaborador não vê "Equipe" no menu', (await guest.locator('.an-nav').allInnerTexts()).every((t) => t !== 'Equipe'));
await guest.goto(BASE + '/equipe');
await guest.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Caio./ }).waitFor();
check('o colaborador é barrado na tela de equipe', new URL(guest.url()).pathname === '/hoje');
const reuse = await (await browser.newContext()).newPage();
await reuse.goto(link);
await reuse.getByRole('heading', { name: 'Convite indisponível' }).waitFor();
check('o mesmo link não vale uma segunda vez', true);

await admin.reload();
await admin.getByRole('heading', { name: 'Equipe' }).waitFor();
await admin.getByText('Caio Colaborador').waitFor();
check('o administrador vê o novo colaborador e nenhum convite pendente', (await admin.getByText('Nenhum convite pendente.').count()) === 1);

// -------------------------------------------------------------------------------- clientes
await admin.getByRole('link', { name: 'Clientes', exact: true }).click();
await admin.getByText(/Você ainda não tem clientes/).waitFor();
check('lista de clientes vazia mostra o convite para começar', true);
await admin.getByRole('link', { name: 'Novo cliente' }).first().click();
await admin.getByLabel('Nome do cliente').fill('Padaria Pão Nosso');
await admin.getByLabel('Etiquetas').fill('Simples');
await admin.getByLabel('Etiquetas').press('Enter');
await admin.getByLabel('Etiquetas').fill('Varejo');
await admin.getByLabel('Etiquetas').press('Enter');
await admin.getByRole('button', { name: 'Criar cliente' }).click();
await admin.getByText('Cliente criado. Agora adicione um contato.').waitFor();
check('cliente criado leva para a edição com aviso', true);

// etiquetas: o mesmo campo lista as que já existem, filtra ao digitar e deixa criar uma nova (sem salvar, para não mexer no resto do fluxo)
await admin.getByRole('button', { name: 'Remover: Simples' }).click();
await admin.getByLabel('Etiquetas', { exact: true }).click();
const lista = admin.getByRole('listbox', { name: 'Opções existentes' });
await lista.getByRole('option', { name: 'Simples' }).waitFor();
check('ao focar, o campo de etiquetas lista as já existentes que ainda não foram usadas neste cliente',
  (await lista.getByRole('option').count()) === 1 && (await lista.getByRole('option', { name: 'Varejo' }).count()) === 0);
await admin.getByLabel('Etiquetas', { exact: true }).fill('Novidade');
await lista.getByRole('option', { name: 'Criar "Novidade"' }).waitFor();
check('digitar algo novo oferece criar a etiqueta, sem sugerir o que não combina', (await lista.getByRole('option').count()) === 1);
await admin.getByLabel('Etiquetas', { exact: true }).fill('simp');
await lista.getByRole('option', { name: 'Simples' }).click();
check('escolher na lista adiciona a etiqueta, ignorando acento e maiúscula',
  (await admin.locator('app-chips-input .chip').allInnerTexts()).map((t) => t.replace('×', '').trim()).join('|') === 'Varejo|Simples');

// campos lado a lado alinham pelo topo, com ou sem dica (a dica fica abaixo do campo)
const top = async (target) => (await (typeof target === 'string' ? admin.locator(target) : target).first().boundingBox()).y;
const alinhados = async (a, b) => Math.abs((await top(a)) - (await top(b))) < 1;
check('no formulário de contato, o telefone (com dica) e o "avisar por" estão alinhados',
  (await alinhados(admin.getByLabel('Telefone (WhatsApp)'), admin.getByLabel('Avisar por'))) && (await alinhados(admin.getByLabel('Nome do contato'), admin.getByLabel('E-mail'))));

await admin.getByLabel('Nome do contato').fill('Sr. João');
await admin.getByLabel('E-mail').fill('joao@padaria.com');
await admin.getByLabel('Telefone (WhatsApp)').fill('(11) 91234-5678');
await admin.getByLabel('Avisar por').selectOption('WHATSAPP');
await admin.getByRole('button', { name: 'Adicionar contato' }).click();
await admin.locator('.contact-card__lines').getByText('(11) 91234-5678', { exact: true }).waitFor();
const clienteId = new URL(admin.url()).pathname.split('/').pop();
const guardado = await admin.evaluate(async (id) => (await (await fetch(`/api/clientes/${id}`)).json()).contatos[0].telefone, clienteId);
check('telefone é guardado em E.164 e aparece formatado no cartão', guardado === '+5511912345678');
check('o primeiro contato vira o principal', (await admin.locator('.an-badge', { hasText: 'Principal' }).count()) === 1);
await admin.getByRole('button', { name: 'Adicionar contato' }).click();
await admin.getByRole('button', { name: 'Adicionar contato' }).last().click();
await admin.getByText('Informe o nome do contato.').waitFor();
check('adicionar contato em branco mostra o erro de cada campo, sem ir ao servidor', true);
await shot(admin, '12-cliente');

// -------------------------------------------------------------------------------- importação
const dir = mkdtempSync(join(tmpdir(), 'temandei-'));
const csvPath = join(dir, 'clientes.csv');
writeFileSync(
  csvPath,
  Buffer.from(
    [
      'Razão Social;Responsável;E-mail;Celular;Grupo',
      'Clínica Sorriso;Dra. Lúcia;lucia@sorriso.com;;Saúde',
      'Mercado Beta;;;(21) 98888-7777;Simples|Varejo',
      'Oficina Gama;Seu Zé;ze@gama.com;(31) 97777-6666;Simples',
      'Sem Email;Fulano;isso-nao-e-email;;',
    ].join('\n') + '\n',
    'latin1',
  ),
);
// a etiqueta foi mexida e não salva de propósito: sair da tela pergunta antes (aqui a pergunta é aceita para seguir o fluxo)
let perguntaDeSaida = '';
admin.once('dialog', async (dialog) => { perguntaDeSaida = dialog.message(); await dialog.accept(); });
await admin.getByRole('link', { name: 'Clientes', exact: true }).click();
await admin.getByRole('link', { name: 'Importar planilha' }).click();
check('sair do cliente com etiqueta alterada e não salva pergunta antes', perguntaDeSaida.length > 0);
await admin.locator('#arquivo').setInputFiles(csvPath);
await admin.getByRole('heading', { name: '2. Confira as colunas' }).waitFor();
check('as colunas são reconhecidas pelo nome do cabeçalho (acentos e Windows-1252)',
  (await admin.locator('#campo-nome').inputValue()) === '0' && (await admin.locator('#campo-email').inputValue()) === '2' &&
  (await admin.locator('#campo-telefone').inputValue()) === '3' && (await admin.locator('#campo-etiquetas').inputValue()) === '4');
await admin.getByRole('button', { name: 'Só validar (não grava)' }).click();
await admin.getByRole('heading', { name: 'Resultado da validação' }).waitFor();
check('a validação conta 3 novos e 1 com problema', (await admin.getByText('3 novos').count()) === 1 && (await admin.getByText('1 com problema').count()) === 1);
check('o problema aponta a linha da planilha', (await admin.locator('table').last().innerText()).includes('E-mail inválido'));
await shot(admin, '13-importacao-validacao');
await admin.getByRole('button', { name: 'Importar clientes' }).click();
await admin.getByRole('heading', { name: 'Resultado da importação' }).waitFor();
check('a importação cria 3 clientes', (await admin.getByText('3 novos').count()) === 1);
await admin.getByRole('button', { name: 'Importar clientes' }).click();
await admin.getByText('3 sem mudança').waitFor();
check('importar de novo não duplica nada', (await admin.getByText('0 novos').count()) === 1);
await admin.getByRole('link', { name: 'Ver clientes' }).click();
await admin.locator('table tbody tr').first().waitFor();
check('a lista passa a ter os 4 clientes', (await admin.locator('table tbody tr').count()) === 4);
await admin.getByLabel('Buscar').fill('Clínica');
await admin.waitForFunction(() => document.querySelectorAll('table tbody tr').length === 1);
check('a busca filtra a lista', (await admin.locator('table tbody tr').first().innerText()).includes('Clínica Sorriso'));
await admin.getByLabel('Buscar').fill('');
await admin.getByLabel('Etiqueta', { exact: true }).selectOption('Varejo');
await admin.waitForFunction(() => document.querySelectorAll('table tbody tr').length === 2);
check('o filtro por etiqueta funciona', true);
await shot(admin, '14-clientes');

// ----------------------------------------------------------------------------------- modelos
await admin.getByRole('link', { name: 'Modelos', exact: true }).click();
await admin.getByRole('heading', { name: 'Biblioteca de modelos' }).waitFor();
await admin.waitForFunction(() => document.querySelectorAll('article').length === 4);
check('a biblioteca mostra os 4 modelos prontos, sem o selo "a revisar por contador"',
  (await admin.locator('article').count()) === 4 && (await admin.getByText('A revisar por contador').count()) === 0);
await shot(admin, '15-modelos');
await admin.locator('article', { hasText: 'Admissão de funcionário' }).getByRole('link', { name: 'Ver modelo' }).click();
await admin.getByRole('button', { name: 'Usar este modelo' }).first().waitFor();
check('o modelo da biblioteca abre somente para leitura', await admin.locator('#nome').isDisabled());
await admin.getByRole('link', { name: 'Voltar para modelos' }).click();
await admin.locator('article', { hasText: 'Fechamento mensal' }).getByRole('button', { name: 'Usar este modelo' }).click();
await admin.getByText('Pronto: esta é a sua cópia.').waitFor();
check('"Usar este modelo" cria a cópia e abre para edição', (await admin.locator('[id^="item-titulo-"]').count()) === 8);
await admin.getByLabel('Nome do modelo').fill('Fechamento da minha padaria');
// a linha de adição rápida: digita o documento e tecla Enter (sem sugestão da biblioteca, entra como item novo)
await admin.locator('#adicao-rapida').fill('Foto do balcão');
await admin.locator('#adicao-rapida').press('Enter');
await admin.locator('#item-titulo-8').waitFor();
check('a adição rápida cria o item no fim, de arquivo e obrigatório', (await admin.locator('#item-titulo-8').inputValue()) === 'Foto do balcão'
  && (await admin.locator('#item-tipo-8').inputValue()) === 'ARQUIVO');
await admin.locator('#item-menu-8').click();
await admin.getByRole('menuitem', { name: 'Mover para cima' }).click();
// a cópia traz a explicação da biblioteca; o contador ajusta a do item "Fatura do cartão da empresa" (em "Mais opções")
const fatura = admin.locator('app-item-row', { has: admin.locator('#item-titulo-3') });
await fatura.getByRole('button', { name: 'Mais opções' }).click();
const faturaChips = async () => (await fatura.locator('app-chips-input .chip').allInnerTexts()).map((t) => t.replace('×', '').trim());
check('a cópia traz a explicação da biblioteca: passos (um por linha), "por que pedimos" e opções de "não se aplica"',
  (await admin.locator('#item-instrucao-3').inputValue()).split('\n').length === 3
  && (await admin.locator('#item-porque-3').inputValue()).includes('contabilidade')
  && (await faturaChips()).join('|') === 'A empresa não tem cartão de crédito|O cartão não foi usado neste mês');
await admin.locator('#item-porque-3').fill('Compras no cartão são despesas da empresa.');
await admin.locator('#item-exemplo-3').fill('PDF da fatura de setembro');
await admin.locator('#item-opcoes-3').fill('Usamos só o cartão do sócio, no nome dele');
await admin.locator('#item-opcoes-3').press('Enter');
await fatura.getByRole('button', { name: '+ Não se aplica ao meu caso' }).click();
await fatura.getByRole('button', { name: 'Remover: O cartão não foi usado neste mês' }).click();
await fatura.getByRole('button', { name: 'Remover: O cartão não foi usado neste mês' }).waitFor({ state: 'detached' });
check('as opções aceitam frases com vírgula, sugestões e remoção',
  (await faturaChips()).join('|') === 'A empresa não tem cartão de crédito|Usamos só o cartão do sócio, no nome dele|Não se aplica ao meu caso');
await admin.getByRole('button', { name: 'Salvar', exact: true }).click();
await admin.getByText('Modelo salvo.').waitFor();
await admin.reload();
await admin.locator('#item-titulo-7').waitFor();
check('a nova ordem dos itens fica gravada', (await admin.locator('#item-titulo-7').inputValue()) === 'Foto do balcão');
await admin.locator('app-item-row', { has: admin.locator('#item-titulo-3') }).getByRole('button', { name: 'Mais opções' }).click();
check('no editor de modelos os campos lado a lado alinham (nome, categoria e prazo; por que pedimos e exemplo)',
  (await alinhados('#nome', '#categoria')) && (await alinhados('#categoria', '#prazo'))
  && (await alinhados('#item-porque-3', '#item-exemplo-3')));
check('a explicação e as opções editadas ficam gravadas',
  (await admin.locator('#item-porque-3').inputValue()) === 'Compras no cartão são despesas da empresa.'
  && (await admin.locator('#item-exemplo-3').inputValue()) === 'PDF da fatura de setembro'
  && (await admin.locator('app-item-row', { has: admin.locator('#item-titulo-3') }).locator('app-chips-input .chip').count()) === 3);
await shot(admin, '16-modelo-edicao');
await admin.getByRole('link', { name: 'Voltar para modelos' }).click();
await admin.getByText('Fechamento da minha padaria').first().waitFor();
check('a cópia aparece em "Meus modelos" com 9 itens', (await admin.locator('table tbody tr', { hasText: 'Fechamento da minha padaria' }).innerText()).includes('9'));

// ------------------------------------------------------------------------- celular e hygiene
const mobile = await (await semTour(await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 2 }))).newPage();
await mobile.goto(BASE + '/entrar');
await mobile.getByLabel('E-mail').fill(adminEmail);
await mobile.getByLabel('Senha', { exact: true }).fill(password);
await mobile.getByRole('button', { name: 'Entrar', exact: true }).click();
await mobile.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Ana./ }).waitFor();
await mobile.locator('#abrir-menu').click(); // no celular o menu é uma gaveta
await mobile.getByRole('link', { name: 'Clientes', exact: true }).click();
await mobile.locator('table tbody tr').first().waitFor();
const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
check('a lista de clientes não estoura a largura no celular', !overflow);
await shot(mobile, '17-clientes-celular');

const external = [];
admin.on('request', (r) => { if (!r.url().startsWith(BASE)) external.push(r.url()); });
await admin.goto(BASE + '/clientes');
await admin.locator('table tbody tr').first().waitFor();
check('nenhuma requisição a domínio externo', external.length === 0, external.join(','));
check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
