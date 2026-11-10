/*
 * Montagem do teaser VERTICAL (1080x1920) a partir das cenas de gravar-teaser.mjs: cartão de abertura com a pergunta, três passos com
 * legenda grande (a maioria assiste mudo no WhatsApp), cartão final com a oferta, música, sons de toque e entrada/saída.
 *
 * Uso:  node e2e/montar-teaser.mjs [pasta-das-cenas] [pasta-de-saida]     (padrões: %TEMP%/temandei-teaser e video-tutorial/teaser)
 * Saída: teaser-vertical.mp4 (H.264 + AAC, abaixo de 16 MB, uns 30 s)
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { FONTES } from './video-estilo/estilo.mjs';
import { renderFx, musica, entrada, saida as somSaida, escreverWav, SR } from './sons-video.mjs';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TMP = resolve(process.argv[2] ?? join(tmpdir(), 'temandei-teaser'));
const SAIDA = resolve(process.argv[3] ?? join(raiz, 'video-tutorial', 'teaser'));
mkdirSync(SAIDA, { recursive: true });
const W = 1080, H = 1920, FPS = 30, X = 0.3;
const TELA = { w: 729, h: 1580, x: 176, y: 250, r: 54 };   // a gravação (540x1170) escalada; sobra o alto para a legenda
const cenas = JSON.parse(readFileSync(join(TMP, 'teaser.json'), 'utf8'));

const ff = (args) => {
  for (let t = 1; ; t++) {
    const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-threads', '2', ...args], { stdio: 'inherit' });
    if (r.status === 0) return;
    if (t >= 5) throw new Error('ffmpeg falhou: ' + args.slice(0, 8).join(' '));
    spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},8000)']); // pouca RAM: tenta de novo
  }
};

// ------------------------------------------------------------------ 1) imagens fixas (HTML -> PNG)
const COR = { fundo: '#F4F5FA', texto: '#1F2133', primaria: '#0013B7', suave: '#E6E8FB', muted: '#565A74' };
const BASE = `${FONTES}
  *{box-sizing:border-box}html,body{margin:0}body{font-family:Roboto,system-ui,sans-serif;color:${COR.texto};position:relative;overflow:hidden}
  .b{position:absolute;border-radius:50%;filter:blur(120px)}
  .b1{width:980px;height:900px;left:-300px;top:-300px;background:${COR.suave};opacity:.8}
  .b2{width:900px;height:800px;right:-320px;bottom:-300px;background:#CDD2F8;opacity:.55}
  .b3{width:620px;height:520px;left:45%;top:-260px;background:${COR.primaria};opacity:.14}
  .marca{font:800 64px/1 'Plus Jakarta Sans',Roboto,sans-serif;letter-spacing:-0.045em}.marca i{font-style:normal;color:${COR.primaria}}
  .logo{display:flex;align-items:center;gap:16px}.logo svg{width:76px;height:76px}`;
const LOGO = readFileSync(join(raiz, 'frontend', 'projects', 'office-app', 'public', 'icon.svg'), 'utf8');
const marca = (px = 64) => `<div class="logo">${LOGO}<span class="marca" style="font-size:${px}px"><i>Te</i>Mandei</span></div>`;
const FUNDO = '<div class="b b1"></div><div class="b b2"></div><div class="b b3"></div>';

const paginas = {
  fundo: { w: W, h: H, transp: false, html: `<body style="width:${W}px;height:${H}px;background:${COR.fundo}">${FUNDO}</body>` },
  // o aro escuro do aparelho e a sombra são só o "box-shadow" de uma caixa transparente na posição da tela: o miolo continua vazio
  moldura: { w: W, h: H, transp: true, html: `<body style="width:${W}px;height:${H}px;background:transparent"><div style="position:absolute;left:${TELA.x}px;top:${TELA.y}px;width:${TELA.w}px;height:${TELA.h}px;border-radius:${TELA.r}px;box-shadow:0 0 0 12px #14161F,0 0 0 14px #3A3F52,0 40px 90px rgba(27,34,80,.28)"></div></body>` },
  mascara: { w: TELA.w, h: TELA.h, transp: false, html: `<body style="width:${TELA.w}px;height:${TELA.h}px;background:#000"><div style="width:${TELA.w}px;height:${TELA.h}px;background:#fff;border-radius:${TELA.r}px"></div></body>` },
  abertura: { w: W, h: H, transp: false, html: `<body style="width:${W}px;height:${H}px;background:${COR.fundo}">${FUNDO}
    <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:64px;padding:0 96px;text-align:center">
      ${marca(60)}
      <div style="font:500 40px/1.2 Roboto;color:${COR.primaria};letter-spacing:.02em">Pergunta rápida para quem é contador</div>
      <h1 style="margin:0;font:500 104px/1.08 Roboto;letter-spacing:-2px;text-wrap:balance">Quantas vezes você já cobrou o mesmo documento <span style="color:${COR.primaria}">no WhatsApp?</span></h1>
    </div></body>` },
  final: { w: W, h: H, transp: false, html: `<body style="width:${W}px;height:${H}px;background:${COR.fundo}">${FUNDO}
    <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:52px;padding:0 90px;text-align:center">
      ${marca(96)}
      <h1 style="margin:0;font:500 112px/1.05 Roboto;letter-spacing:-2.5px">30 dias grátis</h1>
      <div style="font:400 50px/1.3 Roboto;color:${COR.muted}">5 vagas de escritório fundador<br>50% de desconto por 12 meses</div>
      <div style="margin-top:20px;padding:30px 64px;border-radius:999px;background:${COR.texto};color:#fff;font:500 56px/1 Roboto">temandei.com.br</div>
      <div style="font:400 38px/1.3 Roboto;color:${COR.muted}">Para escritórios de contabilidade</div>
    </div></body>` },
};
const legendas = [
  ['1', 'Você pede os documentos por um link'],
  ['2', 'O cliente envia pelo celular, sem senha'],
  ['3', 'Você recebe tudo e baixa o ZIP'],
];
legendas.forEach(([n, texto], i) => {
  paginas['legenda' + (i + 1)] = { w: W, h: 240, transp: true, html: `<body style="width:${W}px;height:240px;background:transparent">
    <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:28px;padding:0 70px">
      <div style="flex:none;width:92px;height:92px;border-radius:50%;background:${COR.primaria};color:#fff;font:700 54px/92px 'Plus Jakarta Sans',Roboto;text-align:center">${n}</div>
      <div style="font:500 58px/1.12 Roboto;letter-spacing:-1px;text-align:left;max-width:800px">${texto}</div>
    </div></body>` };
});

async function gerarImagens() {
  const b = await chromium.launch({ channel: 'chromium' });
  for (const [nome, p] of Object.entries(paginas)) {
    const pg = await b.newPage({ viewport: { width: p.w, height: p.h } });
    await pg.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${BASE}</style></head>${p.html}</html>`, { waitUntil: 'load' });
    await pg.evaluate(() => document.fonts.ready);
    await pg.screenshot({ path: join(TMP, nome + '.png'), omitBackground: p.transp });
    await pg.close();
  }
  await b.close();
}

// ------------------------------------------------------------------ 2) peças (cada uma vira um mp4 de vídeo, sem áudio)
/** Cena do celular: fundo + a gravação com cantos arredondados + aro do aparelho + legenda. ini/fim cortam; vel acelera. */
function peçaCena(id, { arq, ini, fim, vel = 1, legenda }) {
  const trecho = fim - ini, dur = trecho / vel, saida = join(TMP, `peca-${id}.mp4`);
  const g = [
    `[1:v]setpts=(PTS-STARTPTS)/${vel},fps=${FPS},scale=${TELA.w}:${TELA.h}:flags=lanczos,format=yuva420p[v]`,
    `[2:v]scale=${TELA.w}:${TELA.h},format=gray[m]`,
    `[v][m]alphamerge[vm]`,
    `[0:v][vm]overlay=${TELA.x}:${TELA.y}:shortest=1[a]`,
    `[a][3:v]overlay=0:0[b]`,
    `[4:v]format=rgba,fade=t=in:st=0.3:d=0.3:alpha=1,fade=t=out:st=${(dur - 0.5).toFixed(2)}:d=0.3:alpha=1[l]`,
    `[b][l]overlay=0:0,format=yuv420p[out]`,
  ].join(';');
  const gf = join(TMP, `grafo-${id}.txt`);
  writeFileSync(gf, g);
  ff(['-loop', '1', '-framerate', String(FPS), '-t', dur.toFixed(3), '-i', join(TMP, 'fundo.png'),
    '-ss', ini.toFixed(3), '-t', trecho.toFixed(3), '-i', arq,
    '-loop', '1', '-t', dur.toFixed(3), '-i', join(TMP, 'mascara.png'),
    '-loop', '1', '-t', dur.toFixed(3), '-i', join(TMP, 'moldura.png'),
    '-loop', '1', '-t', dur.toFixed(3), '-i', join(TMP, legenda + '.png'),
    '-/filter_complex', gf, '-map', '[out]', '-t', dur.toFixed(3), '-r', String(FPS), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-threads', '2', '-pix_fmt', 'yuv420p', '-an', saida]);
  return { id, arq: saida, dur };
}
/** Cartão (imagem parada) com entrada e saída suaves. */
function peçaCartao(id, png, dur) {
  const saida = join(TMP, `peca-${id}.mp4`);
  ff(['-loop', '1', '-framerate', String(FPS), '-t', dur.toFixed(3), '-i', join(TMP, png + '.png'),
    '-vf', `fade=t=in:st=0:d=0.35,fade=t=out:st=${(dur - 0.3).toFixed(2)}:d=0.3,format=yuv420p`,
    '-r', String(FPS), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-threads', '2', '-pix_fmt', 'yuv420p', '-an', saida]);
  return { id, arq: saida, dur };
}

// ------------------------------------------------------------------ 3) montagem
await gerarImagens();
const A = cenas.A, B = cenas.B, C = cenas.C;
// cortes (s) e velocidade de cada cena; os toques gravados são reposicionados com a mesma conta
// Narração (um único arquivo, ~27,6 s) posta a NARR_ATRASO s do começo. Frases dela (tempo no arquivo): pergunta 0–3,0 · link 3,5–6,2 ·
// "escolhe cliente, modelo" 6,6–9,8 · cliente abre e envia 10,2–13,0 · sem senha 13,4–15,0 · acompanha/aceita/ZIP 15,5–20,4 · "TeMandei" 20,7 ·
// oferta 21,7–24,8 · endereço 25,3–27,6. As cenas são esticadas/encurtadas para trocar nos pontos abaixo (instantes no vídeo, em s).
const NARRACAO = resolve(process.argv[4] ?? join(raiz, 'video-tutorial', 'opcoes-audio', 'video-vertical.wav'));
const NARR_ATRASO = 0.5;
const CORTE = { A: 3.6, B: 10.45, C: 15.7, final: 22.55 };   // quando cada peça começa
const dur = { abertura: CORTE.A + X, A: CORTE.B - CORTE.A + X, B: CORTE.C - CORTE.B + X, C: CORTE.final - CORTE.C + X, final: 7.4 };
const velPara = (id, ini, fim) => (fim - ini) / dur[id];
const lim = (cena, fim) => Math.min(cena.dur, fim);
const plano = [
  { tipo: 'cartao', id: 'abertura', png: 'abertura', dur: dur.abertura },
  { tipo: 'cena', id: 'A', cena: A, ini: 0.35, fim: lim(A, 9.6), legenda: 'legenda1' },
  { tipo: 'cena', id: 'B', cena: B, ini: 0.35, fim: lim(B, 7.1), legenda: 'legenda2' },
  { tipo: 'cena', id: 'C', cena: C, ini: 0.4, fim: lim(C, 10.8), legenda: 'legenda3' },
  { tipo: 'cartao', id: 'final', png: 'final', dur: dur.final },
];
for (const p of plano) if (p.tipo === 'cena') p.vel = velPara(p.id, p.ini, p.fim);
const pecas = plano.map((p) => (p.tipo === 'cartao' ? peçaCartao(p.id, p.png, p.dur) : peçaCena(p.id, { arq: p.cena.mp4, ini: p.ini, fim: p.fim, vel: p.vel, legenda: p.legenda })));

// linha do tempo (cada transição encurta X)
let t = 0;
pecas.forEach((p, i) => { p.inicio = t; t += p.dur - (i < pecas.length - 1 ? X : 0); });
const total = t;
console.log(`Duração do teaser: ${total.toFixed(1)} s`);

// vídeo com transições
{
  let g = '', ant = '[0:v]', acum = pecas[0].dur;
  for (let i = 1; i < pecas.length; i++) {
    const sai = i === pecas.length - 1 ? '[v]' : `[x${i}]`;
    g += `${ant}[${i}:v]xfade=transition=fade:duration=${X}:offset=${(acum - X).toFixed(3)}${sai};`;
    acum += pecas[i].dur - X; ant = sai;
  }
  const gf = join(TMP, 'grafo-juntar.txt');
  writeFileSync(gf, g.replace(/;$/, ''));
  ff([...pecas.flatMap((p) => ['-i', p.arq]), '-/filter_complex', gf, '-map', '[v]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-maxrate', '4M', '-bufsize', '8M', '-threads', '2', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-an', join(TMP, 'teaser-sem-audio.mp4')]);
}

// áudio: toques (nos mesmos instantes da imagem), música 3, entrada e saída B
const eventos = [];
for (const p of plano.filter((x) => x.tipo === 'cena')) {
  const peca = pecas.find((x) => x.id === p.id);
  for (const e of p.cena.sons) if (e.t >= p.ini && e.t <= p.fim) eventos.push({ tipo: e.tipo, t: peca.inicio + (e.t - p.ini) / p.vel });
}
console.log(`Toques: ${eventos.length}`);
const fx = join(TMP, 'fx.wav'), mus = join(TMP, 'musica.wav'), cart = join(TMP, 'cartoes.wav');
escreverWav(fx, [renderFx(eventos, total)]);
const m = musica(3, total);
escreverWav(mus, [m.L, m.R]);
{
  const L = new Float32Array(Math.ceil(total * SR)), R = new Float32Array(L.length);
  const poe = (som, ts) => { const o = Math.round(ts * SR); for (let i = 0; i < som.L.length && o + i < L.length; i++) { L[o + i] += som.L[i]; R[o + i] += som.R[i]; } };
  poe(entrada('B'), 0.15);
  poe(somSaida('B'), total - 1.9);   // depois que a voz termina, sobre o cartão final
  escreverWav(cart, [L, R]);
}
if (!existsSync(NARRACAO)) throw new Error('Narração não encontrada: ' + NARRACAO);
const atrasoMs = Math.round(NARR_ATRASO * 1000);
// voz em destaque; música e toques abaixo dela; a voz ganha um respiro de 0,25 s no fim
const g = '[0:a]aresample=48000,pan=stereo|c0=c0|c1=c0,volume=0.7[fx];[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.28[mu];'
  + '[2:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.7[ca];'
  + `[3:a]aresample=48000,pan=stereo|c0=c0|c1=c0,highpass=f=70,adelay=${atrasoMs}|${atrasoMs},volume=1.0[voz];`
  + '[fx][mu][ca][voz]amix=inputs=4:normalize=0:duration=longest[a]';
const gaf = join(TMP, 'grafo-audio.txt');
writeFileSync(gaf, g);
const pre = join(TMP, 'audio-pre.wav');
ff(['-i', fx, '-i', mus, '-i', cart, '-i', NARRACAO, '-/filter_complex', gaf, '-map', '[a]', '-ar', '48000', pre]);
// volume do conjunto -> ganho fixo até -16 LUFS (sem loudnorm dinâmico, que levantaria o começo)
const medida = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', pre, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
const integrado = Number([...medida.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop()?.[1]);
const ganho = Number.isFinite(integrado) ? -16 - integrado : 0;
console.log(`Volume: ${integrado.toFixed(1)} LUFS -> ganho de ${ganho.toFixed(1)} dB`);
const audio = join(TMP, 'audio-final.wav');
ff(['-i', pre, '-af', `volume=${ganho.toFixed(2)}dB,alimiter=limit=0.84:level=disabled`, '-ar', '48000', audio]);

const final = join(SAIDA, 'teaser-vertical.mp4');
ff(['-i', join(TMP, 'teaser-sem-audio.mp4'), '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', final]);
writeFileSync(join(SAIDA, 'linha-do-tempo.json'), JSON.stringify({ total, pecas: pecas.map((p) => ({ id: p.id, inicio: +p.inicio.toFixed(2), dur: +p.dur.toFixed(2) })) }, null, 1));
console.log('Gerado: ' + final);
