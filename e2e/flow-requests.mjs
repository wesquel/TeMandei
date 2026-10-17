/*
 * Fluxo de solicitações no navegador (semana 3): o escritório cria uma solicitação a partir de um modelo da
 * biblioteca, o cliente final abre o link no celular (sem login), responde cada item e envia arquivos, e o
 * escritório acompanha, renova e revoga o link.
 *
 * Pré-requisitos: `make up`, o backend (perfil local), `npx ng serve office-app` e `npx ng serve client-page`.
 * Uso:  node e2e/flow-requests.mjs     (BASE e CLIENT_BASE mudam os endereços; SHOTS salva capturas de tela)
 */
import { chromium } from 'playwright';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { minimalPdf } from './files.mjs';

const BASE = process.env.BASE ?? 'http://localhost:4200';
const CLIENT_BASE = process.env.CLIENT_BASE ?? 'http://localhost:4201';
const SHOTS = process.env.SHOTS;
const stamp = Date.now();
const email = `adm-${stamp}@teste.com`;
const password = 'Cafe-com-leite-2026';

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

const browser = await chromium.launch();
const errors = [];
const watch = (page) => {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
  });
};
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(450); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); } };

// ------------------------------------------------------------------ escritório: conta e cliente
const admin = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
watch(admin);
await admin.goto(BASE + '/cadastrar');
await admin.getByLabel('Nome do escritório').fill('Escritório Silva');
await admin.getByLabel('Seu nome').fill('Ana Silva');
await admin.getByLabel('E-mail').fill(email);
await admin.getByLabel('Senha', { exact: true }).fill(password);
await admin.getByRole('button', { name: 'Criar conta' }).click();
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Ana./ }).waitFor();

await admin.getByRole('link', { name: 'Clientes', exact: true }).click();
await admin.getByRole('link', { name: 'Novo cliente' }).first().click();
await admin.getByLabel('Nome do cliente').fill('Padaria Pão Nosso');
await admin.getByRole('button', { name: 'Salvar', exact: true }).click();
await admin.getByText('Cliente criado. Agora adicione um contato.').waitFor();
await admin.getByLabel('Nome do contato').fill('Sr. João');
await admin.getByLabel('E-mail').fill('joao@padaria.com');
await admin.getByLabel('Telefone (WhatsApp)').fill('(11) 91234-5678');
await admin.getByRole('button', { name: 'Adicionar contato' }).click();
await admin.waitForFunction(() => [...document.querySelectorAll('input[type="tel"]')].some((el) => el.value === '+5511912345678'));

// ------------------------------------------------------------------ escritório: nova solicitação
await admin.getByRole('link', { name: 'Solicitações', exact: true }).click();
await admin.getByText(/Você ainda não pediu documentos/).waitFor();
check('lista de solicitações vazia convida a criar a primeira', true);
await admin.getByRole('link', { name: 'Nova solicitação' }).first().click();
await admin.getByRole('heading', { name: 'Nova solicitação' }).waitFor();
check('não dá para criar sem escolher cliente e modelo', await admin.getByRole('button', { name: 'Criar solicitação' }).isDisabled());
await admin.locator('#cliente').selectOption({ label: 'Padaria Pão Nosso' });
await admin.locator('#contato').waitFor();
const irpf = await admin.locator('#modelo option', { hasText: 'IRPF 2027' }).first().getAttribute('value');
await admin.locator('#modelo').selectOption(irpf);
await admin.getByText(/Prazo padrão deste modelo/).waitFor();
await admin.getByRole('button', { name: 'Criar solicitação' }).click();
await admin.getByText('Solicitação criada.').waitFor();
const link = (await admin.locator('.copy-box code').innerText()).trim();
check('o link do cliente aponta para a página do cliente final', new RegExp(`^${CLIENT_BASE}/r/[\\w-]{40,}$`).test(link), link.slice(0, 60));
const whatsapp = await admin.getByRole('link', { name: 'Enviar pelo WhatsApp' }).getAttribute('href');
check('o botão de WhatsApp leva o link ao telefone do contato', whatsapp?.startsWith('https://wa.me/5511912345678?text=') && whatsapp.includes(encodeURIComponent(link)), whatsapp?.slice(0, 50));
await shot(admin, '21-solicitacao-criada');

// ------------------------------------------------------------------ cliente final no celular
const clientContext = await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, hasTouch: true });
const phone = await clientContext.newPage();
watch(phone);
const external = [];
phone.on('request', (r) => { if (!r.url().startsWith(CLIENT_BASE)) external.push(r.url()); });
await phone.goto(link);
// a fita de etapas: cada etapa é um painel de tela cheia; só o painel em tela está ativo (os outros ficam inertes)
const on = phone.locator('.track__panel--on');
const bar = phone.locator('.actions-bar');
const panelText = async () => (await on.innerText()).replace(/\s+/g, ' ');
const kind = () => on.getAttribute('data-panel');
const waitKind = (k) => phone.locator(`.track__panel--on[data-panel="${k}"]`).waitFor();
const at = (text) => phone.locator('.block--on .block__sub', { hasText: text }).waitFor();
const position = async () => (await phone.locator('.block--on .block__sub').innerText()).trim();
const blockName = async () => (await phone.locator('.block--on .block__name').innerText()).trim();
const press = (name) => bar.getByRole('button', { name, exact: true }).click();
const swipe = (dx) => phone.evaluate((dx) => {
  const el = document.querySelector('.track__panel--on');
  const touch = (x) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 });
  el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, changedTouches: [touch(200)], touches: [touch(200)] }));
  el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, changedTouches: [touch(200 + dx)] }));
}, dx);
const pageFits = () => phone.evaluate(() => {
  const doc = document.documentElement;
  return doc.scrollHeight <= doc.clientHeight && doc.scrollWidth <= doc.clientWidth;
});
const panelOverflow = () => phone.evaluate(() => {
  const panel = document.querySelector('.track__panel--on');
  return panel.scrollHeight - panel.clientHeight;
});
const openSheet = async () => { await phone.locator('.steps-indicator').click(); await phone.locator('.sheet').waitFor(); };
await waitKind('ola');
check('a página mostra o escritório e o nome do contato', (await phone.locator('.client-page').innerText()).includes('Escritório Silva') && (await phone.locator('.client-page').innerText()).includes('Sr. João'));
check('a tela é uma fita de etapas (5 obrigatórios + 7 opcionais + 5 de texto), não uma página que rola', (await phone.locator('.track__strip').count()) === 1 && (await phone.locator('.track__panel').count()) === 17);
check('só a etapa em tela está ativa; as outras ficam inertes (sem foco)', (await phone.locator('.track__panel:not([inert])').count()) === 1);
check('sem nada enviado, o link abre na boas-vindas (a primeira etapa)', (await kind()) === 'ola');
check('a primeira etapa cumprimenta pelo nome e explica o que vai acontecer', /(Bom dia|Boa tarde|Boa noite), Sr\. João!/.test(await on.getByRole('heading', { level: 1 }).innerText()) && (await panelText()).includes('Primeiro, 5 itens obrigatórios') && (await panelText()).includes('Depois, 7 itens opcionais') && (await panelText()).includes('O escritório confere'));
check('o prazo aparece em linguagem de gente', /Prazo: \d\d\/\d\d\/\d{4} \(faltam \d+ dias\)/.test(await on.locator('.deadline').innerText()));
check('o indicador do topo tem três blocos: Boas-vindas, Obrigatórios e Opcionais', (await phone.locator('.block__name').allInnerTexts()).join('|') === 'Boas-vindas|Obrigatórios|Opcionais');
check('o bloco de boas-vindas está em destaque e o leitor de tela ouve "Etapa 1 de 17"', (await blockName()) === 'Boas-vindas' && (await phone.locator('.block--on').getAttribute('aria-current')) === 'step' && (await phone.locator('.steps-indicator + [role="status"]').innerText()).startsWith('Etapa 1 de 17'));
check('a página não rola na vertical nem na horizontal e a etapa cabe na tela', (await pageFits()) && (await panelOverflow()) <= 0);
await shot(phone, '22-cliente-inicio');
await swipe(-150);
await waitKind('obrigatorios');
check('arrastar o dedo para a esquerda passa para a etapa seguinte (a fita desliza)', (await phone.locator('.track__strip').evaluate((el) => el.style.transform)) === 'translateX(-100%)');
await swipe(150);
await waitKind('ola');
check('arrastar para a direita volta uma etapa', (await phone.locator('.track__strip').evaluate((el) => el.style.transform)) === 'translateX(0%)');
await press('Próximo');
await on.getByRole('heading', { name: 'Documentos obrigatórios' }).waitFor();
check('a segunda etapa explica os obrigatórios e lista o que vem', (await phone.locator('.track__panel--on .preview li').count()) === 5 && (await panelText()).includes('Sem o documento agora?'));
check('a etapa de explicação também cabe sem rolar', (await panelOverflow()) <= 0);
await shot(phone, '29-cliente-obrigatorios');

const dir = mkdtempSync(join(tmpdir(), 'coleta-e2e-'));
const pdf = join(dir, 'extrato.pdf');
writeFileSync(pdf, minimalPdf('Extrato de teste'));
const exe = join(dir, 'virus.exe');
writeFileSync(exe, Buffer.from('MZ'));
const picker = on.locator('input[type="file"]:not([capture])');

// ---- passo a passo: obrigatórios, um por vez
await press('Começar');
await at('Item 1 de 5');
check('"Começar" leva ao primeiro item obrigatório, no bloco dos Obrigatórios', (await blockName()) === 'Obrigatórios' && (await position()) === 'Item 1 de 5');
await shot(phone, '29-cliente-passo');
await swipe(-150);
await phone.waitForTimeout(500);
check('arrastar para a frente não pula um item que ainda não foi respondido', (await position()) === 'Item 1 de 5');
await phone.goBack();
await waitKind('obrigatorios');
check('o botão voltar do celular volta uma etapa (e não sai da página)', true);
await press('Começar');
await at('Item 1 de 5');
await picker.setInputFiles(exe);
await on.getByText(/Esse tipo de arquivo não é aceito/).waitFor();
await on.getByRole('button', { name: 'Descartar' }).click();
check('um arquivo .exe é recusado antes de enviar', true);
check('sem enviar nada, o botão é "Pular por enquanto"', await bar.getByRole('button', { name: 'Pular por enquanto' }).isVisible());
await picker.setInputFiles(pdf);
await on.getByText('extrato.pdf').waitFor();
await bar.getByRole('button', { name: 'Continuar' }).waitFor();
check('depois de enviar, o botão vira "Continuar"', true);
await on.getByRole('button', { name: 'Remover' }).click();
await bar.getByRole('button', { name: 'Pular por enquanto' }).waitFor();
check('remover o arquivo devolve o item a pendente', true);
await picker.setInputFiles(pdf);
await on.getByText('extrato.pdf').waitFor();
await press('Continuar');
await at('Item 2 de 5');
await press('Voltar');
await at('Item 1 de 5');
check('o botão Voltar da barra volta ao item anterior, que continua com o arquivo', await on.getByText('extrato.pdf').isVisible());
await press('Continuar');
await at('Item 2 de 5');
await picker.setInputFiles(pdf);
await press('Continuar');
await at('Item 3 de 5');
check('o indicador marca em verde os itens já enviados', (await phone.locator('.block[data-block="obrigatorios"] .seg--ok').count()) === 2);
await phone.reload();
await waitKind('item');
check('no meio dos obrigatórios, reabrir o link pula as explicações e cai no próximo item que falta', (await position()) === 'Item 3 de 5' && (await phone.locator('.track__panel[data-panel="ola"]').count()) === 0 && (await phone.locator('.track__panel[data-panel="obrigatorios"]').count()) === 0);
await on.getByRole('button', { name: 'Não', exact: true }).click();
await at('Item 4 de 5');
check('responder sim ou não avança sozinho para o próximo item', true);
await on.getByRole('button', { name: 'Não', exact: true }).click();
await at('Item 5 de 5');
await on.locator('textarea').fill('Simples Nacional');
await on.getByRole('button', { name: 'Salvar e continuar' }).click();
await on.getByRole('heading', { name: 'Obrigatórios enviados, obrigado!' }).waitFor();
check('ao terminar o último obrigatório, a página agradece', true);
await shot(phone, '23-cliente-completo');

// ---- depois, os opcionais (sem obrigar)
await press('Próximo');
await on.getByRole('heading', { name: 'Documentos opcionais' }).waitFor();
check('a etapa dos opcionais explica que não são obrigatórios e lista os 7 (5 + "e mais 2")', (await panelText()).includes('não são obrigatórios') && (await phone.locator('.track__panel--on .preview li').count()) === 6 && (await phone.locator('.track__panel--on .preview__more').innerText()).includes('e mais 2 itens'));
await press('Enviar os opcionais');
await at('Item 1 de 7');
check('os opcionais ficam no bloco Opcionais e avisam que podem ser pulados', (await blockName()) === 'Opcionais' && (await on.locator('.step__optional').innerText()).includes('pode pular'));
await press('Pular por enquanto');
await at('Item 2 de 7');
check('o item explica onde encontrar o documento em passos numerados', (await on.locator('.how-to__steps li').count()) === 4 && (await on.locator('.how-to__steps li').first().innerText()).includes('Meu INSS'));
check('o exemplo aparece junto da explicação (item de arquivo)', (await on.locator('.how-to__example').innerText()).includes('Exemplo'));
check('"Por que pedimos isso?" começa fechado e abre ao tocar', (await on.locator('details.why').getAttribute('open')) === null);
await on.locator('details.why summary').click();
check('o "por que pedimos" explica a razão do pedido', (await on.locator('details.why p').innerText()).includes('Receita'));
await on.getByRole('button', { name: 'Não se aplica a mim' }).click();
check('"não se aplica" mostra os motivos prontos que o escritório configurou, mais "Outro motivo"', (await on.locator('.reason-chip').allInnerTexts()).join('|') === 'Não sou aposentado nem pensionista|Não recebi benefício do INSS no ano|Outro motivo…');
await shot(phone, '31-cliente-nao-se-aplica');
await on.getByRole('button', { name: 'Não sou aposentado nem pensionista' }).click();
await at('Item 3 de 7');
check('um toque num motivo pronto marca "não se aplica" e avança, sem digitar nada', true);

// ---- a folha com todas as etapas, aberta pelo indicador
await openSheet();
check('tocar no indicador abre a folha com 5 obrigatórios, 7 opcionais, a explicação dos opcionais e o resumo', (await phone.locator('.sheet .check-row').count()) === 14);
check('a folha marca onde a pessoa está', (await phone.locator('.sheet [aria-current="step"]').innerText()).includes('Você está aqui'));
await phone.keyboard.press('Escape');
await phone.locator('.sheet').waitFor({ state: 'detached' });
check('Esc fecha a folha e devolve o foco ao indicador', await phone.locator('.steps-indicator').evaluate((el) => document.activeElement === el));
await openSheet();
await phone.goBack();
await phone.locator('.sheet').waitFor({ state: 'detached' });
check('o botão voltar do celular só fecha a folha, sem mudar de etapa', (await position()) === 'Item 3 de 7');
await openSheet();
await phone.locator('.sheet .check-row', { hasText: 'Resumo do envio' }).click();
await waitKind('resumo');
await on.getByText('Tudo o que é obrigatório foi enviado!').waitFor();
check('escolher o resumo na folha vai direto à última etapa', true);
check('o resumo mostra o obrigatório completo', /5 de 5/.test(await on.locator('.an-progress').innerText()));
check('cada item enviado ou respondido ganha o selo de pronto', (await on.locator('.check-row__icon--ok').count()) === 5);
const overflow = await phone.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
check('a página do cliente não estoura a largura no celular', !overflow);
await phone.reload();
await waitKind('resumo');
check('recarregar a página mantém as respostas (e, com os opcionais já mexidos, abre no resumo)', (await on.locator('.check-row__icon--ok').count()) === 5);
await on.locator('.check-row', { hasText: 'Informe do empregador' }).click();
await at('Item 1 de 5');
await phone.goBack();
await waitKind('resumo');
check('o botão voltar do celular volta para o resumo', true);

// ------------------------------------------------------------------ escritório acompanha
await admin.getByRole('link', { name: 'Ver solicitação' }).click();
await admin.getByRole('heading', { level: 1 }).waitFor();
await admin.locator('.an-badge', { hasText: 'Completa' }).first().waitFor();
check('o escritório vê a solicitação completa', true);
const detail = await admin.locator('.page').innerText();
check('o histórico mostra criação, arquivo enviado e conclusão', ['Solicitação criada', 'Arquivo enviado', 'Arquivo removido', 'Todos os itens obrigatórios prontos'].every((t) => detail.includes(t)));
check('as respostas e os arquivos aparecem no detalhe', detail.includes('Simples Nacional') && detail.includes('extrato.pdf'));
check('o motivo escolhido pelo cliente aparece no detalhe', detail.includes('Não sou aposentado nem pensionista'));
await shot(admin, '24-solicitacao-detalhe');

// ------------------------------------------------------------------ revisão: baixar, pedir correção, cliente reenvia
// um item OBRIGATÓRIO com arquivo: pedir correção nele reabre o andamento (num opcional, o pedido continuaria completo)
const reviewRow = admin.locator('.rows > li.row', { hasText: 'Obrigatório' }).filter({ hasText: 'extrato.pdf' }).first();
const reviewTitle = (await reviewRow.locator('.row__title').innerText()).trim();
const [downloaded] = await Promise.all([
  admin.waitForEvent('download'),
  reviewRow.getByRole('button', { name: 'Baixar' }).first().click(),
]);
check('o escritório baixa o arquivo enviado pelo cliente', downloaded.suggestedFilename() === 'extrato.pdf', downloaded.suggestedFilename());
await admin.getByText('Arquivo baixado').first().waitFor();
check('cada download fica registrado no histórico', true);
await reviewRow.getByRole('button', { name: 'Pedir correção' }).click();
await reviewRow.getByLabel('O que precisa ser corrigido?').fill('O extrato é de agosto');
await reviewRow.getByRole('button', { name: 'Enviar pedido' }).click();
await reviewRow.locator('.an-badge', { hasText: 'Precisa corrigir' }).waitFor();
check('pedir correção reabre o andamento da solicitação', (await admin.locator('header .an-badge', { hasText: 'Em andamento' }).count()) === 1);
await phone.reload();
await waitKind('item');
check('com correção pendente, o link pula as explicações e abre direto no item a corrigir', (await on.locator('app-item').innerText()).includes(reviewTitle) && (await phone.locator('.track__panel[data-panel="ola"]').count()) === 0);
check('o indicador escreve "1 correção" em vermelho no bloco dos obrigatórios e pinta o tracinho de vermelho', (await phone.locator('.block[data-block="obrigatorios"] .block__sub--fix').innerText()).includes('1 correção') && (await phone.locator('.block[data-block="obrigatorios"] .seg--fix').count()) === 1);
check('o cliente vê o motivo e o item volta a exigir ação', (await on.locator('app-item').innerText()).includes('O extrato é de agosto') && (await on.locator('app-item').innerText()).includes('O escritório pediu uma correção'));
await shot(phone, '27-cliente-correcao');
const fixedPdf = join(dir, 'extrato-corrigido.pdf');
writeFileSync(fixedPdf, minimalPdf('Extrato corrigido de setembro'));
await picker.setInputFiles(fixedPdf);
await on.locator('app-item .an-badge', { hasText: 'Enviado' }).waitFor();
await press('Continuar');
await on.getByRole('heading', { name: 'Obrigatórios enviados, obrigado!' }).waitFor();
check('ao reenviar, o item volta a "Enviado", a correção some do indicador e o pedido volta a completo', (await phone.locator('.block__sub--fix').count()) === 0);

// ------------------------------------------------------------------ renovar e revogar
await admin.getByRole('button', { name: 'Gerar novo link' }).click();
await admin.locator('.copy-box code').waitFor();
const newLink = (await admin.locator('.copy-box code').innerText()).trim();
check('gerar novo link entrega outro endereço', newLink !== link && newLink.startsWith(`${CLIENT_BASE}/r/`));
await phone.reload();
await phone.getByRole('heading', { name: 'Este link não funciona' }).waitFor();
check('o link antigo deixa de funcionar', true);
await phone.goto(newLink);
await phone.getByText('Tudo o que é obrigatório foi enviado!').waitFor();
check('o link novo abre a mesma solicitação', true);
await admin.getByRole('button', { name: 'Revogar link' }).click();
await admin.getByText('Sem link ativo').waitFor();
await phone.reload();
await phone.getByRole('heading', { name: 'Este link não funciona' }).waitFor();
check('revogar bloqueia o acesso', true);
await shot(phone, '25-link-invalido');
await admin.getByRole('link', { name: 'Solicitações', exact: true }).first().click();
await admin.locator('table tbody tr', { hasText: 'Padaria Pão Nosso' }).locator('.an-badge', { hasText: 'Completa' }).waitFor();
check('a lista mostra a solicitação como completa', true);

// ------------------------------------------------------------------ segundo pedido: valor, data e "sim" com arquivo
const modelId = await admin.evaluate(async () => {
  const xsrf = decodeURIComponent(document.cookie.split('; ').find((c) => c.startsWith('XSRF-TOKEN='))?.split('=')[1] ?? '');
  const item = (titulo, tipo, obrigatorio, extra = {}) => ({ titulo, instrucao: null, tipo, obrigatorio, sensivel: false, pedeArquivoSeSim: false, ...extra });
  const response = await fetch('/api/modelos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': xsrf },
    body: JSON.stringify({
      nome: 'Cadastro rápido', descricao: null, categoria: 'OUTRO', prazoPadraoDias: 5, sequenciaLembretes: [], revisadoPorContador: false,
      itens: [
        item('Regime tributário', 'TEXTO', true),
        item('Faturamento do mês', 'VALOR', true),
        item('Data de abertura', 'DATA', true),
        item('Tem funcionários?', 'SIM_NAO', true, { pedeArquivoSeSim: true }),
        item('Observações', 'TEXTO', false),
      ],
    }),
  });
  return (await response.json()).id;
});
await admin.goto(BASE + '/solicitacoes/nova');
await admin.locator('#cliente option', { hasText: 'Padaria Pão Nosso' }).waitFor({ state: 'attached' });
await admin.locator('#cliente').selectOption({ label: 'Padaria Pão Nosso' });
await admin.locator('#contato').waitFor();
await admin.locator('#modelo').selectOption(modelId);
await admin.getByLabel('Título (opcional)').fill('Cadastro de março');
await admin.getByRole('button', { name: 'Criar solicitação' }).click();
await admin.getByText('Solicitação criada.').waitFor();
const link2 = (await admin.locator('.copy-box code').innerText()).trim();

// layout: em 360×640 a página nunca rola; só uma etapa comprida rola por dentro
const small = await (await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, hasTouch: true })).newPage();
watch(small);
await small.goto(link2);
await small.locator('.track__panel--on').waitFor();
const layout = await small.evaluate(() => {
  const doc = document.documentElement;
  return {
    page: doc.scrollHeight - doc.clientHeight,
    wide: doc.scrollWidth - doc.clientWidth,
    panels: [...document.querySelectorAll('.track__panel')].map((p) => ({ kind: p.dataset.panel, over: p.scrollHeight - p.clientHeight })),
  };
});
check('em 360×640 a página não rola (nem na vertical, nem na horizontal)', layout.page <= 0 && layout.wide <= 0, JSON.stringify({ page: layout.page, wide: layout.wide }));
check('em 360×640 as 10 etapas do segundo pedido cabem na tela sem rolar por dentro (menos o resumo)', layout.panels.length === 10 && layout.panels.filter((p) => p.kind !== 'resumo').every((p) => p.over <= 0), JSON.stringify(layout.panels.filter((p) => p.over > 0)));
await small.close();

await phone.goto(link2);
await waitKind('ola');
check('o segundo pedido abre na boas-vindas e conta 4 obrigatórios e 1 opcional', (await panelText()).includes('Primeiro, 4 itens obrigatórios') && (await panelText()).includes('Depois, 1 item opcional'));
await press('Próximo');
await press('Começar');
await at('Item 1 de 4');
await on.locator('textarea').fill('Simples Nacional');
await on.getByRole('button', { name: 'Salvar e continuar' }).click();
await at('Item 2 de 4');
await on.locator('input[inputmode="decimal"]').fill('abc');
await on.getByRole('button', { name: 'Salvar e continuar' }).click();
await on.getByText(/Informe um valor em reais/).waitFor();
check('valor inválido mostra o erro na hora e não avança', (await position()) === 'Item 2 de 4');
await on.locator('input[inputmode="decimal"]').fill('1.234,56');
await on.getByRole('button', { name: 'Salvar e continuar' }).click();
await at('Item 3 de 4');
await on.locator('input[type="date"]').fill('2020-01-15');
await on.getByRole('button', { name: 'Salvar e continuar' }).click();
await at('Item 4 de 4');
await on.getByRole('button', { name: 'Sim', exact: true }).click();
await on.getByRole('button', { name: 'Escolher arquivos' }).waitFor();
check('responder "sim" pede o documento e não avança até enviar', (await position()) === 'Item 4 de 4' && (await bar.getByRole('button', { name: 'Pular por enquanto' }).isVisible()));
const fake = join(dir, 'falso.pdf');
writeFileSync(fake, Buffer.from('isto não é um pdf, só tem a extensão'));
await picker.setInputFiles(fake);
await on.getByText(/PDF de verdade/).waitFor();
await on.getByRole('button', { name: 'Descartar' }).click();
check('um arquivo falso é recusado pelo servidor com mensagem clara', true);
await picker.setInputFiles(pdf);
await bar.getByRole('button', { name: 'Continuar' }).waitFor();
await press('Continuar');
await on.getByRole('heading', { name: 'Obrigatórios enviados, obrigado!' }).waitFor();
check('enviar o documento conclui o item de sim/não e o fluxo obrigatório', true);
await phone.goto(link2);
await waitKind('opcionais');
check('com os obrigatórios prontos e nenhum opcional enviado, o link abre direto na explicação dos opcionais', (await phone.locator('.track__panel[data-panel="ola"]').count()) === 0 && (await panelText()).includes('Agora, se puder'));
await press('Enviar os opcionais');
await at('Item 1 de 1');
await on.getByRole('button', { name: 'Não se aplica a mim' }).click();
check('sem opções configuradas, a página oferece motivos genéricos e "Outro motivo"', (await on.locator('.reason-chip').allInnerTexts()).join('|') === 'Não se aplica ao meu caso|Outro motivo…');
await on.getByRole('button', { name: 'Outro motivo…' }).click();
await on.getByRole('button', { name: 'Confirmar' }).click();
await on.getByText(/Explique em poucas palavras/).waitFor();
await on.getByLabel('Por que não se aplica?').fill('Não tenho observações');
await on.getByRole('button', { name: 'Confirmar' }).click();
await waitKind('resumo');
await on.getByText('Tudo o que é obrigatório foi enviado!').waitFor();
check('"não se aplica" exige um motivo e, acabando os itens, a fita termina no resumo', true);
await on.locator('.check-row', { hasText: 'Faturamento do mês' }).click();
check('o valor salvo volta formatado em reais', (await on.locator('input[inputmode="decimal"]').inputValue()).includes('1.234,56'));
await phone.goBack();
await waitKind('resumo');
await shot(phone, '26-cliente-segundo-pedido');

await admin.getByRole('link', { name: 'Ver solicitação' }).click();
await admin.locator('.an-badge', { hasText: 'Completa' }).first().waitFor();
const detail2 = await admin.locator('.page').innerText();
check('o detalhe mostra valor, data, sim/não e o motivo', detail2.includes('R$') && detail2.includes('15/01/2020') && detail2.includes('Sim') && detail2.includes('Não tenho observações'));

// ------------------------------------------------------------------ correção em item OPCIONAL com os obrigatórios prontos
const optionalRow = admin.locator('.rows > li.row', { hasText: 'Observações' });
await optionalRow.getByRole('button', { name: 'Pedir correção' }).click();
await optionalRow.getByLabel('O que precisa ser corrigido?').fill('Conte um pouco mais');
await optionalRow.getByRole('button', { name: 'Enviar pedido' }).click();
await optionalRow.locator('.an-badge', { hasText: 'Precisa corrigir' }).waitFor();
check('correção num opcional reabre o pedido para o escritório também', (await admin.locator('header .an-badge', { hasText: 'Em andamento' }).count()) === 1, (await admin.locator('header .an-badge').allInnerTexts()).join('|'));
await phone.goto(link2);
await waitKind('item');
check('com correção pendente num opcional, o link pula as explicações e abre direto no item', (await on.locator('app-item').innerText()).includes('Conte um pouco mais') && (await phone.locator('.track__panel[data-panel="ola"]').count()) === 0);
check('o bloco dos Opcionais avisa "1 correção" em vermelho, mesmo com todos os obrigatórios enviados', (await phone.locator('.block[data-block="opcionais"] .block__sub--fix').innerText()).includes('1 correção'));
await openSheet();
await phone.locator('.sheet .check-row', { hasText: 'Resumo do envio' }).click();
await waitKind('resumo');
check('o título do resumo diz que falta corrigir, não que está tudo certo', (await on.getByRole('heading', { level: 1 }).innerText()).includes('Falta 1 correção'));
check('a barra dos obrigatórios avisa que precisa de correção', (await on.locator('.progress-alert').innerText()).includes('Precisa de correção em 1 item') && (await on.locator('.an-progress-danger').count()) === 1);
check('não aparece o aviso verde de "tudo o que é obrigatório foi enviado"', (await phone.getByText('Tudo o que é obrigatório foi enviado!').count()) === 0);
check('a correção do opcional aparece em destaque com o motivo', (await on.locator('.checklist--fix').innerText()).includes('Observações') && (await on.locator('.checklist--fix').innerText()).includes('Conte um pouco mais'));
await shot(phone, '30-cliente-correcao-opcional');
await press('Corrigir o que foi pedido');
await on.getByText('O escritório pediu uma correção').waitFor();
await on.locator('textarea').fill('Sem observações extras, obrigado');
await on.getByRole('button', { name: 'Salvar e continuar' }).click();
await waitKind('resumo');
await on.getByText('Tudo o que é obrigatório foi enviado!').waitFor();
check('corrigido, a barra volta ao normal e o aviso de correção some', (await on.locator('.progress-alert').count()) === 0 && (await on.locator('.an-progress-danger').count()) === 0);
await admin.reload();
await admin.locator('.an-badge', { hasText: 'Completa' }).first().waitFor();
check('o pedido volta a "Completa" no painel depois da correção', true);

// ------------------------------------------------------------------ aceitar tudo e concluir
check('não dá para concluir antes de revisar', await admin.getByRole('button', { name: 'Concluir solicitação' }).isDisabled());
await admin.getByRole('button', { name: 'Aceitar todos os enviados' }).click();
await admin.locator('.an-badge', { hasText: 'Aceito' }).first().waitFor();
await admin.getByRole('button', { name: 'Concluir solicitação' }).click();
await admin.locator('.done-banner').waitFor();
check('concluir fecha a solicitação', (await admin.locator('header .an-badge', { hasText: 'Concluída' }).count()) === 1);
await phone.reload();
await on.getByRole('heading', { name: 'Pedido concluído' }).waitFor();
check('o cliente vê o pedido concluído e não tem mais o que enviar', (await bar.getByRole('button', { name: /Começar|Continuar|Corrigir|Voltar ao que falta|Enviar os opcionais|Pular/ }).count()) === 0);
await shot(phone, '28-cliente-concluido');

check('a página do cliente não chamou domínio externo', external.length === 0, external.join(','));
check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
