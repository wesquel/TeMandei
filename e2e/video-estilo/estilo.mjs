#!/usr/bin/env node
// Kit de estilo do vídeo TeMandei (inspirado na linguagem visual dos vídeos de referência,
// sem reutilizar nenhum quadro deles). Três peças:
//   cartela  → título animado em fundo claro com brilhos suaves (abertura, intervalo, fechamento)
//   painel   → gravação do painel (1920x1080) dentro de uma janela flutuante, com "câmera" que dá zoom
//   celular  → gravação do celular (390x844) dentro de um aparelho segurado por uma mão (arte própria)
//
// Uso (de dentro de e2e/):
//   node video-estilo/estilo.mjs cartela  --tipo abertura   --titulo "Como pedir documentos ao seu cliente" --saida x.mp4
//   node video-estilo/estilo.mjs cartela  --tipo intervalo  --titulo "Dois dias depois…" --saida x.mp4
//   node video-estilo/estilo.mjs cartela  --tipo fechamento --titulo "Experimente com um cliente seu" --sub "temandei.com.br" --saida x.mp4
//   node video-estilo/estilo.mjs painel   --entrada cena1.webm --saida cena1.mp4 [--zooms zooms-cena1.json] [--min 24.6]
//   node video-estilo/estilo.mjs celular  --entrada cena4-cel.webm --saida cena4-cel.mp4 [--zooms zooms-cena4.json] [--min 40]
//
// zooms-*.json: [{ "de": 4.2, "ate": 9.0, "x": 300, "y": 180, "w": 700, "h": 380 }, ...]
//   tempos em segundos do clipe; retângulo em pixels da GRAVAÇÃO (1920x1080 no painel, 390x844 no celular).
// --min N: se o clipe for mais curto que N s, segura o último quadro até N s (para caber a narração).
// CHROME_EXE (opcional): caminho de um Chrome/Chromium específico.

import { chromium } from 'playwright';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { fundo as maoFundoSvg, frente as maoFrenteSvg, TELA } from './mao.svg.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const TEMA = JSON.parse(readFileSync(join(AQUI, 'tema.json'), 'utf8'));
const FPS = 30, W = 1920, H = 1080;
const CACHE = join(AQUI, '.cache');
// arquivos temporários de cada chamada ficam fora do OneDrive e com nome único (o OneDrive trava a regravação de arquivos recém-criados)
const TMP = join(tmpdir(), 'temandei-estilo');
mkdirSync(TMP, { recursive: true });
const unico = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
mkdirSync(CACHE, { recursive: true });

// Janela do painel: gravação reduzida a 84% com barra superior discreta.
const JAN = (() => {
  const s = 0.84, w = 1612, h = 908, barra = 40;
  const x = Math.round((W - w) / 2), y = Math.round((H - (h + barra)) / 2);
  return { s, w, h, barra, x, y, gx: x, gy: y + barra, r: 20 };
})();

// ---------------------------------------------------------------- utilidades
function ffmpeg(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg falhou');
}
export function duracao(arq) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', arq], { encoding: 'utf8' });
  return parseFloat(r.stdout);
}
async function navegador() {
  const exe = process.env.CHROME_EXE;
  return chromium.launch(exe ? { executablePath: exe } : {});
}
// ffmpeg 7+ trocou -filter_complex_script por -/filter_complex; detecta a versão instalada.
const FF_MAIOR = (() => {
  const r = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  const m = /ffmpeg version n?(\d+)\./.exec(r.stdout || '');
  return m ? Number(m[1]) : 99;
})();
const scriptGrafo = (arq) => (FF_MAIOR >= 7 ? ['-/filter_complex', arq] : ['-filter_complex_script', arq]);
const SAIDA_H264 = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-an'];

// Normaliza a gravação (webm do Playwright costuma vir sem duração no cabeçalho) para 30 fps constantes.
function normalizar(entrada, nome, min = 0) {
  nome = nome + '-' + unico();
  const tmp = join(TMP, nome + '-norm.mp4');
  ffmpeg(['-i', entrada, '-vf', `fps=${FPS}`, '-c:v', 'libx264', '-crf', '10', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-an', tmp]);
  const d = duracao(tmp);
  if (min > d + 0.05) {
    const seg = join(TMP, nome + '-norm-seg.mp4');
    ffmpeg(['-i', tmp, '-vf', `tpad=stop_mode=clone:stop_duration=${(min - d).toFixed(3)}`, '-c:v', 'libx264', '-crf', '10', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', seg]);
    return { arq: seg, dur: duracao(seg) };
  }
  return { arq: tmp, dur: d };
}

// ---------------------------------------------------------------- HTML base (fundo claro com brilhos)
// Fontes reais do produto (Roboto e Plus Jakarta Sans), embutidas em base64 a partir dos arquivos hospedados no front.
// Procura em frontend/dist/*/browser/media; se não achar, cai nas fontes do sistema.
function fontesEmbutidas() {
  const pastas = ['office-app', 'client-page'].map((p) => resolve(AQUI, '..', '..', 'frontend', 'dist', p, 'browser', 'media'));
  const pasta = pastas.find((p) => existsSync(p));
  if (!pasta) return '';
  const arquivos = readdirSync(pasta);
  const def = [['Roboto', 400, /^roboto-latin-400-normal/], ['Roboto', 500, /^roboto-latin-500-normal/], ['Roboto', 700, /^roboto-latin-700-normal/],
    ['Roboto Mono', 400, /^roboto-mono-latin-400-normal/], ['Plus Jakarta Sans', 800, /^plus-jakarta-sans-latin-800-normal/]];
  return def.map(([fam, peso, re]) => {
    const f = arquivos.find((a) => re.test(a));
    if (!f) return '';
    return `@font-face{font-family:'${fam}';font-weight:${peso};font-style:normal;src:url(data:font/woff2;base64,${readFileSync(join(pasta, f)).toString('base64')}) format('woff2')}`;
  }).join('');
}
export const FONTES = fontesEmbutidas();

function cssBase() {
  return `${FONTES}
  *{box-sizing:border-box} html,body{margin:0}
  body{width:${W}px;height:${H}px;background:${TEMA.fundo};overflow:hidden;font-family:${TEMA.fonte};color:${TEMA.texto};position:relative}
  .b{position:absolute;border-radius:50%;filter:blur(110px)}
  .b1{width:980px;height:760px;left:-260px;top:-300px;background:${TEMA.brilho3};opacity:.55}
  .b2{width:860px;height:700px;right:-260px;bottom:-320px;background:${TEMA.destaque};opacity:.30}
  .b3{width:560px;height:460px;left:56%;top:-260px;background:${TEMA.primaria};opacity:.16}`;
}
const BRILHOS = '<div class="b b1"></div><div class="b b2"></div><div class="b b3"></div>';

async function pngDeHtml(pg, html, arq, transparente = false) {
  await pg.setContent(html, { waitUntil: 'load' });
  await pg.evaluate(() => document.fonts.ready);
  await pg.screenshot({ path: arq, omitBackground: transparente });
  return arq;
}

// Gera (uma vez) as imagens fixas: fundo, janela do painel, máscaras, mão.
export async function prepararImagens() {
  const alvo = join(CACHE, 'mao-frente.png');
  const versao = JSON.stringify(TEMA) + JSON.stringify(JAN) + JSON.stringify(TELA) + maoFundoSvg() + maoFrenteSvg();
  const marca = join(CACHE, 'versao.txt');
  if (existsSync(alvo) && existsSync(marca) && readFileSync(marca, 'utf8') === versao) return;
  const b = await navegador();
  const pg = await b.newPage({ viewport: { width: W, height: H } });
  const pagina = (corpo, css = '') => `<!doctype html><html><head><meta charset="utf-8"><style>${cssBase()}${css}</style></head><body>${corpo}</body></html>`;
  await pngDeHtml(pg, pagina(BRILHOS), join(CACHE, 'fundo.png'));
  // janela do painel: sombra + moldura + barra com três pontos (sem endereço, sem barra do navegador)
  await pngDeHtml(pg, pagina(`${BRILHOS}<div class="jan"><div class="barra"><i></i><i></i><i></i></div></div>`, `
    .jan{position:absolute;left:${JAN.x}px;top:${JAN.y}px;width:${JAN.w}px;height:${JAN.h + JAN.barra}px;border-radius:${JAN.r}px;background:#fff;
      box-shadow:0 40px 90px rgba(27,34,80,.18),0 8px 24px rgba(27,34,80,.08),0 0 0 1px rgba(27,34,80,.06)}
    .barra{height:${JAN.barra}px;display:flex;gap:9px;align-items:center;padding-left:18px;border-bottom:1px solid #ECEEF5}
    .barra i{width:12px;height:12px;border-radius:50%;background:#E3E6F0;display:block}`), join(CACHE, 'janela.png'));
  await pg.setViewportSize({ width: JAN.w, height: JAN.h });
  await pngDeHtml(pg, `<body style="margin:0;background:#000"><div style="width:${JAN.w}px;height:${JAN.h}px;background:#fff;border-radius:0 0 ${JAN.r}px ${JAN.r}px"></div></body>`, join(CACHE, 'mascara-painel.png'));
  await pg.setViewportSize({ width: TELA.w, height: TELA.h });
  await pngDeHtml(pg, `<body style="margin:0;background:#000"><div style="width:${TELA.w}px;height:${TELA.h}px;background:#fff;border-radius:${TELA.r}px"></div></body>`, join(CACHE, 'mascara-tela.png'));
  await pg.setViewportSize({ width: W, height: H });
  await pngDeHtml(pg, `<body style="margin:0;background:transparent">${maoFundoSvg()}</body>`, join(CACHE, 'mao-fundo.png'), true);
  await pngDeHtml(pg, `<body style="margin:0;background:transparent">${maoFrenteSvg()}</body>`, alvo, true);
  await b.close();
  writeFileSync(marca, versao);
}

// ---------------------------------------------------------------- câmera (zoom suave com ffmpeg perspective)
// estados: [{t, cx, cy, z, a}] → expressões x0..y3 do filtro perspective (avaliadas por quadro).
function canal(pontos, chave) {
  const T = `(in/${FPS})`;
  let e = `${pontos[0][chave]}`;
  for (let i = 1; i < pontos.length; i++) {
    const a = pontos[i - 1], b = pontos[i];
    const dv = b[chave] - a[chave];
    if (Math.abs(dv) < 1e-6) continue;
    const dt = Math.max(b.t - a.t, 0.001);
    const q = `clip((${T}-${a.t.toFixed(3)})/${dt.toFixed(3)},0,1)`;
    e += `+(${dv.toFixed(4)})*(${q}*${q}*(3-2*${q}))`;
  }
  return `(${e})`;
}
function exprCamera(pontos, extra = {}) {
  const T = `(in/${FPS})`;
  const cx = `(${canal(pontos, 'cx')}${extra.dx ? '+' + extra.dx(T) : ''})`;
  const cy = `(${canal(pontos, 'cy')}${extra.dy ? '+' + extra.dy(T) : ''})`;
  const z = canal(pontos, 'z');
  const a = extra.a ? `(${extra.a(T)})` : '0';
  const hw = `(${W / 2}/${z})`, hh = `(${H / 2}/${z})`;
  const canto = (sx, sy) => {
    const dx = `(${sx}*${hw})`, dy = `(${sy}*${hh})`;
    return [`${cx}+${dx}*cos(${a})-${dy}*sin(${a})`, `${cy}+${dx}*sin(${a})+${dy}*cos(${a})`];
  };
  const [x0, y0] = canto(-1, -1), [x1, y1] = canto(1, -1), [x2, y2] = canto(-1, 1), [x3, y3] = canto(1, 1);
  return `perspective=x0='${x0}':y0='${y0}':x1='${x1}':y1='${y1}':x2='${x2}':y2='${y2}':x3='${x3}':y3='${y3}':interpolation=cubic:eval=frame`;
}

// Converte a lista de zooms (coordenadas da gravação) em estados da câmera.
function estadosDeZooms(zooms, base, mapa, dur, zMax = 2.2) {
  const TR = 0.7;
  const alvo = (zm) => {
    const r = mapa(zm);
    let z = Math.min(W / (r.w * 1.12), H / (r.h * 1.12));
    z = Math.max(1, Math.min(zMax, z));
    const meiaW = W / (2 * z), meiaH = H / (2 * z);
    const cx = Math.min(W - meiaW, Math.max(meiaW, r.x + r.w / 2));
    const cy = Math.min(H - meiaH, Math.max(meiaH, r.y + r.h / 2));
    return { cx, cy, z };
  };
  const pts = [{ t: 0, ...base }];
  const ordenados = [...zooms].sort((p, q) => p.de - q.de);
  ordenados.forEach((zm, i) => {
    const s = alvo(zm);
    const ini = Math.max(zm.de - TR, pts[pts.length - 1].t + 0.05);
    const ultimo = pts[pts.length - 1];
    if (ini > ultimo.t) pts.push({ ...ultimo, t: ini });
    pts.push({ t: Math.max(zm.de, ini + 0.3), ...s });
    pts.push({ t: Math.max(zm.ate, ini + 0.35), ...s });
    const prox = ordenados[i + 1];
    if (!prox || prox.de - TR > zm.ate + TR) pts.push({ t: Math.min(zm.ate + TR, dur), ...base });
  });
  return pts;
}

// ---------------------------------------------------------------- 1) CARTELA
export async function cartela({ tipo = 'abertura', titulo, sub, dur, saida }) {
  dur = Number(dur || (tipo === 'intervalo' ? 2.6 : 3.2));
  const palavras = String(titulo).split(/\s+/).map((p, i) => `<span class="w" style="animation-delay:${0.25 + i * 0.11}s">${p}</span>`).join(' ');
  // logomarca V1: símbolo + "Te" na cor primária e "Mandei" em tinta (Plus Jakarta Sans ExtraBold, espaçamento -4,5%)
  const nomeMarca = `<span class="nome"><span style="color:${TEMA.primaria}">Te</span><span style="color:${TEMA.texto}">Mandei</span></span>`;
  const logoArq = TEMA.logoSvg && [resolve(TEMA.logoSvg), resolve(AQUI, '..', TEMA.logoSvg)].find((p) => existsSync(p));
  const marca = logoArq
    ? `<div class="logo">${readFileSync(logoArq, 'utf8')}${nomeMarca}</div>`
    : `<div class="logo"><span class="ponto"></span>${nomeMarca}</div>`;
  const corpo = {
    abertura: `${marca}<h1>${palavras}</h1>${sub ? `<div class="pilula">${sub}</div>` : ''}`,
    intervalo: `<div class="caixa"><h1 class="digita"><span id="dig"></span><span class="cursor"></span></h1><h1 class="digita fantasma">${titulo}</h1></div>`,
    fechamento: `<h1>${palavras}</h1>${sub ? `<div class="pilula url">${sub}</div>` : ''}${marca}`,
  }[tipo];
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${cssBase()}
    @keyframes deriva1{to{transform:translate(120px,60px) scale(1.08)}}
    @keyframes deriva2{to{transform:translate(-140px,-40px) scale(1.1)}}
    @keyframes entra{from{opacity:0;filter:blur(16px);transform:translateY(26px)}to{opacity:1;filter:blur(0);transform:none}}
    @keyframes aparece{from{opacity:0}to{opacity:1}}
    @keyframes pisca{50%{opacity:0}}
    @keyframes geral{0%{opacity:0}9%{opacity:1}91%{opacity:1}100%{opacity:0}}
    .b1{animation:deriva1 ${dur}s ease-in-out both}.b2{animation:deriva2 ${dur}s ease-in-out both}
    main{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:44px;animation:geral ${dur}s linear both}
    h1{margin:0;font-size:92px;font-weight:500;letter-spacing:-2.5px;text-align:center;max-width:1560px;line-height:1.05;text-wrap:balance}
    h1 .w{display:inline-block;animation:entra .7s cubic-bezier(.2,.8,.2,1) both}
    h1.digita{font-size:104px;font-weight:500}
    .caixa{position:relative}.caixa h1:first-child{position:absolute;left:0;top:0;white-space:nowrap}.fantasma{visibility:hidden}
    .cursor{display:inline-block;width:6px;height:96px;margin-left:8px;background:${TEMA.primaria};vertical-align:-10px;animation:pisca 1s steps(1) infinite}
    .logo{display:flex;align-items:center;gap:14px;font-size:40px;font-weight:700;color:${TEMA.primaria};animation:entra .6s .05s both}
    .logo svg{height:72px;width:72px}
    .logo .nome{font:800 56px/1 'Plus Jakarta Sans',${TEMA.fonte};letter-spacing:-0.045em}
    .ponto{width:22px;height:22px;border-radius:7px;background:linear-gradient(135deg,${TEMA.primaria},${TEMA.destaque})}
    .pilula{padding:18px 38px;border-radius:999px;font-size:34px;font-weight:500;color:${TEMA.texto};
      background:rgba(255,255,255,.55);backdrop-filter:blur(14px);box-shadow:0 10px 40px rgba(27,34,80,.10),inset 0 0 0 1px rgba(255,255,255,.9);
      animation:entra .7s .9s both}
    .pilula.url{background:${TEMA.texto};color:#fff;box-shadow:0 14px 40px rgba(27,34,80,.25)}
  </style></head><body>${BRILHOS}<main>${corpo}</main>
  <script>
    const TXT = ${JSON.stringify(String(titulo))};
    window.__quadro = (ms) => {
      const el = document.getElementById('dig'); if (!el) return;
      const n = Math.max(0, Math.min(TXT.length, Math.floor((ms - 250) / 60)));
      el.textContent = [...TXT].slice(0, n).join('');
    };
  </script></body></html>`;

  const b = await navegador();
  const pg = await b.newPage({ viewport: { width: W, height: H } });
  await pg.setContent(html, { waitUntil: 'load' });
  await pg.evaluate(() => document.fonts.ready);
  await pg.evaluate(() => document.getAnimations().forEach((a) => a.pause()));
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'png', '-framerate', String(FPS), '-i', '-', ...SAIDA_H264, saida], { stdio: ['pipe', 'inherit', 'inherit'] });
  const total = Math.round(dur * FPS);
  for (let f = 0; f < total; f++) {
    const ms = (f / FPS) * 1000;
    await pg.evaluate((t) => { document.getAnimations().forEach((a) => { a.currentTime = t; }); window.__quadro && window.__quadro(t); }, ms);
    const buf = await pg.screenshot({ type: 'png' });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await new Promise((r, j) => ff.on('close', (c) => (c === 0 ? r() : j(new Error('ffmpeg falhou na cartela')))));
  await b.close();
  return saida;
}

// ---------------------------------------------------------------- 2) PAINEL em janela flutuante
export async function painel({ entrada, saida, zooms = [], min = 0 }) {
  await prepararImagens();
  const { arq, dur } = normalizar(entrada, 'painel', Number(min));
  const base = { cx: W / 2, cy: H / 2, z: 1 };
  const mapa = (r) => ({ x: JAN.gx + r.x * JAN.s, y: JAN.gy + r.y * JAN.s, w: r.w * JAN.s, h: r.h * JAN.s });
  const pts = estadosDeZooms(zooms, base, mapa, dur, 1.8);
  const grafo = [
    `[1:v]scale=${JAN.w}:${JAN.h}:flags=lanczos,format=rgba[g]`,
    `[2:v]format=gray,scale=${JAN.w}:${JAN.h}[m]`,
    `[g][m]alphamerge[gm]`,
    `[0:v][gm]overlay=${JAN.gx}:${JAN.gy}:format=auto,fps=${FPS},${exprCamera(pts)},format=yuv420p[v]`,
  ].join(';');
  const script = join(TMP, 'grafo-painel-' + unico() + '.txt');
  writeFileSync(script, grafo);
  ffmpeg(['-loop', '1', '-framerate', String(FPS), '-i', join(CACHE, 'janela.png'), '-i', arq, '-loop', '1', '-i', join(CACHE, 'mascara-painel.png'),
    ...scriptGrafo(script), '-map', '[v]', '-t', dur.toFixed(3), ...SAIDA_H264, saida]);
  return saida;
}

// ---------------------------------------------------------------- 3) CELULAR na mão
export async function celular({ entrada, saida, zooms = [], min = 0, entrada_mao = true }) {
  await prepararImagens();
  const { arq, dur } = normalizar(entrada, 'celular', Number(min));
  const base = { cx: W / 2, cy: H / 2 + 20, z: 1.0 };
  const s = TELA.w / 390;
  const mapa = (r) => ({ x: TELA.x + r.x * s, y: TELA.y + r.y * s, w: r.w * s, h: r.h * s });
  const pts = estadosDeZooms(zooms, base, mapa, dur, 1.6);
  // aproximação lenta contínua + leve balanço (mão humana), como nos planos de produto
  const fim = pts[pts.length - 1];
  if (fim.t < dur) pts.push({ ...fim, t: dur });
  const extra = {
    dy: (T) => `6*sin(2*PI*${T}/5.5)`,
    dx: (T) => `4*sin(2*PI*${T}/7.3)`,
    a: (T) => `0.010*sin(2*PI*${T}/6.4)`,
  };
  const subida = entrada_mao ? `if(lt(t,0.9),760*pow(1-t/0.9,3),0)` : '0';
  const grafo = [
    `[2:v]scale=${TELA.w}:${TELA.h}:flags=lanczos,format=rgba[t]`,
    `[3:v]format=gray,scale=${TELA.w}:${TELA.h}[m]`,
    `[t][m]alphamerge[tm]`,
    `[1:v]format=rgba[mf]`,
    `[mf][tm]overlay=${TELA.x}:${TELA.y}:format=auto[g1]`,
    `[g1][4:v]overlay=0:0:format=auto[grupo]`,
    `[0:v][grupo]overlay=x=0:y='${subida}':eval=frame:format=auto,fps=${FPS},${exprCamera(pts, extra)},format=yuv420p[v]`,
  ].join(';');
  const script = join(TMP, 'grafo-celular-' + unico() + '.txt');
  writeFileSync(script, grafo);
  ffmpeg(['-loop', '1', '-framerate', String(FPS), '-i', join(CACHE, 'fundo.png'),
    '-loop', '1', '-framerate', String(FPS), '-i', join(CACHE, 'mao-fundo.png'),
    '-i', arq,
    '-loop', '1', '-i', join(CACHE, 'mascara-tela.png'),
    '-loop', '1', '-framerate', String(FPS), '-i', join(CACHE, 'mao-frente.png'),
    ...scriptGrafo(script), '-map', '[v]', '-t', dur.toFixed(3), ...SAIDA_H264, saida]);
  return saida;
}

// ---------------------------------------------------------------- cursor para as gravações (addInitScript)
// Seta branca com contorno escuro + anel de clique na cor primária (no estilo dos vídeos de referência).
export function cursorInit() {
  const cor = TEMA.primaria;
  return `(() => {
    const instalar = () => {
      if (document.getElementById('__cursor')) return;
      const st = document.createElement('style');
      st.textContent = '#__cursor{position:fixed;left:0;top:0;width:30px;height:30px;pointer-events:none;z-index:2147483647;transform:translate(-200px,-200px);transition:none}' +
        '#__cursor svg{filter:drop-shadow(0 3px 5px rgba(20,26,51,.35))}' +
        '.__anel{position:fixed;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:3px solid ${cor};pointer-events:none;z-index:2147483646;animation:__anel .55s ease-out forwards}' +
        '@keyframes __anel{to{transform:scale(3.4);opacity:0}}';
      document.documentElement.appendChild(st);
      const c = document.createElement('div'); c.id = '__cursor';
      c.innerHTML = '<svg width="30" height="30" viewBox="0 0 24 24"><path d="M4 2.5l15 8.6-6.6 1.6-3 6.3z" fill="#fff" stroke="#141A33" stroke-width="1.6" stroke-linejoin="round"/></svg>';
      document.documentElement.appendChild(c);
      addEventListener('mousemove', (e) => { c.style.transform = 'translate(' + (e.clientX - 4) + 'px,' + (e.clientY - 2) + 'px)'; }, true);
      addEventListener('mousedown', (e) => { const a = document.createElement('div'); a.className = '__anel'; a.style.left = e.clientX + 'px'; a.style.top = e.clientY + 'px'; document.documentElement.appendChild(a); setTimeout(() => a.remove(), 700); c.firstChild.style.transform = 'scale(.85)'; }, true);
      addEventListener('mouseup', () => { c.firstChild.style.transform = ''; }, true);
    };
    if (document.documentElement) instalar(); else addEventListener('DOMContentLoaded', instalar);
  })();`;
}

// Marca zooms durante a gravação: chame iniciar() logo após context.newPage() (o vídeo começa ali)
// e zoom(locator, segundos) no momento em que a narração cita o elemento; depois espere `segundos`.
// Gera o JSON aceito por --zooms (coordenadas já na escala da gravação).
export function marcador(arquivo) {
  let t0 = Date.now();
  const lista = [];
  return {
    iniciar() { t0 = Date.now(); },
    async zoom(locator, segundos = 2.5, folga = 40) {
      const bx = await locator.boundingBox();
      if (!bx) return;
      const de = (Date.now() - t0) / 1000;
      lista.push({ de: +(de + 0.1).toFixed(2), ate: +(de + segundos).toFixed(2), x: Math.round(bx.x - folga), y: Math.round(bx.y - folga), w: Math.round(bx.width + 2 * folga), h: Math.round(bx.height + 2 * folga) });
    },
    salvar() { writeFileSync(arquivo, JSON.stringify(lista, null, 1)); return lista; },
  };
}

// Indicador de toque para o celular (cenas 4 e 7): círculo translúcido que aparece no toque e some.
export function toqueInit() {
  const cor = TEMA.primaria;
  return `(() => {
    const instalar = () => {
      if (document.getElementById('__toque_css')) return;
      const st = document.createElement('style'); st.id = '__toque_css';
      st.textContent = '.__toque{position:fixed;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;background:rgba(20,26,51,.22);box-shadow:0 0 0 2px rgba(255,255,255,.9),0 0 0 5px ${cor}55;pointer-events:none;z-index:2147483647;animation:__toque .6s ease-out forwards}' +
        '@keyframes __toque{0%{transform:scale(.6);opacity:1}60%{transform:scale(1);opacity:1}100%{transform:scale(1.25);opacity:0}}';
      document.documentElement.appendChild(st);
      const mostra = (x, y) => { const d = document.createElement('div'); d.className = '__toque'; d.style.left = x + 'px'; d.style.top = y + 'px'; document.documentElement.appendChild(d); setTimeout(() => d.remove(), 700); };
      addEventListener('pointerdown', (e) => mostra(e.clientX, e.clientY), true);
    };
    if (document.documentElement) instalar(); else addEventListener('DOMContentLoaded', instalar);
  })();`;
}

// ---------------------------------------------------------------- linha de comando
const ehPrincipal = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (ehPrincipal) {
  const [cmd, ...resto] = process.argv.slice(2);
  const op = {};
  for (let i = 0; i < resto.length; i += 2) op[resto[i].replace(/^--/, '')] = resto[i + 1];
  if (op.zooms) op.zooms = JSON.parse(readFileSync(op.zooms, 'utf8'));
  const acoes = { cartela, painel, celular, imagens: prepararImagens };
  if (!acoes[cmd]) {
    console.error('Uso: node estilo.mjs <cartela|painel|celular|imagens> [--opções]  (veja o cabeçalho do arquivo)');
    process.exit(1);
  }
  await acoes[cmd](op);
  if (op.saida) console.log('Gerado:', op.saida, '(' + duracao(op.saida).toFixed(2) + ' s)');
}
