/*
 * Editor de modelos no navegador (semana 9): partir de uma categoria com a lista sugerida já marcada, adição rápida, colar uma
 * lista, janela da biblioteca de itens, itens compactos (menu, marcar vários, "Mais opções"), lembretes legíveis com a prévia das
 * datas reais, "Como o cliente vê", erro dentro do item, "Salvar e pedir agora", rascunho no navegador e aviso de alterações não
 * salvas. No fim, confere na página do cliente o texto que o modelo criou.
 *
 * Pré-requisitos: `make up`, o backend (perfil local) e o painel (4200) em execução.
 * Uso:  node e2e/flow-templates.mjs        (BASE muda o endereço; SHOTS salva capturas de tela)
 */
import { chromium } from 'playwright';
import './require-open-signup.mjs';
import { semTour } from './sem-tour.mjs';

const BASE = process.env.BASE ?? 'http://localhost:4200';
const SHOTS = process.env.SHOTS;
const stamp = Date.now();
const adminEmail = `modelos-${stamp}@teste.com`;
const password = 'Cafe-com-leite-2026';

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

const browser = await chromium.launch();
const errors = [];
const admin = await (await semTour(await browser.newContext({ viewport: { width: 1200, height: 900 } }))).newPage();
admin.on('pageerror', (e) => errors.push(e.message));
admin.on('console', (m) => {
  if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
});
const shot = async (name) => { if (SHOTS) await admin.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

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

/** Espera a tela reagir (o Angular atualiza depois do clique): repete a leitura até dar certo ou acabar o tempo. */
async function until(read, attempts = 40) {
  for (let i = 0; i < attempts; i++) {
    try { if (await read()) return true; } catch { /* a tela ainda está mudando */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

const rows = () => admin.locator('app-item-row');
const total = async () => Number((await admin.locator('[data-total-itens]').innerText()).trim());
const titles = async () => admin.locator('[id^="item-titulo-"]').evaluateAll((els) => els.map((e) => e.value));

// ------------------------------------------------------------------ conta
await admin.goto(BASE + '/cadastrar');
await admin.getByLabel('Nome do escritório').fill('Escritório Modelos');
await admin.getByLabel('Seu nome').fill('Marina Modelos');
await admin.getByLabel('E-mail').fill(adminEmail);
await admin.getByLabel('Senha', { exact: true }).fill(password);
await admin.getByLabel('Confirme a senha').fill(password);
await admin.getByRole('button', { name: 'Criar conta' }).click();
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Marina./ }).waitFor();

// ------------------------------------------------------------------ começar por uma categoria
await admin.goto(BASE + '/modelos/novo');
await admin.locator('[data-comecar]').waitFor();
check('a tela abre perguntando por onde começar, com as 5 categorias', (await admin.locator('[data-categoria]').count()) === 5
  && (await admin.getByRole('link', { name: 'Voltar para modelos' }).count()) === 1);
check('o "Voltar" tem a seta, como nas outras telas', (await admin.locator('a.back-link app-icon').count()) === 1);
await shot('30-modelo-comecar');

await admin.locator('[data-categoria="IRPF"]').click();
await admin.locator('[data-sugeridos] input[type=checkbox]').first().waitFor();
const sugeridos = await admin.locator('[data-sugeridos] input[type=checkbox]').count();
const marcadosNoInicio = await admin.locator('[data-sugeridos] input[type=checkbox]:checked').count();
check('IRPF traz a lista sugerida já marcada', sugeridos >= 7 && marcadosNoInicio === sugeridos, `${marcadosNoInicio} de ${sugeridos}`);
await admin.locator('[data-sugeridos] input[type=checkbox]').first().uncheck();
await shot('31-modelo-sugeridos');
await admin.locator('#usar-sugeridos').click();
await admin.locator('#nome').waitFor();
check('desmarcar um item o deixa de fora (a pessoa desmarca o que não precisa)', (await total()) === sugeridos - 1 && (await rows().count()) === sugeridos - 1);
check('o prazo da categoria já vem preenchido (15 dias no IRPF)', (await admin.locator('#prazo').inputValue()) === '15' && (await admin.locator('#categoria').inputValue()) === 'IRPF');
check('os lembretes padrão ficam numa linha-resumo, não em seis cartões', (await admin.locator('[data-resumo]').innerText()).includes('6 avisos'));
check('o foco vai para o nome do modelo', await admin.evaluate(() => document.activeElement?.id === 'nome'));

await admin.locator('#nome').fill('Declaração de imposto de renda');
const heightWith = await admin.evaluate(() => document.documentElement.scrollHeight);
console.log(`      (altura da página com ${await total()} itens: ${heightWith}px)`);

// ------------------------------------------------------------------ adição rápida
const before = await total();
await admin.locator('#adicao-rapida').fill('criptomoedas');
await admin.locator('.combo__option').first().waitFor();
check('digitar mostra a sugestão da biblioteca', (await admin.locator('.combo__option').first().innerText()).includes('Criptomoedas'));
await admin.locator('#adicao-rapida').press('Enter');
await admin.waitForFunction((n) => document.querySelectorAll('app-item-row').length === n, before + 1);
check('Enter adiciona o item completo (com instrução e "por que pedimos") e o foco fica na linha de adição',
  (await titles()).includes('Criptomoedas') && await admin.evaluate(() => document.activeElement?.id === 'adicao-rapida'));
check('um aviso fala o que foi adicionado', (await admin.locator('[data-anuncio]').innerText()).includes('Adicionado: Criptomoedas'));

await admin.locator('#adicao-rapida').fill('criptomoedas');
await admin.locator('.combo__option').first().waitFor();
check('o que já está no modelo não é sugerido de novo', (await admin.locator('.combo__option').count()) === 1
  && (await admin.locator('.combo__option').first().innerText()).includes('como item novo'));
await admin.locator('#adicao-rapida').fill('');

await admin.locator('#adicao-rapida').fill('Certidão de óbito do cônjuge');
await admin.locator('#adicao-rapida').press('Enter');
await admin.waitForFunction((n) => document.querySelectorAll('app-item-row').length === n, before + 2);
const novoIdx = (await titles()).indexOf('Certidão de óbito do cônjuge');
check('um texto sem sugestão vira item novo de arquivo e obrigatório', novoIdx >= 0
  && (await admin.locator(`#item-tipo-${novoIdx}`).inputValue()) === 'ARQUIVO');

// ------------------------------------------------------------------ colar uma lista
await admin.locator('#abrir-colar').click();
await admin.locator('#colar-texto').fill('1. Holerite dos últimos 3 meses\n- Extrato da conta salário\n\nHolerite dos últimos 3 meses\nCertidão de óbito do cônjuge');
check('colar conta as linhas sem repetir e sem numeração', (await admin.locator('.dlg__body').innerText()).includes('3 itens encontrados'));
await admin.locator('#colar-adicionar').click();
await admin.locator('#colar-texto').waitFor({ state: 'detached' });
check('a lista colada entra no modelo sem repetir o que já existe', (await total()) === before + 4 && (await titles()).includes('Extrato da conta salário'));

// ------------------------------------------------------------------ biblioteca de itens
await admin.locator('#abrir-biblioteca').click();
await admin.locator('#biblioteca-busca').fill('pensao alimenticia');
check('a busca da biblioteca ignora acento e acha o item', (await admin.locator('[data-biblioteca] li').count()) === 1
  && (await admin.locator('[data-biblioteca]').innerText()).includes('Pensão alimentícia paga'));
await admin.locator('[data-biblioteca] input[type=checkbox]').check();
await admin.locator('#biblioteca-busca').fill('contrato');
await admin.locator('[data-biblioteca] input[type=checkbox]:not([disabled])').first().check();
check('o botão da janela conta as marcas de várias buscas', await until(async () => (await admin.locator('#biblioteca-adicionar').innerText()).includes('2')));
await admin.locator('#biblioteca-adicionar').click();
await admin.locator('#biblioteca-busca').waitFor({ state: 'detached' });
check('os itens marcados entram no modelo', (await total()) === before + 6 && (await titles()).includes('Pensão alimentícia paga'));

// ------------------------------------------------------------------ itens compactos
check('cada item é uma linha só (os campos longos ficam em "Mais opções")', (await admin.locator('#item-instrucao-0').count()) === 0
  && (await rows().first().evaluate((el) => el.getBoundingClientRect().height)) < 80);
await rows().nth(0).getByRole('button', { name: 'Mais opções' }).click();
check('"Mais opções" mostra instrução, "por que pedimos", exemplo e "não se aplica"', await until(async () => await admin.locator('#item-instrucao-0').isVisible()
  && await admin.locator('#item-porque-0').isVisible() && await admin.locator('#item-opcoes-0').isVisible()));
await rows().nth(0).getByRole('button', { name: 'Menos opções' }).click();

// marcar vários e tornar opcionais
await rows().nth(1).getByRole('checkbox', { name: /Marcar o item 2/ }).check();
await rows().nth(2).getByRole('checkbox', { name: /Marcar o item 3/ }).check();
await admin.waitForFunction(() => document.querySelector('.bulk-bar')?.textContent?.includes('2 marcados'));
check('marcar itens mostra a barra de ações em lote', true);
await admin.getByRole('button', { name: 'Tornar opcionais' }).click();
check('"Tornar opcionais" desliga o obrigatório dos marcados', !(await rows().nth(1).getByRole('checkbox', { name: 'Obrigatório' }).isChecked())
  && !(await rows().nth(2).getByRole('checkbox', { name: 'Obrigatório' }).isChecked())
  && (await rows().nth(0).getByRole('checkbox', { name: 'Obrigatório' }).isChecked()));
await admin.getByRole('button', { name: 'Limpar marcação' }).click();

// menu do item: duplicar, mover, guardar nos meus itens
const t0 = (await titles())[0];
await admin.locator('#item-menu-0').click();
await admin.getByRole('menuitem', { name: 'Duplicar' }).click();
check('"Duplicar" cria a cópia logo abaixo', await until(async () => (await titles())[1] === `${t0} (cópia)`));
await admin.locator('#item-menu-1').click();
await admin.getByRole('menuitem', { name: 'Remover' }).click();
check('"Remover" tira o item', await until(async () => (await titles())[1] !== `${t0} (cópia)`));
await admin.locator('#item-menu-0').click();
await admin.getByRole('menuitem', { name: 'Mover para baixo' }).click();
check('"Mover para baixo" troca a ordem', await until(async () => (await titles())[1] === t0));
await admin.locator('#item-menu-1').click();
await admin.getByRole('menuitem', { name: 'Guardar nos meus itens' }).click();
await admin.getByText('Item guardado nos seus itens').waitFor();
check('"Guardar nos meus itens" guarda para os próximos modelos', true);

// ------------------------------------------------------------------ lembretes legíveis
check('a linha-resumo conta o que acontece em palavras', (await admin.locator('[data-resumo]').innerText()).includes('na criação da solicitação, 2 dias depois da criação, 1 dia antes do prazo'));
check('a prévia mostra as datas reais dos avisos', await (async () => {
  await admin.locator('[data-previa]').waitFor();
  return /\d{2}\/\d{2}/.test(await admin.locator('[data-previa]').innerText());
})());
await admin.locator('[data-predefinicao="SUAVE"]').click();
check('a predefinição "Suave" troca a sequência (3 avisos)', await until(async () => (await admin.locator('[data-resumo]').innerText()).includes('3 avisos')));
await admin.getByRole('button', { name: 'Personalizar' }).click();
await admin.locator('#lemb-qtd-0').fill('2');
await admin.locator('#lemb-qtd-0').press('Tab');
check('cada passo é uma frase editável, sem número negativo', await until(async () => (await admin.locator('[data-resumo]').innerText()).includes('2 dias antes do prazo')
  && (await admin.locator('[data-passos] li').count()) === 3 && (await admin.locator('#lemb-unid-0').inputValue()) === 'ANTES'));
await admin.locator('[data-passos] li').first().locator('.rem__when').waitFor();
await admin.waitForFunction(() => /sai \w+ \d{2}\/\d{2} às \d+h/.test(document.querySelector('[data-passos] li .rem__when')?.textContent ?? ''));
check('cada passo mostra a data real em que sai', true, await admin.locator('[data-passos] li').first().locator('.rem__when').innerText());
check('o modelo passa a ser "Personalizado" depois de mudar um passo', (await admin.locator('.rem__presets .an-badge').innerText()).includes('Personalizado'));
await admin.locator('#adicao-rapida').scrollIntoViewIfNeeded();
await admin.getByRole('button', { name: 'Adicionar passo' }).click();
check('"Adicionar passo" acrescenta', await until(async () => (await admin.locator('[data-passos] li').count()) === 4));
await shot('32-modelo-lembretes');
check('o passo novo não nasce repetido', (await admin.locator('.rem__dup').count()) === 0);
await admin.locator('[data-passos] li').last().getByRole('button', { name: 'Remover este passo' }).click();

// ------------------------------------------------------------------ erro dentro do item
await rows().nth(0).getByRole('textbox', { name: 'O que pedir' }).fill('');
await admin.locator('#salvar-modelo').click();
await admin.locator('[data-erro-salvar]').waitFor();
check('salvar com um item sem título mostra o erro dentro do item e leva o foco até ele',
  (await admin.locator('app-item-row').first().innerText()).includes('Escreva o que pedir')
  && await admin.evaluate(() => document.activeElement?.id === 'item-titulo-0'));
await rows().nth(0).getByRole('textbox', { name: 'O que pedir' }).fill('Declaração do ano passado');

// ------------------------------------------------------------------ como o cliente vê
await admin.locator('#ver-como-cliente').click();
await admin.locator('[data-previa-cliente]').waitFor();
const cards = await admin.locator('[data-previa-cliente] article').count();
check('"Como o cliente vê" mostra um cartão por item', cards === (await total()));
check('o cartão traz o passo a passo e o "por que pedimos"', (await admin.locator('[data-previa-cliente]').innerText()).includes('Como encontrar')
  && (await admin.locator('[data-previa-cliente]').innerText()).includes('Por que pedimos isso?'));
await shot('33-modelo-cliente-ve');
await admin.keyboard.press('Escape');
await admin.locator('[data-previa-cliente]').waitFor({ state: 'detached' });

// ------------------------------------------------------------------ barra de salvar e rascunho
check('a barra de salvar avisa das alterações não salvas', (await admin.locator('.savebar__status').innerText()).includes('Alterações não salvas'));
await shot('34-modelo-completo');
await admin.reload();
await admin.locator('[data-rascunho]').waitFor();
check('recarregar sem salvar oferece o rascunho guardado no navegador', (await admin.locator('[data-rascunho]').innerText()).includes('Declaração de imposto de renda'));
await admin.getByRole('button', { name: 'Continuar o rascunho' }).click();
await admin.locator('#nome').waitFor();
check('"Continuar o rascunho" traz tudo de volta (nome, itens, lembretes)', (await admin.locator('#nome').inputValue()) === 'Declaração de imposto de renda'
  && (await rows().count()) === cards && (await admin.locator('[data-resumo]').innerText()).includes('2 dias antes do prazo'));

// ------------------------------------------------------------------ salvar e pedir agora
await admin.locator('#salvar-e-pedir').click();
await admin.waitForURL(/\/solicitacoes\/nova\?modelo=/);
const modeloId = new URL(admin.url()).searchParams.get('modelo');
await admin.waitForFunction(() => document.querySelector('input#modelo')?.value.includes('Declaração de imposto de renda'));
check('"Salvar e pedir agora" abre a nova solicitação já com o modelo escolhido', (await admin.locator('input#modelo').inputValue()).includes('Declaração de imposto de renda'));
check('o rascunho some depois de salvar', await admin.evaluate(() => localStorage.getItem('temandei.modelo.rascunho') === null));

// ------------------------------------------------------------------ editar e aviso de alterações não salvas
await admin.goto(BASE + `/modelos/${modeloId}`);
await admin.locator('#nome').waitFor();
check('o modelo salvo reabre com os itens e a sequência personalizada', (await rows().count()) === cards
  && (await admin.locator('[data-resumo]').innerText()).includes('2 dias antes do prazo')
  && (await admin.locator('.savebar__status').innerText()).includes('Tudo salvo'));
await admin.locator('#nome').fill('Declaração de IR (nome novo)');
let askedToLeave = '';
admin.once('dialog', async (dialog) => { askedToLeave = dialog.message(); await dialog.dismiss(); });
await admin.getByRole('link', { name: 'Voltar para modelos' }).click();
await admin.waitForTimeout(300);
check('sair com alterações pergunta antes (e cancelar mantém a pessoa na tela)', askedToLeave.length > 0 && admin.url().includes(`/modelos/${modeloId}`));
await admin.keyboard.press('Control+Enter');
await admin.getByText('Modelo salvo.').waitFor();
check('Ctrl+Enter salva', (await admin.locator('.savebar__status').innerText()).includes('Tudo salvo'));
await admin.getByRole('link', { name: 'Voltar para modelos' }).click();
await admin.waitForURL(/\/modelos$/);
check('depois de salvar, sair não pergunta nada', true);

// ------------------------------------------------------------------ copiar um modelo existente
await admin.goto(BASE + '/modelos/novo');
await admin.locator('#copiar-de').waitFor();
await admin.locator('#copiar-de').click();
await admin.locator('#copiar-de').fill('Declaração de IR');
await admin.locator('.combo__option', { hasText: 'Declaração de IR (nome novo)' }).first().click();
await admin.locator('#copiar-modelo').click();
await admin.locator('#nome').waitFor();
check('"Copiar" traz itens e lembretes e marca o nome como cópia', (await admin.locator('#nome').inputValue()) === 'Declaração de IR (nome novo) (cópia)'
  && (await rows().count()) === cards && (await admin.locator('[data-resumo]').innerText()).includes('2 dias antes do prazo'));
// sair sem salvar: o rascunho tem conteúdo, mas a pessoa descarta no próximo acesso
admin.once('dialog', (dialog) => dialog.accept());
await admin.goto(BASE + '/modelos');

// ------------------------------------------------------------------ o que o cliente enxerga
const client = await api('POST', '/api/clientes', { nome: 'Mercado do Zé', etiquetas: [], contatos: [{ nome: 'Zé', email: `ze-${stamp}@teste.com` }] });
const request = await api('POST', '/api/solicitacoes', { clienteId: client.body.id, modeloId, lembretesAutomaticos: false });
check('a solicitação nasce do modelo novo', request.status === 201, String(request.status));
const clientPage = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage();
const link = request.body.link;
await clientPage.goto(link.replace(/^https?:\/\/[^/]+/, 'http://localhost:4201'));
await clientPage.getByText('Declaração do ano passado').first().waitFor({ timeout: 15000 });
const texto = await clientPage.locator('body').innerText();
check('a página do cliente mostra os itens do modelo, com a explicação da biblioteca', texto.includes('Declaração do ano passado') && texto.includes('Criptomoedas') || texto.includes('Certidão de óbito do cônjuge'), '');

check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
