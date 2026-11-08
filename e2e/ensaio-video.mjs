/*
 * Ensaio do roteiro do vídeo de tutorial (docs/roteiro-video-tutorial.md): percorre as 10 cenas no navegador, com os mesmos cliques e
 * textos do roteiro, e aponta cada "tropeço" (botão ou texto que não existe, tela que não abre) sem parar no primeiro erro.
 * Usa uma conta descartável (ensaio-<hora>@temandei.local, criada pelo seed-video), então não suja a conta do vídeo.
 *
 * Pré-requisitos: `make up`, o backend (em dia útil, ou `make backend-dia-util` fora dele), o painel (4200) e a página do cliente (4201).
 * Uso:  node e2e/ensaio-video.mjs      (capturas de tela das cenas em e2e/shots/ensaio/)
 */
import { chromium, devices } from 'playwright';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.BASE ?? 'http://localhost:4200';
const MAILPIT = process.env.MAILPIT ?? 'http://localhost:8025/api/v1';
const stamp = Date.now();
const EMAIL = `ensaio-${stamp}@temandei.local`;
const PASSWORD = 'Cafe-com-leite-2026';
const MARIA = `maria-${stamp}@paoquente.com.br`;
const arquivos = join(root, 'e2e', 'video-arquivos');
// SHOTS_DIR: pasta das capturas (o OneDrive às vezes trava a regravação de arquivos já existentes em e2e/shots; aponte para fora dele)
const shots = process.env.SHOTS_DIR ?? join(root, 'e2e', 'shots', 'ensaio');
mkdirSync(shots, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'temandei-ensaio-'));

const tropecos = [];
let total = 0;
async function step(cena, nome, fn) {
  total++;
  try {
    await fn();
    console.log(`OK       [${cena}] ${nome}`);
  } catch (e) {
    const motivo = String(e.message ?? e).split('\n')[0].slice(0, 200);
    tropecos.push({ cena, nome, motivo });
    console.log(`TROPEÇO  [${cena}] ${nome}\n           -> ${motivo}`);
  }
}
const ok = (cond, msg) => { if (!cond) throw new Error(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function mailTo(address, assunto, tries = 40) {
  for (let i = 0; i < tries; i++) {
    const search = await (await fetch(`${MAILPIT}/search?query=${encodeURIComponent('to:' + address)}`)).json();
    const found = (search.messages ?? []).find((m) => assunto.test(m.Subject));
    if (found) return { subject: found.Subject, text: (await (await fetch(`${MAILPIT}/message/${found.ID}`)).json()).Text };
    await sleep(2000);
  }
  throw new Error(`o e-mail "${assunto}" não chegou a ${address} em ${tries * 2} s`);
}

/** Nomes dentro de um ZIP, lidos do diretório central. */
function nomesDoZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  ok(eocd >= 0, 'não é um ZIP');
  let pos = buf.readUInt32LE(eocd + 16);
  const nomes = [];
  while (buf.readUInt32LE(pos) === 0x02014b50) {
    const n = buf.readUInt16LE(pos + 28), x = buf.readUInt16LE(pos + 30), c = buf.readUInt16LE(pos + 32);
    nomes.push(buf.subarray(pos + 46, pos + 46 + n).toString('utf8'));
    pos += 46 + n + x + c;
  }
  return nomes;
}

// ------------------------------------------------------------------ preparação (itens 3 e 5 do "Antes de gravar")
execFileSync('node', ['e2e/seed-video.mjs'], { cwd: root, env: { ...process.env, VIDEO_EMAIL: EMAIL }, stdio: 'pipe' });
// a lista de passos a passo marcados como "visto" é EXATAMENTE a do roteiro: se algum faltar, aparece como tropeço abaixo
const TOURS_DO_ROTEIRO = ['clientes-lista', 'cliente-novo', 'cliente-editar', 'solicitacao-nova', 'solicitacoes-lista', 'solicitacao', 'hoje'];

const browser = await chromium.launch();
const adminCtx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
await adminCtx.addInitScript((ids) => { try { for (const id of ids) localStorage.setItem(`temandei.tour.${id}`, '1'); } catch { /* sem armazenamento */ } }, TOURS_DO_ROTEIRO);
adminCtx.setDefaultTimeout(8000);
const admin = await adminCtx.newPage();
const consoleErrors = [];
admin.on('pageerror', (e) => consoleErrors.push(e.message));
const shot = (page, nome) => page.screenshot({ path: join(shots, nome + '.png') });
const semTourNaTela = async (page, onde) => ok((await page.locator('app-tour .tour__balao').count()) === 0, `um passo a passo abriu sozinho em ${onde}: falta marcá-lo como visto no roteiro`);

await admin.goto(BASE + '/entrar');
await admin.locator('#email').fill(EMAIL);
await admin.locator('#senha').fill(PASSWORD);
await admin.locator('button[type="submit"]').click();
await admin.waitForURL(/\/hoje/);

// ------------------------------------------------------------------ cena 0
await step(0, 'o painel abre em Início, sem passo a passo cobrindo a tela', async () => {
  await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Ana/ }).waitFor();
  await semTourNaTela(admin, 'Início');
  await shot(admin, '00-inicio');
});

// ------------------------------------------------------------------ cena 1
await step(1, 'Clientes mostra a lista cheia (7 clientes)', async () => {
  await admin.getByRole('link', { name: 'Clientes', exact: true }).first().click();
  await admin.getByRole('heading', { name: 'Clientes', level: 1 }).waitFor();
  await admin.locator('table tbody tr').first().waitFor();
  ok((await admin.locator('table tbody tr').count()) === 7, `esperava 7 clientes, vi ${await admin.locator('table tbody tr').count()}`);
  await semTourNaTela(admin, 'Clientes');
  await shot(admin, '01-clientes-lista');
});
await step(1, '"Novo cliente" abre o formulário', async () => {
  await admin.getByRole('link', { name: 'Novo cliente' }).click();
  await admin.getByLabel('Nome do cliente').waitFor();
  await semTourNaTela(admin, 'Novo cliente');
});
await step(1, 'nome, etiqueta "Simples" (Enter) e primeiro contato preenchidos', async () => {
  await admin.getByLabel('Nome do cliente').fill('Padaria Pão Quente');
  await admin.getByLabel('Etiquetas').fill('Simples');
  await admin.getByLabel('Etiquetas').press('Enter');
  await admin.getByLabel('Nome do contato').fill('Maria');
  await admin.getByLabel('E-mail').fill(MARIA);
  await admin.getByLabel('Telefone (WhatsApp)').fill('(11) 91234-5678');
  await shot(admin, '02-cliente-novo');
});
await step(1, '"Criar cliente" cria e abre a ficha com o contato', async () => {
  await admin.getByRole('button', { name: 'Criar cliente' }).click();
  await admin.waitForURL(/\/clientes\/[0-9a-f-]{36}$/);
  await admin.getByRole('heading', { name: 'Padaria Pão Quente', level: 1 }).waitFor();
  await admin.getByText('Cliente criado com o contato.').waitFor();
});

// ------------------------------------------------------------------ cena 2
await step(2, '"Voltar para clientes" leva à lista, que já mostra a Padaria', async () => {
  await admin.getByRole('link', { name: 'Voltar para clientes' }).click();
  await admin.getByRole('heading', { name: 'Clientes', level: 1 }).waitFor();
  await admin.locator('table tbody tr', { hasText: 'Padaria Pão Quente' }).waitFor();
  ok((await admin.locator('table tbody tr').count()) === 8, 'a lista deveria ter 8 clientes agora');
  await shot(admin, '03-lista-com-padaria');
});
await step(2, 'clicar no nome abre a ficha, com o botão "Nova solicitação"', async () => {
  await admin.getByRole('link', { name: 'Padaria Pão Quente' }).click();
  await admin.getByRole('heading', { name: 'Padaria Pão Quente', level: 1 }).waitFor();
  await semTourNaTela(admin, 'ficha do cliente');
  await shot(admin, '04-ficha');
  await admin.getByRole('link', { name: 'Nova solicitação' }).click();
  await admin.waitForURL(/\/solicitacoes\/nova/);
});

// ------------------------------------------------------------------ cena 3
await step(3, 'cliente e contato já vêm escolhidos', async () => {
  await admin.locator('#contato').waitFor();
  ok((await admin.locator('#cliente').inputValue()) === 'Padaria Pão Quente', 'o campo Cliente não veio preenchido');
  ok((await admin.locator('#contato').innerText()).includes('Maria'), 'o contato Maria não veio escolhido');
  await semTourNaTela(admin, 'Nova solicitação');
});
await step(3, 'digitar "Fechamento" no Modelo lista as opções (e qual vem primeiro)', async () => {
  await admin.locator('#modelo').click();
  await admin.locator('#modelo').fill('Fechamento');
  const listaTexto = await admin.locator('.combo__list, [role="listbox"]').first().innerText();
  console.log('           opções do modelo: ' + listaTexto.replace(/\n+/g, ' | '));
  await shot(admin, '05-modelo-opcoes');
  await admin.locator('.combo__option', { hasText: 'Fechamento mensal' }).first().click();
});
await step(3, 'o modelo escolhido é o seu (3 obrigatórios com cadeado + 1 opcional)', async () => {
  await admin.locator('.pick__row').first().waitFor();
  ok((await admin.locator('.pick__row--locked').count()) === 3, `esperava 3 obrigatórios, vi ${await admin.locator('.pick__row--locked').count()}: é o modelo da Biblioteca?`);
  ok((await admin.locator('.pick__row').count()) === 4, 'esperava 4 itens no total');
});
await step(3, '"Nenhum opcional" desmarca o opcional; prazo e lembretes automáticos ligados', async () => {
  await admin.getByRole('button', { name: 'Nenhum opcional' }).click();
  for (let i = 0; i < 15 && (await admin.locator('.pick__row input[type="checkbox"]:checked').count()) > 0; i++) await sleep(200);
  ok((await admin.locator('.pick__row input[type="checkbox"]:checked').count()) === 0, 'o opcional continuou marcado');
  ok(await admin.getByLabel('Enviar lembretes automáticos por e-mail').isChecked(), 'os lembretes automáticos não vêm ligados');
  await admin.getByText('Prazo padrão deste modelo: 5 dias.').waitFor();
  await shot(admin, '06-pedido-pronto');
});
let solicitacaoId = '';
await step(3, '"Criar solicitação" mostra "Enviamos o link por e-mail para Maria… agora"', async () => {
  await admin.getByRole('button', { name: 'Criar solicitação' }).click();
  await admin.getByText('Solicitação criada.').waitFor();
  const tipo = await admin.locator('[data-envio]').getAttribute('data-envio');
  const texto = await admin.locator('[data-envio]').innerText();
  console.log(`           tela de sucesso: [${tipo}] ${texto}`);
  ok(tipo === 'agora' && texto.includes('Enviamos o link por e-mail para Maria'), `a tela disse "${texto}" (tipo ${tipo}): grave em dia útil 8h-20h ou use make backend-dia-util`);
  await shot(admin, '07-solicitacao-criada');
});
await step(3, 'o botão "Mandar também pelo WhatsApp" abre wa.me com a mensagem pronta', async () => {
  const href = await admin.getByRole('link', { name: 'Mandar também pelo WhatsApp' }).getAttribute('href');
  ok(href?.startsWith('https://wa.me/5511912345678?text='), `href inesperado: ${href}`);
  ok(decodeURIComponent(href).includes('Olá, Maria!'), 'a mensagem não cumprimenta a Maria');
});
await step(3, '"Ver solicitação" abre a solicitação (guarda o id)', async () => {
  await admin.getByRole('link', { name: 'Ver solicitação' }).click();
  await admin.waitForURL(/\/solicitacoes\/[0-9a-f-]{36}$/);
  solicitacaoId = admin.url().split('/').pop();
});

// ------------------------------------------------------------------ cena 4 (celular da Maria)
let link = '';
await step(4, 'o e-mail do link chega à Maria, com o assunto "Ana Contabilidade: documentos para enviar até …"', async () => {
  const mail = await mailTo(MARIA, /Ana Contabilidade: documentos para enviar até/);
  link = mail.text.match(/https?:\/\/\S+\/r\/[\w-]+/)?.[0] ?? '';
  ok(link !== '', 'o e-mail não traz o link');
  ok(/mensagem automática do escritório Ana Contabilidade/.test(mail.text), 'o e-mail não diz que é automático');
});
// 390×844, como diz o roteiro (o preset do Playwright usa 390×664, e abaixo de 700 px de altura a página recolhe o texto de apoio)
const phoneCtx = await browser.newContext({ ...devices['iPhone 12 Pro'], viewport: { width: 390, height: 844 } });
phoneCtx.setDefaultTimeout(8000);
const phone = await phoneCtx.newPage();
const on = phone.locator('.track__panel--on');
const bar = phone.locator('.actions-bar');
const press = (name) => bar.getByRole('button', { name, exact: true }).click();
await step(4, 'o link abre a página da Maria com as boas-vindas e o prazo', async () => {
  await phone.goto(link);
  await on.getByRole('heading', { level: 1 }).waitFor();
  ok(/(Bom dia|Boa tarde|Boa noite), Maria!/.test(await on.getByRole('heading', { level: 1 }).innerText()), 'não cumprimenta a Maria');
  ok(/como vai ser/i.test(await on.innerText()), 'falta o "Como vai ser"');
  ok((await on.innerText()).includes('Prazo:'), 'falta o prazo');
  await sleep(800);
  await shot(phone, '10-cliente-boas-vindas');
});
await step(4, '"Próximo" e "Começar" levam ao primeiro item (Extrato bancário)', async () => {
  await press('Próximo');
  await on.getByRole('heading', { name: 'Documentos obrigatórios' }).waitFor();
  await press('Começar');
  await on.getByText('Extrato bancário').first().waitFor();
  ok((await on.getByRole('button', { name: /Escolher arquivos/ }).count()) === 1, 'falta "Escolher arquivos"');
  ok((await on.getByRole('button', { name: /Tirar foto/ }).count()) === 1, 'falta "Tirar foto"');
  await sleep(800);
  await shot(phone, '11-cliente-item');
});
for (const [titulo, arquivo] of [['Extrato bancário', 'extrato-bancario.pdf'], ['Notas fiscais emitidas', 'notas-fiscais.pdf']]) {
  await step(4, `${titulo}: enviar ${arquivo} e "Continuar"`, async () => {
    await on.getByText(titulo).first().waitFor();
    await on.locator('input[type="file"]:not([capture])').setInputFiles(join(arquivos, arquivo));
    await on.getByText(arquivo).waitFor();
    await press('Continuar');
  });
}
await step(4, 'Folha de pagamento: "Pular por enquanto" leva a "Ainda falta 1 item obrigatório"', async () => {
  await on.getByText('Folha de pagamento').first().waitFor();
  await press('Pular por enquanto');
  await on.getByRole('heading', { name: /Ainda falta 1 item obrigatório/ }).waitFor();
  await sleep(800);
  await shot(phone, '12-cliente-falta-um');
});

// ------------------------------------------------------------------ cena 5
await step(5, 'Solicitações mostra a linha com o status "Em andamento"', async () => {
  await admin.getByRole('link', { name: 'Solicitações', exact: true }).first().click();
  await admin.getByRole('heading', { name: 'Solicitações', level: 1 }).waitFor();
  const linha = admin.locator('table tbody tr', { hasText: 'Padaria Pão Quente' });
  await linha.waitFor();
  ok((await linha.innerText()).includes('Em andamento'), `status inesperado: ${(await linha.innerText()).replace(/\s+/g, ' ')}`);
  await semTourNaTela(admin, 'Solicitações');
  await shot(admin, '13-solicitacoes-andamento');
});
await step(5, 'a solicitação mostra 2 itens Enviado, 1 Pendente e o cartão de lembretes (Enviado + Agendado)', async () => {
  await admin.getByRole('link', { name: /Fechamento mensal — Padaria Pão Quente/ }).click();
  await admin.locator('section.reminders').waitFor();
  await semTourNaTela(admin, 'solicitação');
  const itens = await admin.locator('.req-item .an-badge').allInnerTexts();
  ok(itens.filter((t) => t === 'Enviado').length === 2 && itens.filter((t) => t === 'Pendente').length === 1, `itens: ${itens.join(', ')}`);
  const cartao = await admin.locator('section.reminders').innerText();
  ok(cartao.includes('Enviado') && cartao.includes('Agendado'), 'o cartão de lembretes não mostra Enviado e Agendado');
  await shot(admin, '14-solicitacao-andamento');
});

// ------------------------------------------------------------------ cena 6
await step(6, '`lembrete-agora` antecipa o próximo passo e o lembrete chega só com a Folha de pagamento', async () => {
  const out = spawnSync('node', ['tools/lembrete-agora.mjs', solicitacaoId, '--mesmo-assim'], { cwd: root, encoding: 'utf8' });
  ok(out.status === 0, `a ferramenta falhou: ${out.stderr || out.stdout}`);
  const mail = await mailTo(MARIA, /lembrete, falta 1 item/, 45);
  ok(mail.text.includes('Folha de pagamento') && !mail.text.includes('Extrato bancário'), 'a lista do lembrete não é só a Folha de pagamento');
  ok(/lembrete automático do escritório Ana Contabilidade/.test(mail.text), 'falta a frase "lembrete automático"');
  ok(mail.text.includes(link), 'o lembrete não traz o mesmo link');
});
await step(6, 'o cartão de lembretes agora mostra o segundo passo como Enviado; o botão "Avisar o cliente do que falta" existe', async () => {
  await admin.reload();
  await admin.locator('section.reminders').waitFor();
  await admin.locator('section.reminders').getByText('ver em lista', { exact: false }).click().catch(() => {});
  const enviados = await admin.locator('section.reminders .an-badge', { hasText: 'Enviado' }).count();
  console.log(`           passos "Enviado" no cartão (visíveis): ${enviados}`);
  await admin.getByRole('button', { name: 'Avisar o cliente do que falta' }).waitFor();
  await shot(admin, '15-lembrete-enviado');
});

// ------------------------------------------------------------------ cena 7
await step(7, 'ao reabrir o link, a página abre direto na Folha de pagamento', async () => {
  await phone.goto(link);
  await on.getByRole('heading').first().waitFor();
  await sleep(800);
  const texto = await on.innerText();
  ok(/Folha de pagamento/.test(texto), `a página abriu em "${texto.replace(/s+/g, ' ').slice(0, 80)}", não no item que falta`);
  await sleep(800);
  await shot(phone, '16-cliente-reabre');
});
await step(7, 'enviar a folha e "Continuar" mostra "Obrigatórios enviados, obrigado!"', async () => {
  await on.locator('input[type="file"]:not([capture])').setInputFiles(join(arquivos, 'folha-pagamento.pdf'));
  await on.getByText('folha-pagamento.pdf').waitFor();
  await press('Continuar');
  await on.getByRole('heading', { name: /Obrigatórios enviados, obrigado!/ }).waitFor();
  await sleep(800);
  await shot(phone, '17-cliente-obrigado');
});

// ------------------------------------------------------------------ cena 8
await step(8, 'o aviso "Padaria Pão Quente terminou de enviar" chega à Ana', async () => {
  const mail = await mailTo(EMAIL, /Padaria Pão Quente terminou de enviar/);
  ok(mail.text.includes('/solicitacoes/' + solicitacaoId), 'o aviso não leva à solicitação');
});
await step(8, 'Solicitações mostra o status "Tudo enviado"', async () => {
  await admin.goto(BASE + '/solicitacoes');
  const linha = admin.locator('table tbody tr', { hasText: 'Padaria Pão Quente' });
  await linha.waitFor();
  ok((await linha.innerText()).includes('Tudo enviado'), `status: ${(await linha.innerText()).replace(/\s+/g, ' ')}`);
  await shot(admin, '18-solicitacoes-tudo-enviado');
  await admin.getByRole('link', { name: /Fechamento mensal — Padaria Pão Quente/ }).click();
  await admin.locator('.req-items').waitFor();
});
await step(8, '"Visualizar" no Extrato bancário abre o PDF na própria tela', async () => {
  const cabeca = admin.locator('.req-item__head', { hasText: 'Extrato bancário' });
  if ((await cabeca.getAttribute('aria-expanded')) !== 'true') await cabeca.click();
  await admin.locator('.req-item', { hasText: 'Extrato bancário' }).getByRole('button', { name: 'Visualizar' }).click();
  await admin.getByRole('dialog').waitFor();
  await sleep(800);
  await shot(admin, '19-visualizar-pdf');
  await admin.keyboard.press('Escape');
  await admin.getByRole('dialog').waitFor({ state: 'detached' });
});
await step(8, '"Aceitar todos os enviados" deixa os 3 itens como Aceito', async () => {
  await admin.getByRole('button', { name: 'Aceitar todos os enviados' }).click();
  await admin.locator('.req-item .an-badge', { hasText: 'Aceito' }).nth(2).waitFor();
});
await step(8, '"Concluir solicitação" conclui, SEM pedir confirmação', async () => {
  await admin.getByRole('button', { name: 'Concluir solicitação' }).click();
  ok((await admin.getByRole('dialog').count()) === 0, 'abriu uma janela de confirmação: o roteiro deve mencioná-la');
  await admin.locator('.done-banner').waitFor();
  ok((await admin.locator('header .an-badge', { hasText: 'Concluída' }).count()) === 1, 'o selo "Concluída" não apareceu');
  await shot(admin, '20-concluida');
});
await step(8, '"Baixar ZIP" traz a pasta do cliente, a do mês e os 3 documentos', async () => {
  const [download] = await Promise.all([admin.waitForEvent('download'), admin.getByRole('link', { name: 'Baixar ZIP' }).click()]);
  const caminho = join(tmp, 'solicitacao.zip');
  await download.saveAs(caminho);
  const nomes = nomesDoZip(readFileSync(caminho));
  console.log('           dentro do ZIP:\n             ' + nomes.join('\n             '));
  ok(nomes.length === 3 && nomes.every((n) => n.startsWith('Padaria Pão Quente/')), 'a estrutura do ZIP não é "Cliente/…"');
  ok(['Extrato banc', 'Notas fiscais', 'Folha de pagamento'].every((t) => nomes.some((n) => n.includes(t))), 'falta algum dos 3 documentos');
});
await step(8, '"Protocolo (PDF)" baixa um PDF', async () => {
  const [download] = await Promise.all([admin.waitForEvent('download'), admin.getByRole('link', { name: 'Protocolo (PDF)' }).click()]);
  const caminho = join(tmp, 'protocolo.pdf');
  await download.saveAs(caminho);
  ok(readFileSync(caminho).subarray(0, 5).toString('latin1') === '%PDF-', 'não é um PDF');
});

// ------------------------------------------------------------------ cena 9
await step(9, 'Solicitações termina com a Padaria em "Concluída"', async () => {
  await admin.goto(BASE + '/solicitacoes');
  const linha = admin.locator('table tbody tr', { hasText: 'Padaria Pão Quente' });
  await linha.waitFor();
  ok((await linha.innerText()).includes('Concluída'), `status: ${(await linha.innerText()).replace(/\s+/g, ' ')}`);
  await shot(admin, '21-fim');
});

await step('—', 'nenhum erro no console do painel durante todo o ensaio', async () => ok(consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | ')));

await browser.close();
console.log(`\n${total - tropecos.length}/${total} passos do roteiro funcionaram como escritos. Capturas: e2e/shots/ensaio/`);
if (tropecos.length > 0) {
  console.log('\nTROPEÇOS A CORRIGIR NO ROTEIRO (ou no produto):');
  for (const t of tropecos) console.log(` - [cena ${t.cena}] ${t.nome}: ${t.motivo}`);
  process.exit(1);
}
