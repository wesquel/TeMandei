/*
 * Gravação do vídeo de tutorial do TeMandei (docs/prompt-gravacao-video.md). Percorre as 10 cenas no navegador, um clipe por trecho de imagem,
 * casando cada ação com o instante em que a frase correspondente é falada (a duração de cada frase vem de narracao-video.mjs).
 *
 * Pré-requisitos: make up · backend (make backend-dia-util fora de dia útil) com TEMANDEI_SIGNUP_REQUIRE_FOUNDER_CODE=false · make fronts ·
 *                 node e2e/gerar-arquivos-video.mjs · node e2e/narracao-video.mjs (gera as vozes e as durações).
 * Uso:   VIDEO_EMAIL=video@temandei.local node e2e/gravar-video.mjs
 *        RAPIDO=1 ...   ensaio sem esperar a fala (não serve para gravar; serve para achar seletor quebrado)
 *
 * Saída: %TEMP%/temandei-video/clipes/<id>.mp4 + <id>.zooms.json + clipes.json (lido por montar-video.mjs).
 */
import { chromium, devices } from 'playwright';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cursorInit, toqueInit, FONTES } from './video-estilo/estilo.mjs';
import { CLIPES, TRABALHO, lerDuracoes } from './narracao-video.mjs';
import { paginaProtocolo } from './gravar-video-aux.mjs';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PAINEL = 'http://localhost:4200';
const MAILPIT = 'http://localhost:8025';
const EMAIL = process.env.VIDEO_EMAIL ?? 'video@temandei.local';
const SENHA = 'Cafe-com-leite-2026';
const MARIA = 'maria@paoquente.com.br';
const RAPIDO = process.env.RAPIDO === '1';
const arquivos = join(raiz, 'e2e', 'video-arquivos');
export const TMPV = process.env.VIDEO_TMP ?? join(tmpdir(), 'temandei-video');
const CLIPS = join(TMPV, 'clipes');
mkdirSync(CLIPS, { recursive: true });

const RE_LINK = /https?:\/\/\S+\/r\/[\w-]+/;
const GAP = 0.22;          // pausa entre frases (a montagem usa o mesmo valor)
const FIM_FOLGA = 0.65;    // sobra depois da última frase: 0,4 s de transição + folga
const LEAD_PAINEL = 0.4, LEAD_CELULAR = 1.2; // celular: a mão entra subindo no 1º segundo
const ESCALA_PAINEL = 1.25;  // gravação 1536x864 → coordenadas de 1920x1080 que o kit espera nos zooms
const TOURS = ['clientes-lista', 'cliente-novo', 'cliente-editar', 'solicitacao-nova', 'solicitacoes-lista', 'solicitacao', 'hoje'];

const dur = lerDuracoes();
/**
 * Durações das frases para as quais os deslocamentos de c.cue(i, desloc) foram calibrados (a primeira voz, sintética). Com outra voz,
 * o deslocamento dentro da frase é escalado pela razão entre a duração nova e a de referência, para a ação cair no mesmo ponto da fala.
 */
const arqRef = join(TRABALHO, 'duracoes-referencia.json');
const durRef = existsSync(arqRef) ? JSON.parse(readFileSync(arqRef, 'utf8')) : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const avisos = [];
const aviso = (clipe, msg) => { avisos.push(`[${clipe}] ${msg}`); console.log(`   AVISO [${clipe}] ${msg}`); };
const ok = (c, m) => { if (!c) throw new Error(m); };

// ------------------------------------------------------------------ utilidades de e-mail e ZIP
async function mailTo(address, assunto, tries = 40) {
  for (let i = 0; i < tries; i++) {
    const r = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent('to:' + address)}`)).json();
    const m = (r.messages ?? []).find((x) => assunto.test(x.Subject));
    if (m) return { subject: m.Subject, id: m.ID, text: (await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json()).Text };
    await sleep(2000);
  }
  throw new Error(`o e-mail ${assunto} não chegou a ${address}`);
}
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

// ------------------------------------------------------------------ gestos (mouse visível, ritmo humano)
async function caixa(alvos) {
  let u = null;
  for (const alvo of [].concat(alvos)) {
    const n = await alvo.count();
    for (let i = 0; i < n; i++) {
      const b = await alvo.nth(i).boundingBox();
      if (!b) continue;
      u = u ? { x0: Math.min(u.x0, b.x), y0: Math.min(u.y0, b.y), x1: Math.max(u.x1, b.x + b.width), y1: Math.max(u.y1, b.y + b.height) }
        : { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height };
    }
  }
  return u && { x: u.x0, y: u.y0, w: u.x1 - u.x0, h: u.y1 - u.y0 };
}
async function ir(page, alvo, { px = 0.5, py = 0.5, passos = 25 } = {}) {
  const b = await alvo.boundingBox();
  ok(b, 'o elemento não tem caixa na tela');
  await page.mouse.move(b.x + b.width * px, b.y + b.height * py, { steps: RAPIDO ? 2 : passos });
  if (!RAPIDO) await page.waitForTimeout(300);
}
/** se o elemento está fora da tela, rola suavemente até ele (estilo "rolagem contínua") */
async function mostrar(page, alvo) {
  const b = await alvo.boundingBox();
  const h = page.viewportSize().height;
  if (b && b.y > 70 && b.y + b.height < h - 40) return;
  await alvo.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  await page.waitForTimeout(RAPIDO ? 800 : 1000);
}
/** Mailpit só mostra o texto do e-mail: envolve a primeira ocorrência de `re` num marca-texto e devolve a caixa dela */
async function marcar(page, re) {
  const r = await page.evaluate(({ src, flags }) => {
    const re = new RegExp(src, flags);
    const w = document.createTreeWalker(document.querySelector('#message-view'), NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      if (n.parentElement.closest('table.messageHeaders')) continue;
      const m = re.exec(n.nodeValue);
      if (!m) continue;
      const rg = document.createRange(); rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length);
      const mk = document.createElement('mark');
      mk.style.cssText = 'background:rgba(255,214,102,.75);color:inherit;padding:2px 4px;border-radius:4px';
      rg.surroundContents(mk);
      const b = mk.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    }
    return null;
  }, { src: re.source, flags: re.flags });
  ok(r, 'texto não encontrado no e-mail: ' + re);
  return r;
}
async function clicar(page, alvo, opts) {
  await mostrar(page, alvo);
  await ir(page, alvo, opts);
  await page.mouse.down();
  await page.waitForTimeout(RAPIDO ? 1 : 90);
  await page.mouse.up();
}
async function digitar(alvo, texto, atraso = 62) { await alvo.pressSequentially(texto, { delay: RAPIDO ? 1 : atraso }); }
async function rolar(page, dy, passos = 14) {
  for (let i = 0; i < passos; i++) { await page.mouse.wheel(0, dy / passos); await page.waitForTimeout(RAPIDO ? 1 : 40); }
}
async function toque(alvo) {
  await alvo.scrollIntoViewIfNeeded();
  if (!RAPIDO) await alvo.page().waitForTimeout(250);
  await alvo.tap();
}

// ------------------------------------------------------------------ contexto e clipe
const INIT = (ids) => {
  try {
    localStorage.setItem('temandei-tema', 'light'); localStorage.setItem('theme', 'light');
    for (const id of ids) localStorage.setItem('temandei.tour.' + id, '1');
  } catch { /* sem armazenamento (file://) */ }
};

/**
 * Roda em toda página: avisa o Node (window.__som) a cada clique, toque e tecla, para a montagem pôr o barulho certo na hora certa.
 * Os eventos são os de verdade (o Playwright dispara entrada real), os mesmos que desenham o anel do clique no vídeo.
 */
const SOM_INIT = () => {
  // a página anota [tipo, Date.now()] no sessionStorage (sobrevive às navegações); o gravador lê no fim da cena
  const avisa = (t) => {
    try { const a = JSON.parse(sessionStorage.getItem('__sons') || '[]'); a.push([t, Date.now()]); sessionStorage.setItem('__sons', JSON.stringify(a)); } catch { /* sem armazenamento */ }
  };
  addEventListener('mousedown', () => avisa('down'), true);
  addEventListener('mouseup', () => avisa('up'), true);
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') avisa('toque'); }, true);
  addEventListener('keydown', (e) => { if (!e.repeat) avisa(e.key === ' ' ? 'espaco' : e.key === 'Enter' ? 'enter' : e.key.length === 1 ? 'tecla' : 'x'); }, true);
};

let navegador;
async function abrir(id, { celular = false, storage = null } = {}) {
  const vp = celular ? { width: 390, height: 844 } : { width: 1536, height: 864 };
  const dir = join(TMPV, 'raw', id + '-' + Date.now());
  mkdirSync(dir, { recursive: true });
  const opcoes = { ...(celular ? devices['iPhone 12 Pro'] : {}), viewport: vp, recordVideo: { dir, size: vp }, colorScheme: 'light', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' };
  if (storage) opcoes.storageState = storage;
  const ctx = await navegador.newContext(opcoes);
  ctx.setDefaultTimeout(25000); // a máquina tem pouca RAM: o painel às vezes demora para abrir
  await ctx.addInitScript(INIT, TOURS);
  await ctx.addInitScript(celular ? toqueInit() : cursorInit());
  await ctx.addInitScript(SOM_INIT);
  return { ctx, dir, vp };
}

const meta = {};
/**
 * Grava um clipe. `setup(page, ctx)` leva a página ao estado inicial (o que acontece antes do "pronto" é cortado do vídeo);
 * `fazer(c)` executa as ações: c.cue(i, desloc) espera o início da frase i; c.zoom(alvos, seg) marca um zoom da "câmera".
 */
async function clipe(id, { celular = false, storage = null, setup, fazer, min = 0, folga = 0, pausas = {} }) {
  const frases = dur[id];
  ok(frases, `sem duração de voz para ${id}`);
  const lead = celular ? LEAD_CELULAR : LEAD_PAINEL;
  // pausas: {índice da frase: segundos a mais ANTES dela}, para as cenas em que a ação leva mais tempo que a fala
  const t = []; let x = lead;
  frases.forEach((v, i) => { x += pausas[i] ?? 0; t.push(x); x += v + GAP; });
  const fim = x - GAP;
  const minLen = Math.max(min, fim + FIM_FOLGA + folga);
  console.log(`>> ${id}  (${celular ? 'celular' : 'painel'}, fala ${fim.toFixed(1)} s, clipe ≥ ${minLen.toFixed(1)} s)`);

  const { ctx, dir } = await abrir(id, { celular, storage });
  const page = await ctx.newPage();
  const lerSons = async () => { try { return await page.evaluate(() => JSON.parse(sessionStorage.getItem('__sons') || '[]')); } catch { return []; } };
  const guardados = [];
  const t0 = Date.now();
  await setup(page, ctx);
  const tPronto = (Date.now() - t0) / 1000;
  const Z0 = Date.now();
  let desloc = 0;
  const zooms = [];
  const agora = () => (Date.now() - Z0) / 1000 - desloc;
  const ate = async (s) => { const w = s - agora(); if (!RAPIDO && w > 0) await page.waitForTimeout(w * 1000); };
  const esc = celular ? 1 : ESCALA_PAINEL;
  const razao = (i) => (durRef?.[id]?.[i] ? frases[i] / durRef[id][i] : 1);
  const atrasos = [];
  const c = {
    page, ctx, t, agora, ate, fim, minLen,
    /** guarda os sons já anotados na página (chame antes de abrir uma página de outra origem, como um arquivo local) */
    guardarSons: async () => { guardados.push(...(await lerSons())); },
    /** espera o instante `desloc` s depois do início da frase i (o deslocamento é proporcional ao tamanho da frase) */
    cue: async (i, off = 0) => {
      const alvo = t[i] + off * razao(i);
      const atraso = agora() - alvo;
      if (!RAPIDO && atraso > 0.4) { atrasos.push(`frase ${i + 1}+${(off * razao(i)).toFixed(1)}s: ${atraso.toFixed(1)} s atrasada`); console.log(`   ATRASO [${id}] ${atrasos.at(-1)}`); }
      await ate(alvo);
    },
    /** como cue, mas `seg` é absoluto (não escalado pelo tamanho da frase) */
    cueAbs: async (i, seg = 0) => {
      const atraso = agora() - (t[i] + seg);
      if (!RAPIDO && atraso > 0.4) { atrasos.push(`frase ${i + 1}+${seg.toFixed(1)}s: ${atraso.toFixed(1)} s atrasada`); console.log(`   ATRASO [${id}] ${atrasos.at(-1)}`); }
      await ate(t[i] + seg);
    },
    ajusta: (d) => { desloc += d; },
    /** Zoom da câmera: alvos = locator, lista de locators (usa a união das caixas) ou {x,y,w,h}. Espera `seg` s por padrão. */
    async zoom(alvos, seg = 2.5, { folga = 36, esperar = true } = {}) {
      const b = alvos.x !== undefined && !alvos.boundingBox ? alvos : await caixa(alvos);
      if (!b) { aviso(id, 'zoom sem elemento visível'); return; }
      const de = (Date.now() - Z0) / 1000;
      zooms.push({ de: +(de + 0.1).toFixed(2), ate: +(de + seg).toFixed(2), x: Math.round((b.x - folga) * esc), y: Math.round((b.y - folga) * esc), w: Math.round((b.w + 2 * folga) * esc), h: Math.round((b.h + 2 * folga) * esc) });
      if (esperar && !RAPIDO) await page.waitForTimeout(seg * 1000);
    },
    /** gesto decorativo: se falhar, só avisa (não derruba a gravação) */
    async seguro(nome, fn) { try { await fn(); } catch (e) { aviso(id, `${nome}: ${String(e.message).split('\n')[0]}`); } },
  };
  await fazer(c);
  await ate(minLen);
  const eventos = [...guardados, ...(await lerSons())].map(([tipo, t]) => ({ tipo, t }));
  const total = agora();
  const totalBruto = (Date.now() - Z0) / 1000; // sem o desconto da emenda do WhatsApp
  const video = page.video();
  await ctx.close();
  const principal = await video.path();
  // uma única página gravada: corta o que veio antes do "pronto" (página carregando)
  const mp4 = join(CLIPS, id + '.mp4');
  // com pouca RAM livre o ffmpeg às vezes falha ("malloc failed"): repete algumas vezes antes de desistir
  let r;
  for (let tentativa = 1; tentativa <= 5; tentativa++) {
    r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', (tPronto + 0.1).toFixed(2), '-t', (totalBruto + 0.1).toFixed(2), '-threads', '2', '-i', principal, '-c:v', 'libx264', '-threads', '2', '-crf', '10', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-an', mp4], { stdio: 'inherit' });
    if (r.status === 0) break;
    console.log(`   (ffmpeg do clipe ${id}: tentativa ${tentativa} falhou, repetindo em 8 s)`);
    await sleep(8000);
  }
  ok(r.status === 0, 'ffmpeg falhou ao cortar o clipe ' + id);
  writeFileSync(join(CLIPS, id + '.zooms.json'), JSON.stringify(zooms, null, 1));
  // sons de interface: tempo no clipe cortado (o corte começa 0,1 s depois do "pronto"); só o que tem barulho
  const sons = eventos.filter((e) => ['down', 'up', 'toque', 'tecla', 'espaco', 'enter'].includes(e.tipo))
    .map((e) => ({ tipo: e.tipo, t: +((e.t - Z0) / 1000 - 0.1).toFixed(3) })).filter((e) => e.t >= 0);
  meta[id] = { id, tipo: celular ? 'celular' : 'painel', mp4, zooms: join(CLIPS, id + '.zooms.json'), lead, t, fim, minLen, total: +total.toFixed(2), frases: frases.length, sons };
  return c;
}

// ------------------------------------------------------------------ preparação
async function preparar() {
  console.log('Preparando: conta do vídeo, Mailpit e sessão do painel…');
  // o seed é idempotente; com pouca RAM o `docker compose` às vezes nem abre: repete
  for (let tentativa = 1; ; tentativa++) {
    try { execFileSync('node', ['e2e/seed-video.mjs'], { cwd: raiz, env: { ...process.env, VIDEO_EMAIL: EMAIL }, stdio: 'inherit' }); break; } catch (e) {
      if (tentativa >= 5) throw e;
      console.log(`   (seed: tentativa ${tentativa} falhou, repetindo em 10 s)`);
      await sleep(10000);
    }
  }
  for (const f of ['extrato-bancario.pdf', 'notas-fiscais.pdf', 'folha-pagamento.pdf']) ok(existsSync(join(arquivos, f)), `falta ${f}: rode node e2e/gerar-arquivos-video.mjs`);
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
  const ctx = await navegador.newContext({ viewport: { width: 1536, height: 864 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  const p = await ctx.newPage();
  await p.goto(PAINEL + '/entrar');
  await p.locator('#email').fill(EMAIL);
  await p.locator('#senha').fill(SENHA);
  await p.locator('button[type="submit"]').click();
  await p.waitForURL(/\/hoje/);
  const storage = join(TMPV, 'sessao-painel.json');
  await ctx.storageState({ path: storage });
  await ctx.close();
  // a conta tem de estar limpa (sem a Padaria)
  const ctx2 = await navegador.newContext({ storageState: storage, viewport: { width: 1536, height: 864 } });
  const p2 = await ctx2.newPage();
  await p2.goto(PAINEL + '/clientes');
  await p2.locator('table tbody tr').first().waitFor();
  ok((await p2.locator('table tbody tr', { hasText: 'Padaria' }).count()) === 0, `a conta ${EMAIL} já tem a Padaria: use outra (VIDEO_EMAIL=video2@temandei.local)`);
  ok((await p2.locator('table tbody tr').count()) === 7, 'esperava 7 clientes na lista');
  await ctx2.close();
  return storage;
}

// ------------------------------------------------------------------ cenas
const S = {};
async function main() {
  navegador = await chromium.launch({ channel: 'chromium' });
  const storage = await preparar();
  const entrarEm = (caminho, espera) => async (page) => { await page.goto(PAINEL + caminho); await espera(page); };

  // ---------------------------------------------------------------- cena 0 · abertura
  await clipe('c0', {
    storage,
    setup: entrarEm('/hoje', (p) => p.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Ana/ }).waitFor()),
    async fazer(c) {
      const { page } = c;
      await page.mouse.move(900, 500);
      await c.cue(0, 0.6);
      await c.seguro('menu', async () => { await ir(page, page.getByRole('link', { name: 'Clientes', exact: true }).first(), { passos: 40 }); });
      await c.cue(0, 5.5);
      await c.seguro('menu2', async () => { await ir(page, page.getByRole('link', { name: 'Solicitações', exact: true }).first(), { passos: 30 }); });
      await c.cue(1, 1);
      await c.seguro('centro', async () => { await page.mouse.move(900, 380, { steps: RAPIDO ? 2 : 50 }); });
    },
  });

  // ---------------------------------------------------------------- cena 1 · cadastrar o cliente
  await clipe('c1', {
    storage,
    setup: entrarEm('/hoje', (p) => p.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Ana/ }).waitFor()),
    async fazer(c) {
      const { page } = c;
      await page.mouse.move(800, 500);
      await c.cue(0, 0.3);
      await clicar(page, page.getByRole('link', { name: 'Clientes', exact: true }).first(), { passos: 35 });
      await page.locator('table tbody tr').first().waitFor();
      await c.cue(1, 0.2);
      await c.seguro('linhas', async () => {
        const linhas = page.locator('table tbody tr');
        await ir(page, linhas.nth(1), { passos: 30 });
        await page.waitForTimeout(RAPIDO ? 1 : 700);
        await ir(page, linhas.nth(4), { passos: 40 });
      });
      await c.cue(2, 0.2);
      const novo = page.getByRole('link', { name: 'Novo cliente' });
      await ir(page, novo, { passos: 40 });
      await c.zoom(novo, 1.2);
      await c.cueAbs(2, 1.5);
      await clicar(page, novo, { passos: 4 });
      await page.getByLabel('Nome do cliente').waitFor();
      await c.cue(3, 0.3);
      const nome = page.getByLabel('Nome do cliente');
      await clicar(page, nome, { passos: 30 });
      await digitar(nome, 'Padaria Pão Quente');
      await c.cue(3, 3.6);
      const tag = page.getByLabel('Etiquetas');
      await clicar(page, tag, { passos: 25 });
      await digitar(tag, 'Simples');
      await tag.press('Enter');
      // o menu de etiquetas existentes fica aberto sobre os campos de baixo: fecha, senão o clique no contato escolheria "Varejo"
      await tag.press('Escape');
      if ((await tag.getAttribute('aria-expanded')) === 'true') { await page.mouse.click(1300, 520); await page.waitForTimeout(300); }
      ok((await page.locator('.chip').count()) === 1, 'esperava só a etiqueta Simples');
      await c.cue(4, 0.4);
      await c.seguro('chip', async () => { await ir(page, page.locator('.chip', { hasText: 'Simples' }), { passos: 25 }); });
      await c.cue(5, 0.2);
      await c.seguro('zoom contato', async () => {
        const alvos = [page.getByText('Primeiro contato').first(), page.getByLabel('Telefone (WhatsApp)')];
        await ir(page, page.getByLabel('Nome do contato'), { passos: 30 });
        await c.zoom(alvos, 3.8);
      });
      await c.cue(6, 0);
      const contato = page.getByLabel('Nome do contato');
      await clicar(page, contato, { passos: 20 });
      await digitar(contato, 'Maria', 55);
      const mail = page.getByLabel('E-mail');
      await clicar(page, mail, { passos: 18 });
      await digitar(mail, 'maria@paoquente.com.br', 42);
      const tel = page.getByLabel('Telefone (WhatsApp)');
      await clicar(page, tel, { passos: 18 });
      await digitar(tel, '(11) 91234-5678', 50);
      await c.cue(7, 0.3);
      await c.seguro('zoom mail+tel', async () => { await c.zoom([mail, tel], 4.4); });
      await c.cue(8, 0.2);
      const criar = page.getByRole('button', { name: 'Criar cliente' });
      await ir(page, criar, { passos: 40 });
      await c.cue(8, 1.5);
      await clicar(page, criar, { passos: 3 });
      await page.waitForURL(/\/clientes\/[0-9a-f-]{36}$/);
      await page.getByRole('heading', { name: 'Padaria Pão Quente', level: 1 }).waitFor();
      await page.getByText('Cliente criado com o contato.').waitFor();
      await c.cue(9, 0.2);
      await c.seguro('ficha', async () => { await ir(page, page.getByText('Cliente criado com o contato.'), { passos: 30 }); });
    },
  });

  // ---------------------------------------------------------------- cena 2 · da lista ao pedido
  await clipe('c2', {
    storage, min: 0,
    async setup(page) {
      await page.goto(PAINEL + '/clientes');
      await page.locator('table tbody tr', { hasText: 'Padaria Pão Quente' }).waitFor();
      await page.getByRole('link', { name: 'Padaria Pão Quente' }).click();
      await page.getByRole('heading', { name: 'Padaria Pão Quente', level: 1 }).waitFor();
      await page.waitForTimeout(600);
    },
    async fazer(c) {
      const { page } = c;
      await page.mouse.move(900, 450);
      await c.cue(0, 0);
      await clicar(page, page.getByRole('link', { name: 'Voltar para clientes' }), { passos: 20 });
      await page.getByRole('heading', { name: 'Clientes', level: 1 }).waitFor();
      const linha = page.locator('table tbody tr', { hasText: 'Padaria Pão Quente' });
      await linha.waitFor();
      ok((await page.locator('table tbody tr').count()) === 8, 'a lista deveria ter 8 clientes');
      const nomeLink = page.getByRole('link', { name: 'Padaria Pão Quente' });
      await ir(page, nomeLink, { px: 0.3, passos: 40 });
      await c.cue(1, 0.5);
      await clicar(page, nomeLink, { px: 0.3, passos: 3 });
      await page.getByRole('heading', { name: 'Padaria Pão Quente', level: 1 }).waitFor();
      await c.cue(2, 0.4);
      await c.seguro('ficha', async () => {
        await ir(page, page.getByRole('heading', { name: 'Padaria Pão Quente', level: 1 }), { passos: 30 });
        await c.cue(2, 2.2);
        await ir(page, page.getByText('Maria').first(), { passos: 35 });
      });
      await c.cue(3, 0.3);
      const nova = page.getByRole('link', { name: 'Nova solicitação' });
      await ir(page, nova, { passos: 40 });
      await c.cue(3, 3.9);
      await clicar(page, nova, { passos: 3 });
      await page.waitForURL(/\/solicitacoes\/nova/);
      S.novaUrl = page.url();
      await page.locator('#contato').waitFor();
    },
  });

  // ---------------------------------------------------------------- cena 3 · criar o pedido e enviar o link
  await clipe('c3', {
    storage,
    async setup(page) { await page.goto(S.novaUrl); await page.locator('#contato').waitFor(); await page.waitForTimeout(500); },
    async fazer(c) {
      const { page, ctx } = c;
      await page.mouse.move(900, 600);
      ok((await page.locator('#cliente').inputValue()) === 'Padaria Pão Quente', 'o campo Cliente não veio preenchido');
      ok((await page.locator('#contato').innerText()).includes('Maria'), 'o contato Maria não veio escolhido');
      await c.cue(0, 0.2);
      await c.seguro('cliente', async () => { await ir(page, page.locator('#cliente'), { passos: 35 }); await c.cue(0, 1.7); await ir(page, page.locator('#contato'), { passos: 30 }); });
      await c.cue(1, 0.2);
      const modelo = page.locator('#modelo');
      await clicar(page, modelo, { passos: 35 });
      await digitar(modelo, 'Fechamento', 70);
      await page.locator('.combo__option', { hasText: 'Fechamento mensal' }).first().waitFor();
      await c.seguro('zoom opções', async () => { await c.zoom(page.locator('.combo__option'), 1.3); });
      await c.cue(2, 0.1);
      const primeira = page.locator('.combo__option', { hasText: 'Fechamento mensal' }).first();
      await ir(page, primeira, { passos: 20 });
      await clicar(page, primeira, { passos: 2 });
      await page.locator('.pick__row').first().waitFor();
      ok((await page.locator('.pick__row--locked').count()) === 3, 'esperava 3 obrigatórios: é o modelo da Biblioteca?');
      await c.cueAbs(2, 1.2);
      await c.seguro('itens', async () => {
        const linhas = page.locator('.pick__row');
        for (let i = 0; i < 3; i++) { await ir(page, linhas.nth(i), { passos: 15 }); await page.waitForTimeout(RAPIDO ? 1 : 380); }
      });
      await c.cue(3, 0.3);
      await c.seguro('opcional', async () => { await ir(page, page.locator('.pick__row').nth(3), { passos: 25 }); });
      await c.cue(4, 0.3);
      await clicar(page, page.getByRole('button', { name: 'Nenhum opcional' }), { passos: 35 });
      for (let i = 0; i < 15 && (await page.locator('.pick__row input[type="checkbox"]:checked').count()) > 0; i++) await sleep(200);
      ok((await page.locator('.pick__row input[type="checkbox"]:checked').count()) === 0, 'o opcional continuou marcado');
      await c.cue(5, 0.1);
      await c.seguro('zoom prazo', async () => {
        const prazo = page.getByText('Prazo padrão deste modelo: 5 dias.');
        const lembretes = page.getByLabel('Enviar lembretes automáticos por e-mail');
        await prazo.scrollIntoViewIfNeeded();
        await ir(page, prazo, { passos: 30 });
        await c.zoom([prazo, page.getByText('Enviar lembretes automáticos por e-mail').first()], 4.6, { folga: 50 });
        ok(await lembretes.isChecked(), 'lembretes automáticos desligados');
      });
      await c.cue(6, 0.2);
      const criar = page.getByRole('button', { name: 'Criar solicitação' });
      await criar.scrollIntoViewIfNeeded();
      await ir(page, criar, { passos: 40 });
      await c.cueAbs(6, 0.7);
      await clicar(page, criar, { passos: 3 });
      await page.getByText('Solicitação criada.').waitFor();
      const envio = page.locator('[data-envio]');
      const tipo = await envio.getAttribute('data-envio');
      const texto = await envio.innerText();
      ok(tipo === 'agora' && texto.includes('Enviamos o link por e-mail para Maria'), `a tela disse "${texto}" (${tipo}): o relógio não está certo, volte à fase A`);
      await c.cue(7, 0.5);
      await c.seguro('zoom envio', async () => { await ir(page, envio, { passos: 30 }); await c.zoom(envio, 3.6); });
      await c.cue(8, 0.2);
      // WhatsApp: abre wa.me em outra aba; mostramos a aba por ~3,4 s (como imagem fixa) e a fechamos
      const wa = page.getByRole('link', { name: 'Mandar também pelo WhatsApp' });
      await wa.scrollIntoViewIfNeeded();
      await ir(page, wa, { passos: 35 });
      const a = c.agora();
      const aba = ctx.waitForEvent('page', { timeout: 8000 });
      aba.catch(() => {});
      await page.mouse.down(); await page.waitForTimeout(RAPIDO ? 1 : 90); await page.mouse.up();
      let emenda = null;
      try {
        const pop = await aba;
        await pop.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
        await pop.waitForTimeout(2500);
        const still = join(CLIPS, 'c3-whatsapp.png');
        await pop.screenshot({ path: still, timeout: 8000 });
        S.waUrl = pop.url();
        await pop.close();
        emenda = { a: a + 0.45, b: c.agora(), still, dur: 2.4 };
        c.ajusta(emenda.b - emenda.a - emenda.dur);
      } catch (e) { aviso('c3', 'WhatsApp: ' + String(e.message).split('\n')[0]); }
      S.emendaC3 = emenda;
      await clicar(page, page.getByRole('link', { name: 'Ver solicitação' }), { passos: 35 });
      await page.waitForURL(/\/solicitacoes\/[0-9a-f-]{36}$/);
      S.solicitacaoUrl = page.url();
      S.solicitacaoId = S.solicitacaoUrl.split('/').pop();
      await page.waitForTimeout(RAPIDO ? 1 : 900);
    },
  });
  if (S.emendaC3) emendar('c3', S.emendaC3);

  // ---------------------------------------------------------------- cena 4 · a Maria envia parte dos documentos
  console.log('   aguardando o e-mail do link na caixa da Maria…');
  const mailLink = await mailTo(MARIA, /Ana Contabilidade: documentos para enviar até/);
  S.link = mailLink.text.match(RE_LINK)?.[0] ?? '';
  ok(S.link, 'o e-mail não traz o link');
  // o e-mail mostra o endereço público (https://temandei.com.br/r/...); o navegador abre o mesmo token na página local
  ok(!/localhost/i.test(mailLink.text), 'o e-mail ainda mostra localhost: suba o backend com TEMANDEI_PUBLIC_CLIENT_URL=https://temandei.com.br (veja o relatório)');
  S.linkLocal = S.link.replace(/^https?:\/\/[^/]+/, 'http://localhost:4201');
  ok(/mensagem automática do escritório Ana Contabilidade/.test(mailLink.text), 'o e-mail não diz que é automático');

  await clipe('c4a', {
    storage: null,
    async setup(page) { await page.goto(MAILPIT + '/'); await page.getByText('documentos para enviar').first().waitFor(); await page.waitForTimeout(500); },
    async fazer(c) {
      const { page } = c;
      await page.mouse.move(900, 400);
      const linha = page.getByText('documentos para enviar').first();
      await c.cue(0, 0.4);
      await c.seguro('lista', async () => { await ir(page, linha, { px: 0.4, passos: 40 }); await c.zoom(linha, 1.2); });
      await c.cue(1, 0.3);
      await clicar(page, linha, { px: 0.4, passos: 10 });
      await page.waitForTimeout(RAPIDO ? 1 : 600);
      await c.cueAbs(1, 1.3);
      await c.seguro('assunto', async () => { await c.zoom(page.getByText(/documentos para enviar até/).first(), 1.3); });
      await c.cue(2, 0.2);
      await c.seguro('link', async () => {
        const lnk = await marcar(page, RE_LINK);
        await page.mouse.move(lnk.x + lnk.w / 2, lnk.y + lnk.h / 2, { steps: RAPIDO ? 2 : 35 });
        await c.zoom(lnk, 1.5, { folga: 70 });
        const fr = await marcar(page, /mensagem automática do escritório Ana Contabilidade/);
        await c.zoom(fr, 1.5, { folga: 70 });
      });
    },
  });

  await clipe('c4b', {
    celular: true, pausas: { 4: 0.4, 5: 0.3, 6: 0.9 },
    async setup(page) {
      await page.goto(S.linkLocal);
      await page.locator('.track__panel--on').getByRole('heading', { level: 1 }).waitFor();
      await page.waitForTimeout(900);
    },
    async fazer(c) {
      const { page } = c;
      const on = page.locator('.track__panel--on');
      const bar = page.locator('.actions-bar');
      const botao = (nome) => bar.getByRole('button', { name: nome, exact: true });
      ok(/(Bom dia|Boa tarde|Boa noite), Maria!/.test(await on.getByRole('heading', { level: 1 }).innerText()), 'não cumprimenta a Maria');
      await c.cue(0, 3.2);
      await c.seguro('zoom como vai ser', async () => { await c.zoom(on.getByText(/como vai ser/i).first(), 3.4, { folga: 60 }); });
      await c.cue(1, 0.3);
      await toque(botao('Próximo'));
      await on.getByRole('heading', { name: 'Documentos obrigatórios' }).waitFor();
      await page.waitForTimeout(RAPIDO ? 1 : 800);
      await c.cue(1, 1.9);
      await toque(botao('Começar'));
      await on.getByText('Extrato bancário').first().waitFor();
      await page.waitForTimeout(RAPIDO ? 1 : 800);
      await c.cueAbs(3, 1.0);
      const escolher = on.getByRole('button', { name: /Escolher arquivos/ });
      const foto = on.getByRole('button', { name: /Tirar foto/ });
      await c.seguro('zoom botões', async () => { await c.zoom([escolher, foto], 2.0, { folga: 50 }); });
      await c.cueAbs(3, 3.1);
      await enviarArquivo(page, on, 'extrato-bancario.pdf');
      await c.cue(4, 0.2);
      await toque(botao('Continuar'));
      await on.getByText('Notas fiscais emitidas').first().waitFor();
      await page.waitForTimeout(RAPIDO ? 1 : 800);
      await c.cueAbs(5, 0.3);
      await enviarArquivo(page, on, 'notas-fiscais.pdf');
      await toque(botao('Continuar'));
      await on.getByText('Folha de pagamento').first().waitFor();
      await page.waitForTimeout(RAPIDO ? 1 : 800);
      await c.cue(8, 1.4);
      await toque(botao('Pular por enquanto'));
      await on.getByRole('heading', { name: /Ainda falta 1 item obrigatório/ }).waitFor();
      await page.waitForTimeout(RAPIDO ? 1 : 800);
    },
  });

  // ---------------------------------------------------------------- cena 5 · a Ana acompanha
  await clipe('c5', {
    storage,
    async setup(page) {
      await page.goto(PAINEL + '/solicitacoes');
      await page.locator('table tbody tr', { hasText: 'Padaria Pão Quente' }).waitFor();
      await page.waitForTimeout(500);
    },
    async fazer(c) {
      const { page } = c;
      await page.mouse.move(900, 500);
      const linha = page.locator('table tbody tr', { hasText: 'Padaria Pão Quente' });
      ok((await linha.innerText()).includes('Em andamento'), 'o status não é Em andamento');
      await c.cue(0, 0.9);
      await c.seguro('zoom status', async () => { await ir(page, linha.locator('.an-badge').first(), { px: 1.25, passos: 40 }); await c.zoom(linha, 2.8); });
      await c.cue(1, 0.2);
      const abrirLink = page.getByRole('link', { name: /Fechamento mensal — Padaria Pão Quente/ });
      await clicar(page, abrirLink, { passos: 40 });
      await page.locator('section.reminders').waitFor();
      await c.seguro('lista de lembretes', async () => { await page.locator('section.reminders').getByText('ver em lista', { exact: false }).click({ timeout: 2000 }); });
      await c.cueAbs(1, 0.8);
      await c.seguro('itens', async () => {
        const itens = page.locator('.req-item');
        await ir(page, itens.nth(0), { passos: 25 }); await page.waitForTimeout(RAPIDO ? 1 : 350);
        await ir(page, itens.nth(2), { passos: 25 });
      });
      await c.cueAbs(1, 2.2);
      await c.seguro('zoom lembretes', async () => {
        const sec = page.locator('section.reminders details');
        await mostrar(page, sec);
        await ir(page, sec, { passos: 30 });
        await c.zoom(sec, 1.9);
      });
    },
  });

  // fora da câmera: antecipa o lembrete e espera o e-mail "lembrete, falta 1 item" (relógio adiantado: --mesmo-assim)
  console.log('   antecipando o lembrete (fora da câmera)…');
  const lem = spawnSync('node', ['tools/lembrete-agora.mjs', S.solicitacaoId, '--mesmo-assim'], { cwd: raiz, encoding: 'utf8' });
  ok(lem.status === 0, 'lembrete-agora falhou: ' + (lem.stderr || lem.stdout));
  const mailLembrete = await mailTo(MARIA, /lembrete, falta 1 item/, 45);
  ok(mailLembrete.text.includes('Folha de pagamento') && !mailLembrete.text.includes('Extrato bancário'), 'o lembrete não traz só a Folha de pagamento');
  ok(/lembrete automático do escritório Ana Contabilidade/.test(mailLembrete.text), 'falta a frase "lembrete automático"');
  ok(mailLembrete.text.includes(S.link), 'o lembrete não traz o mesmo link');
  ok(!/localhost/i.test(mailLembrete.text), 'o lembrete ainda mostra localhost');

  // ---------------------------------------------------------------- cena 6 · "Dois dias depois…"
  await clipe('c6a', {
    storage: null,
    async setup(page) { await page.goto(MAILPIT + '/'); await page.getByText('lembrete, falta 1 item').first().waitFor(); await page.waitForTimeout(500); },
    async fazer(c) {
      const { page } = c;
      await page.mouse.move(900, 400);
      const linha = page.getByText('lembrete, falta 1 item').first();
      await c.cue(0, 0.8);
      await c.seguro('lista', async () => { await ir(page, linha, { px: 0.4, passos: 40 }); });
      await c.cue(1, 0.2);
      await clicar(page, linha, { px: 0.4, passos: 8 });
      await page.waitForTimeout(RAPIDO ? 1 : 900);
      await c.cue(1, 3.6);
      await c.seguro('lista Folha', async () => {
        const item = await marcar(page, /Folha de pagamento/);
        await page.mouse.move(item.x + item.w, item.y + item.h / 2, { steps: RAPIDO ? 2 : 30 });
        await c.zoom(item, 2.2, { folga: 90 });
      });
      await c.cue(1, 7.4);
      await c.seguro('link', async () => {
        const lnk = await marcar(page, RE_LINK);
        await page.mouse.move(lnk.x + lnk.w / 2, lnk.y + lnk.h / 2, { steps: RAPIDO ? 2 : 30 });
        await c.zoom(lnk, 1.7, { folga: 70 });
      });
      await c.cue(2, 0.8);
      await c.seguro('frase', async () => {
        const frase = await marcar(page, /Este é um lembrete automático do escritório Ana Contabilidade/);
        await page.mouse.move(frase.x + frase.w / 2, frase.y + frase.h / 2, { steps: RAPIDO ? 2 : 30 });
        await c.zoom(frase, 3.2, { folga: 60 });
      });
    },
  });

  await clipe('c6b', {
    storage, min: 0,
    async setup(page) {
      await page.goto(S.solicitacaoUrl);
      await page.locator('section.reminders').waitFor();
      await page.reload();
      await page.locator('section.reminders').waitFor();
      await c6bPreparar(page);
    },
    async fazer(c) {
      const { page } = c;
      await page.mouse.move(900, 400);
      const sec = page.locator('section.reminders');
      await c.cue(0, 0.1);
      await c.seguro('zoom lembretes', async () => { const lista = sec.locator('details'); await mostrar(page, lista); await ir(page, lista, { passos: 25 }); await c.zoom(lista, 1.8); });
      await c.cueAbs(0, 2.4);
      await c.seguro('zoom botão', async () => {
        const b = page.getByRole('button', { name: 'Avisar o cliente do que falta' });
        await b.scrollIntoViewIfNeeded();
        await ir(page, b, { passos: 35 });
        await c.zoom(b, 2.4, { folga: 60 });
      });
    },
  });

  // ---------------------------------------------------------------- cena 7 · a Maria conclui
  await clipe('c7', {
    celular: true,
    async setup(page) {
      await page.goto(S.linkLocal);
      await page.locator('.track__panel--on').getByRole('heading').first().waitFor();
      await page.waitForTimeout(900);
    },
    async fazer(c) {
      const { page } = c;
      const on = page.locator('.track__panel--on');
      const bar = page.locator('.actions-bar');
      ok(/Folha de pagamento/.test(await on.innerText()), 'a página não abriu direto na Folha de pagamento');
      await c.cue(1, 0.2);
      await enviarArquivo(page, on, 'folha-pagamento.pdf');
      await c.cue(1, 2.6);
      await toque(bar.getByRole('button', { name: 'Continuar', exact: true }));
      await on.getByRole('heading', { name: /Obrigatórios enviados, obrigado!/ }).waitFor();
      await page.waitForTimeout(RAPIDO ? 1 : 800);
    },
  });

  // ---------------------------------------------------------------- cena 8 · a Ana confere, conclui e baixa o ZIP
  console.log('   aguardando o aviso "terminou de enviar" na caixa da Ana…');
  const mailAviso = await mailTo(EMAIL, /Padaria Pão Quente terminou de enviar/);
  ok(!/localhost/i.test(mailAviso.text), 'o aviso de "terminou de enviar" ainda mostra localhost: suba o backend com TEMANDEI_PUBLIC_OFFICE_URL=https://temandei.com.br');
  await clipe('c8a', {
    storage: null,
    async setup(page) { await page.goto(MAILPIT + '/'); await page.getByText('terminou de enviar').first().waitFor(); await page.waitForTimeout(500); },
    async fazer(c) {
      const { page } = c;
      await page.mouse.move(900, 400);
      const linha = page.getByText('terminou de enviar').first();
      await c.cue(0, 0.5);
      await ir(page, linha, { px: 0.4, passos: 40 });
      await c.cue(0, 1.4);
      await clicar(page, linha, { px: 0.4, passos: 5 });
      await page.waitForTimeout(RAPIDO ? 1 : 900);
      await c.seguro('assunto', async () => { await c.zoom(page.getByText(/terminou de enviar/).first(), 1.8); });
    },
  });

  let zipInfo;
  await clipe('c8b', {
    storage,
    async setup(page) {
      await page.goto(PAINEL + '/solicitacoes');
      await page.locator('table tbody tr', { hasText: 'Padaria Pão Quente' }).waitFor();
      await page.waitForTimeout(400);
    },
    async fazer(c) {
      const { page } = c;
      await page.mouse.move(900, 500);
      const linha = page.locator('table tbody tr', { hasText: 'Padaria Pão Quente' });
      ok((await linha.innerText()).includes('Tudo enviado'), 'o status não é Tudo enviado');
      await c.cue(0, 0.5);
      await c.seguro('zoom status', async () => { await ir(page, linha.locator('.an-badge').first(), { px: 1.25, passos: 40 }); await c.zoom(linha, 2.6); });
      await c.cue(1, 0.2);
      await clicar(page, page.getByRole('link', { name: /Fechamento mensal — Padaria Pão Quente/ }), { passos: 40 });
      await page.locator('.req-items').waitFor();
      await c.cueAbs(1, 1.0);
      await c.seguro('itens', async () => { const itens = page.locator('.req-item'); await ir(page, itens.nth(0), { passos: 20 }); await page.waitForTimeout(RAPIDO ? 1 : 250); await ir(page, itens.nth(1), { passos: 15 }); await page.waitForTimeout(RAPIDO ? 1 : 250); await ir(page, itens.nth(2), { passos: 15 }); });
      await c.cue(2, 0.1);
      const cabeca = page.locator('.req-item__head', { hasText: 'Extrato bancário' });
      if ((await cabeca.getAttribute('aria-expanded')) !== 'true') await clicar(page, cabeca, { passos: 25 });
      else { await mostrar(page, cabeca); await ir(page, cabeca, { passos: 20 }); }
      await page.waitForTimeout(RAPIDO ? 1 : 200);
      const visualizar = page.locator('.req-item', { hasText: 'Extrato bancário' }).getByRole('button', { name: 'Visualizar' });
      await c.cueAbs(2, 1.1);
      await clicar(page, visualizar, { passos: 30 });
      await page.getByRole('dialog').waitFor();
      await page.waitForTimeout(RAPIDO ? 1 : 1200);
      await c.cue(3, 2.8);
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      await c.cue(4, 0.1);
      const aceitar = page.getByRole('button', { name: 'Aceitar todos os enviados' });
      await aceitar.scrollIntoViewIfNeeded();
      await ir(page, aceitar, { passos: 40 });
      await c.cue(5, 0.2);
      await clicar(page, aceitar, { passos: 3 });
      await page.locator('.req-item .an-badge', { hasText: 'Aceito' }).nth(2).waitFor();
      await c.cueAbs(5, 0.9);
      const concluir = page.getByRole('button', { name: 'Concluir solicitação' });
      await ir(page, concluir, { passos: 30 });
      await clicar(page, concluir, { passos: 3 });
      await page.locator('.done-banner').waitFor();
      await rolar(page, -2000, 12);
      await c.seguro('zoom concluída', async () => { await c.zoom([page.locator('.done-banner'), page.locator('header .an-badge', { hasText: 'Concluída' })], 1.4, { folga: 50 }); });
      const zip = page.getByRole('link', { name: 'Baixar ZIP' });
      await zip.scrollIntoViewIfNeeded();
      await ir(page, zip, { passos: 40 });
      await c.ate(c.fim - 0.3);
      const [dl] = await Promise.all([page.waitForEvent('download'), (async () => { await page.mouse.down(); await page.waitForTimeout(RAPIDO ? 1 : 90); await page.mouse.up(); })()]);
      const arq = join(TMPV, 'solicitacao.zip');
      await dl.saveAs(arq);
      zipInfo = { nomes: nomesDoZip(readFileSync(arq)), arquivo: dl.suggestedFilename() };
      await page.waitForTimeout(RAPIDO ? 1 : 400);
    },
  });
  ok(zipInfo.nomes.length === 3 && zipInfo.nomes.every((n) => n.startsWith('Padaria Pão Quente/')), 'a estrutura do ZIP não é "Cliente/…"');
  console.log('   ZIP: ' + zipInfo.nomes.join(' | '));

  const zipHtml = paginaZip(zipInfo);
  const zipArq = join(TMPV, 'zip.html');
  writeFileSync(zipArq, zipHtml, 'utf8');
  await clipe('c8c', {
    storage: null,
    async setup(page) { await page.goto(pathToFileURL(zipArq).href); await page.waitForTimeout(400); },
    async fazer(c) {
      const { page } = c;
      await page.mouse.move(1100, 300);
      const passo = (n) => page.evaluate((k) => window.revelar(k), n);
      await c.cue(0, 4.2); await passo(1);
      await c.cue(0, 6.6); await passo(2);
      await c.cue(0, 7.8); await passo(3);
      await c.seguro('zoom arquivos', async () => { await c.zoom(page.locator('.arq'), 3.6, { folga: 40 }); });
      await c.seguro('mouse', async () => { await ir(page, page.locator('.arq').nth(1), { passos: 30 }); });
    },
  });

  // protocolo: clique no botão (baixa o PDF) e depois a primeira página do PDF
  let protocoloArq;
  await clipe('c8d', {
    storage,
    async setup(page) { await page.goto(S.solicitacaoUrl); await page.locator('.done-banner').waitFor(); await page.waitForTimeout(500); },
    async fazer(c) {
      const { page } = c;
      await page.mouse.move(900, 400);
      const prot = page.getByRole('link', { name: 'Protocolo (PDF)' });
      await prot.scrollIntoViewIfNeeded();
      await c.cue(0, 0.2);
      await ir(page, prot, { passos: 40 });
      await c.cue(0, 1.4);
      const [dl] = await Promise.all([page.waitForEvent('download'), (async () => { await page.mouse.down(); await page.waitForTimeout(RAPIDO ? 1 : 90); await page.mouse.up(); })()]);
      protocoloArq = join(TMPV, 'protocolo.pdf');
      await dl.saveAs(protocoloArq);
      ok(readFileSync(protocoloArq).subarray(0, 5).toString('latin1') === '%PDF-', 'o protocolo não é um PDF');
      await c.cue(0, 2.8);
      // primeira página do PDF numa página clara (o leitor de PDF do Chromium é cinza-escuro)
      await c.guardarSons();
      const protHtml = join(TMPV, 'protocolo.html');
      writeFileSync(protHtml, paginaProtocolo(readFileSync(protocoloArq).toString('base64')), 'utf8');
      await page.goto(pathToFileURL(protHtml).href);
      await page.waitForFunction(() => window.__pronto === true, null, { timeout: 20000 });
      await page.mouse.move(1000, 420, { steps: RAPIDO ? 2 : 30 });
      await c.cue(0, 4.4);
      await c.seguro('zoom protocolo', async () => { await c.zoom(page.locator('canvas'), 2.4, { folga: 10 }); });
    },
  });

  // ---------------------------------------------------------------- cena 9 · fechamento
  await clipe('c9', {
    storage,
    async setup(page) { await page.goto(PAINEL + '/solicitacoes'); await page.locator('table tbody tr', { hasText: 'Padaria Pão Quente' }).waitFor(); await page.waitForTimeout(500); },
    async fazer(c) {
      const { page } = c;
      await page.mouse.move(900, 600);
      const linha = page.locator('table tbody tr', { hasText: 'Padaria Pão Quente' });
      ok((await linha.innerText()).includes('Concluída'), 'o status não é Concluída');
      await c.cue(0, 1.0);
      await c.seguro('linha', async () => { await ir(page, linha.locator('.an-badge').first(), { px: 1.25, passos: 45 }); });
      await c.cue(0, 4.5);
      await c.seguro('zoom', async () => { await c.zoom(linha, 3.2); });
    },
  });

  await navegador.close();
  writeFileSync(join(CLIPS, 'clipes.json'), JSON.stringify({ meta, S: { ...S, zip: zipInfo, conta: EMAIL } }, null, 1));
  console.log('\nClipes gravados em ' + CLIPS);
  for (const m of Object.values(meta)) console.log(`  ${m.id.padEnd(4)} ${m.tipo.padEnd(8)} ${String(m.total).padStart(6)} s (mín. ${m.minLen.toFixed(1)})`);
  if (avisos.length) { console.log('\nAVISOS (' + avisos.length + '):'); avisos.forEach((a) => console.log(' - ' + a)); }
}

// ------------------------------------------------------------------ auxiliares das cenas
/** celular: toca em "Escolher arquivos" e escolhe o arquivo no seletor (como a Maria faria) */
async function enviarArquivo(page, on, nome) {
  const escolher = on.getByRole('button', { name: /Escolher arquivos/ });
  try {
    const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }), toque(escolher)]);
    await fc.setFiles(join(arquivos, nome));
  } catch {
    aviso('celular', 'o seletor de arquivos não abriu pelo botão: usei o campo direto');
    await on.locator('input[type="file"]:not([capture])').setInputFiles(join(arquivos, nome));
  }
  await on.getByText(nome).waitFor();
  await page.waitForTimeout(RAPIDO ? 1 : 700);
}

async function c6bPreparar(page) {
  await page.locator('section.reminders').getByText('ver em lista', { exact: false }).click({ timeout: 2000 }).catch(() => {});
}

/** emenda a imagem fixa da aba do WhatsApp no clipe c3 (corta o trecho em que a aba esteve aberta) */
function emendar(id, { a, b, still, dur: L }) {
  const mp4 = join(CLIPS, id + '.mp4');
  const saida = join(CLIPS, id + '-emenda.mp4');
  const g = [
    `[0:v]trim=0:${a.toFixed(3)},setpts=PTS-STARTPTS,fps=30,format=yuv420p[v1]`,
    `[1:v]scale=1536:864,fps=30,format=yuv420p,fade=t=in:st=0:d=0.2,fade=t=out:st=${(L - 0.2).toFixed(2)}:d=0.2,setpts=PTS-STARTPTS[v2]`,
    `[0:v]trim=start=${b.toFixed(3)},setpts=PTS-STARTPTS,fps=30,format=yuv420p[v3]`,
    '[v1][v2][v3]concat=n=3:v=1:a=0[v]',
  ].join(';');
  let r;
  for (let tentativa = 1; tentativa <= 5; tentativa++) {
    r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-threads', '2', '-i', mp4, '-loop', '1', '-t', String(L), '-i', still, '-filter_complex', g, '-map', '[v]', '-c:v', 'libx264', '-threads', '2', '-crf', '10', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', saida], { stdio: 'inherit' });
    if (r.status === 0) break;
    console.log(`   (emenda do WhatsApp: tentativa ${tentativa} falhou, repetindo em 8 s)`);
    spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},8000)']);
  }
  ok(r.status === 0, 'ffmpeg falhou na emenda do WhatsApp');
  copyFileSync(saida, mp4);
  // os sons acompanham a emenda: some o que caiu no trecho cortado e o resto anda para o novo ponto
  meta[id].sons = meta[id].sons.filter((e) => !(e.t > a + 0.5 && e.t < b)).map((e) => (e.t >= b ? { ...e, t: +(e.t - (b - a) + L).toFixed(3) } : e));
  console.log(`   emenda do WhatsApp aplicada (corte ${a.toFixed(1)}–${b.toFixed(1)} s, imagem de ${L} s)`);
}

/** página clara, no estilo de um explorador de arquivos, com a árvore REAL lida do ZIP baixado */
function paginaZip({ nomes, arquivo }) {
  const partes = nomes.map((n) => n.split('/'));
  const raizPasta = partes[0][0];
  const mes = partes[0][1];
  const arqs = partes.map((p) => p[p.length - 1]);
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const icPasta = '<svg viewBox="0 0 24 24" width="30" height="30"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4H10l2 2.5h6.5A2.5 2.5 0 0 1 21 9v8.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" fill="#0013B7" opacity=".9"/></svg>';
  const icPdf = '<svg viewBox="0 0 24 24" width="28" height="28"><path d="M6 2.5h8l5 5V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V4A1.5 1.5 0 0 1 6 2.5z" fill="#fff" stroke="#C42B3A" stroke-width="1.5"/><path d="M14 2.5v5h5" fill="none" stroke="#C42B3A" stroke-width="1.5"/><text x="12" y="17" font-size="6" font-weight="700" text-anchor="middle" fill="#C42B3A" font-family="Roboto,sans-serif">PDF</text></svg>';
  const icZip = '<svg viewBox="0 0 24 24" width="32" height="32"><rect x="4" y="2.5" width="16" height="19" rx="2.5" fill="#E8EAFB" stroke="#0013B7" stroke-width="1.5"/><path d="M12 3v14M10 5h2M12 7h2M10 9h2M12 11h2" stroke="#0013B7" stroke-width="1.4"/></svg>';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(arquivo)}</title><style>${FONTES}
  *{box-sizing:border-box}html,body{margin:0}body{background:#F4F5FA;font-family:Roboto,system-ui,sans-serif;color:#1F2133;height:100vh;display:flex;align-items:center;justify-content:center}
  .jan{width:1180px;background:#fff;border:1px solid #E1E4EE;border-radius:16px;box-shadow:0 24px 70px rgba(27,34,80,.12);overflow:hidden}
  .topo{display:flex;align-items:center;gap:16px;padding:22px 30px;border-bottom:1px solid #E1E4EE;background:#EEF0F7}
  .topo b{font-size:22px;font-weight:500}.topo small{display:block;color:#565A74;font-size:15px;margin-top:3px}
  .corpo{padding:30px 34px 38px;min-height:430px}
  .l{display:flex;align-items:center;gap:14px;padding:13px 16px;border-radius:10px;font-size:23px;opacity:0;transform:translateY(10px);transition:opacity .5s,transform .5s}
  .l.on{opacity:1;transform:none}.n1{margin-left:34px}.n2{margin-left:68px}
  .arq.on{background:#F4F5FA}.l.dest{background:#E8EAFB}
  .num{color:#0013B7;font-weight:700}
  </style></head><body><div class="jan">
  <div class="topo">${icZip}<div><b>${esc(arquivo)}</b><small>Arquivo ZIP baixado da solicitação</small></div></div>
  <div class="corpo">
   <div class="l" id="p1">${icPasta}<span>${esc(raizPasta)}</span></div>
   <div class="l n1" id="p2">${icPasta}<span>${esc(mes)}</span></div>
   ${arqs.map((a, i) => `<div class="l n2 arq" id="a${i + 1}">${icPdf}<span><span class="num">${esc(a.slice(0, 2))}</span>${esc(a.slice(2))}</span></div>`).join('')}
  </div></div>
  <script>
   window.revelar = (n) => {
     if (n === 1) document.getElementById('p1').classList.add('on');
     if (n === 2) document.getElementById('p2').classList.add('on');
     if (n === 3) [1,2,3].forEach((i) => setTimeout(() => document.getElementById('a'+i).classList.add('on'), (i-1)*450));
   };
  </script></body></html>`;
}

main().catch(async (e) => { console.error('\nFALHOU:', e.stack ?? e); try { await navegador?.close(); } catch {} process.exit(1); });
