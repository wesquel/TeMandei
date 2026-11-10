/*
 * Gravação do teaser VERTICAL do TeMandei (para o grupo de contadores no WhatsApp). Três cenas, todas no celular (viewport 540x1170):
 *   A) o contador pede os documentos por um link  B) o cliente envia pelo celular  C) o contador recebe tudo, aceita e baixa o ZIP.
 * Só localhost e dados inventados (a conta de teste do vídeo). Saída: %TEMP%/temandei-teaser/<cena>.mp4 + teaser.json (com os sons de toque).
 *
 * Uso:  node e2e/gravar-teaser.mjs [A|B|C|tudo]      TEASER_EMAIL, TEASER_CLIENTE (um cliente do seed ainda sem solicitação)
 * Pré-requisitos: make up · make backend · make fronts · node e2e/gerar-arquivos-video.mjs (as contas e os PDFs do vídeo grande)
 */
import { chromium, devices } from 'playwright';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toqueInit } from './video-estilo/estilo.mjs';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PAINEL = 'http://localhost:4200';
const EMAIL = process.env.TEASER_EMAIL ?? 'ana.souza13@temandei.com.br';
const SENHA = 'Cafe-com-leite-2026';
const CLIENTE = process.env.TEASER_CLIENTE ?? 'Clínica Sorriso';
const VP = { width: 540, height: 1170 };
const TMP = process.env.TEASER_TMP ?? join(tmpdir(), 'temandei-teaser');
const arquivos = join(raiz, 'e2e', 'video-arquivos');
mkdirSync(TMP, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (c, m) => { if (!c) throw new Error(m); };
const TOURS = ['clientes-lista', 'cliente-novo', 'cliente-editar', 'solicitacao-nova', 'solicitacoes-lista', 'solicitacao', 'hoje'];

const INIT = (ids) => {
  try { localStorage.setItem('temandei-tema', 'light'); localStorage.setItem('theme', 'light'); for (const id of ids) localStorage.setItem('temandei.tour.' + id, '1'); } catch { /* sem armazenamento */ }
};
/** anota [tipo, hora] de cada toque/tecla no sessionStorage, como no gravador do vídeo grande */
const SOM_INIT = () => {
  const avisa = (t) => { try { const a = JSON.parse(sessionStorage.getItem('__sons') || '[]'); a.push([t, Date.now()]); sessionStorage.setItem('__sons', JSON.stringify(a)); } catch { /* sem armazenamento */ } };
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') avisa('toque'); }, true);
  addEventListener('keydown', (e) => { if (!e.repeat) avisa(e.key === ' ' ? 'espaco' : e.key === 'Enter' ? 'enter' : e.key.length === 1 ? 'tecla' : 'x'); }, true);
};

let navegador;
const opcoesCelular = (extra = {}) => ({ ...devices['iPhone 12 Pro'], viewport: VP, deviceScaleFactor: 1, colorScheme: 'light', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', ...extra });

async function novoContexto(extra = {}) {
  const ctx = await navegador.newContext(opcoesCelular(extra));
  ctx.setDefaultTimeout(25000);
  await ctx.addInitScript(INIT, TOURS);
  await ctx.addInitScript(toqueInit());
  await ctx.addInitScript(SOM_INIT);
  return ctx;
}

async function entrar() {
  const ctx = await novoContexto();
  const p = await ctx.newPage();
  await p.goto(PAINEL + '/entrar');
  await p.locator('#email').fill(EMAIL);
  await p.locator('#senha').fill(SENHA);
  await p.locator('button[type="submit"]').click();
  await p.waitForURL(/\/hoje/);
  const storage = join(TMP, 'sessao.json');
  await ctx.storageState({ path: storage });
  // id do cliente (uma lista de clientes tem o nome; procuramos o objeto pelo nome em qualquer lista da resposta)
  const r = await ctx.request.get(PAINEL + '/api/clientes?tamanho=100');
  const corpo = await r.json();
  const lista = Object.values(corpo).find((v) => Array.isArray(v) && v.some((x) => x && x.nome));
  const cliente = lista?.find((c) => c.nome === CLIENTE);
  ok(cliente, `o cliente "${CLIENTE}" não existe na conta ${EMAIL} (TEASER_CLIENTE=...)`);
  await ctx.close();
  return { storage, clienteId: cliente.id };
}

/** Grava uma cena: `setup` leva ao estado inicial (cortado do vídeo), `fazer(c)` executa as ações. Devolve o que `fazer` devolver. */
async function cena(nome, { storage = null, setup, fazer, pos = 0.6 }) {
  const dir = join(TMP, 'raw', nome + '-' + Date.now());
  mkdirSync(dir, { recursive: true });
  const ctx = await novoContexto({ recordVideo: { dir, size: VP }, ...(storage ? { storageState: storage } : {}) });
  const page = await ctx.newPage();
  const t0 = Date.now();
  await setup(page, ctx);
  const Z0 = Date.now();
  const c = { page, ctx, espera: (s) => page.waitForTimeout(s * 1000), agora: () => (Date.now() - Z0) / 1000 };
  const resultado = await fazer(c);
  await page.waitForTimeout(pos * 1000);
  const total = (Date.now() - Z0) / 1000;
  const sons = (await page.evaluate(() => JSON.parse(sessionStorage.getItem('__sons') || '[]')).catch(() => []))
    .map(([tipo, t]) => ({ tipo, t: +((t - Z0) / 1000 - 0.1).toFixed(3) })).filter((e) => e.t >= 0 && ['toque', 'tecla', 'espaco', 'enter'].includes(e.tipo));
  const video = page.video();
  await ctx.close();
  const bruto = await video.path();
  const mp4 = join(TMP, nome + '.mp4');
  const corte = ((Z0 - t0) / 1000 + 0.1).toFixed(2);
  for (let i = 1; i <= 5; i++) {
    const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', corte, '-t', (total + 0.1).toFixed(2), '-threads', '2', '-i', bruto, '-c:v', 'libx264', '-threads', '2', '-crf', '12', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-an', mp4], { stdio: 'inherit' });
    if (r.status === 0) break;
    if (i === 5) throw new Error('ffmpeg falhou no corte da cena ' + nome);
    await sleep(8000);
  }
  console.log(`   cena ${nome}: ${total.toFixed(1)} s, ${sons.length} toques`);
  return { nome, mp4, dur: +total.toFixed(2), sons, resultado };
}

const toque = async (alvo) => { await alvo.scrollIntoViewIfNeeded(); await alvo.page().waitForTimeout(260); await alvo.tap(); };

// ------------------------------------------------------------------ A) o contador pede os documentos por um link
async function cenaA({ storage, clienteId }) {
  return cena('A', {
    storage,
    async setup(page) {
      await page.goto(`${PAINEL}/clientes/${clienteId}`);
      await page.getByRole('heading', { name: CLIENTE, level: 1 }).waitFor();
      await page.waitForTimeout(500);
    },
    async fazer(c) {
      const { page } = c;
      await c.espera(1.2);
      await toque(page.locator('#nova-solicitacao'));
      await page.locator('#contato').waitFor();
      await c.espera(0.9);
      const modelo = page.locator('#modelo');
      await toque(modelo);
      await modelo.pressSequentially('Fecham', { delay: 70 });
      const opcao = page.locator('.combo__option', { hasText: 'Fechamento mensal' }).first();
      await opcao.waitFor();
      await c.espera(0.5);
      await toque(opcao);
      await page.locator('.pick__row').first().waitFor();
      await c.espera(1.4);
      await toque(page.getByRole('button', { name: 'Criar solicitação' }));
      await page.getByText('Solicitação criada.').waitFor();
      const link = (await page.locator('.copy-box code').innerText()).trim();
      await c.espera(1.8);
      return { link };
    },
  });
}

// ------------------------------------------------------------------ B) o cliente envia pelo celular
/** o e-mail mostra o endereço público (https://temandei.com.br/r/...); o navegador abre o mesmo token na página local */
const paraLocal = (link) => link.replace(/^https?:\/\/[^/]+/, 'http://localhost:4201');

async function enviarArquivo(page, on, nome) {
  const escolher = on.getByRole('button', { name: /Escolher arquivos/ });
  try {
    const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }), toque(escolher)]);
    await fc.setFiles(join(arquivos, nome));
  } catch {
    await on.locator('input[type="file"]:not([capture])').setInputFiles(join(arquivos, nome));
  }
  await on.getByText(nome).first().waitFor();
}

async function cenaB(link) {
  return cena('B', {
    async setup(page) {
      await page.goto(paraLocal(link));
      await page.locator('.track__panel--on').getByRole('heading', { level: 1 }).waitFor();
      await page.waitForTimeout(700);
    },
    async fazer(c) {
      const { page } = c;
      const on = page.locator('.track__panel--on');
      const barra = page.locator('.actions-bar');
      const botao = (n) => barra.getByRole('button', { name: n, exact: true });
      await c.espera(1.7);
      await toque(botao('Próximo'));
      await on.getByRole('heading', { name: 'Documentos obrigatórios' }).waitFor();
      await c.espera(1.0);
      await toque(botao('Começar'));
      await on.getByText('Extrato bancário').first().waitFor();
      await c.espera(1.1);
      await enviarArquivo(page, on, 'extrato-bancario.pdf');
      await c.espera(1.7);
    },
  });
}

/** fora de câmera: o cliente manda o que falta (notas e folha) para a solicitação aparecer como "Tudo enviado" */
async function completarPeloCliente(link) {
  const ctx = await novoContexto();
  const page = await ctx.newPage();
  await page.goto(paraLocal(link));
  const on = page.locator('.track__panel--on');
  const barra = page.locator('.actions-bar');
  const botao = (n) => barra.getByRole('button', { name: n, exact: true });
  const arquivosPorItem = [[/Extrato/, 'extrato-bancario.pdf'], [/Notas fiscais/, 'notas-fiscais.pdf'], [/Folha de pagamento/, 'folha-pagamento.pdf']];
  for (let i = 0; i < 24; i++) {
    await page.waitForTimeout(600);
    const texto = await on.innerText();
    if (/Obrigatórios enviados, obrigado!|Tudo o que é obrigatório foi enviado/.test(texto)) { await ctx.close(); return; }
    if (await botao('Próximo').count()) { await botao('Próximo').tap(); continue; }
    if (await botao('Começar').count()) { await botao('Começar').tap(); continue; }
    const par = arquivosPorItem.find(([re]) => re.test(texto));
    if (par && (await on.getByRole('button', { name: /Escolher arquivos/ }).count()) && !(await on.getByText(par[1]).count())) { await enviarArquivo(page, on, par[1]); continue; }
    if (await botao('Continuar').count()) { await botao('Continuar').tap(); continue; }
  }
  await page.screenshot({ path: join(TMP, 'erro-completar.png') });
  throw new Error('não consegui completar os envios do cliente (veja erro-completar.png)');
}

// ------------------------------------------------------------------ C) o contador recebe tudo, aceita e baixa o ZIP
async function cenaC({ storage }) {
  return cena('C', {
    storage,
    async setup(page) {
      await page.goto(PAINEL + '/solicitacoes');
      await page.locator('table tbody tr, .req-card, a', { hasText: CLIENTE }).first().waitFor();
      await page.waitForTimeout(600);
    },
    async fazer(c) {
      const { page } = c;
      await c.espera(1.6);
      await toque(page.getByRole('link', { name: new RegExp('Fechamento mensal — ' + CLIENTE) }).first());
      await page.locator('.req-items').waitFor();
      await c.espera(1.5);
      await toque(page.getByRole('button', { name: 'Aceitar todos os enviados' }));
      await page.locator('.req-item .an-badge', { hasText: 'Aceito' }).nth(2).waitFor();
      await c.espera(0.9);
      await toque(page.getByRole('button', { name: 'Concluir solicitação' }));
      await page.locator('.done-banner').waitFor();
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
      await c.espera(1.4);
      const zip = page.getByRole('link', { name: 'Baixar ZIP' });
      await zip.scrollIntoViewIfNeeded();
      await c.espera(0.9);
      await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), zip.tap()]);
      await c.espera(1.4);
    },
  });
}

async function main() {
  const quais = (process.argv[2] ?? 'tudo').toUpperCase();
  navegador = await chromium.launch({ channel: 'chromium' });
  const { storage, clienteId } = await entrar();
  const saida = {};
  try {
    saida.A = await cenaA({ storage, clienteId });
    if (quais !== 'A') {
      const link = saida.A.resultado.link;
      ok(link, 'a cena A não devolveu o link');
      console.log('   link do cliente: ' + link);
      saida.B = await cenaB(link);
      await completarPeloCliente(link);
      saida.C = await cenaC({ storage });
    }
    for (const c of Object.values(saida)) c.resultado = c.resultado && c.resultado.link ? { link: c.resultado.link } : undefined;
    writeFileSync(join(TMP, 'teaser.json'), JSON.stringify(saida, null, 1));
  } finally { await navegador.close(); }
  console.log('Cenas em ' + TMP);
}
main().catch((e) => { console.error('\nFALHOU:', e.stack ?? e); process.exit(1); });
