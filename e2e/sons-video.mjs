/*
 * Sons do vídeo de tutorial, todos sintetizados aqui (sem amostras de terceiros, portanto sem direitos autorais):
 *   - efeitos de interface: clique do mouse, toque no celular, teclas, espaço, Enter (renderFx)
 *   - música instrumental de fundo, 3 estilos (musica)
 *   - sons de entrada e de saída para as cartelas com o logotipo, 3 opções cada (entrada, saida)
 *
 * Uso (linha de comando):
 *   node e2e/sons-video.mjs opcoes <pasta>    grava as opções para ouvir: música (mp3) e entrada/saída (wav)
 *   node e2e/sons-video.mjs fx-teste <saida.wav>   uma amostra dos cliques e das teclas
 * Usado por montar-video.mjs (renderFx, musica, entrada, saida, escreverWav).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SR = 48000;
const TAU = 2 * Math.PI;

// ------------------------------------------------------------------ base
const mulberry = (semente) => () => {
  semente = (semente + 0x6d2b79f5) | 0;
  let t = Math.imul(semente ^ (semente >>> 15), 1 | semente);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const N = (s) => Math.max(1, Math.round(s * SR));
const zeros = (s) => new Float32Array(N(s));
const pico = (x) => { let p = 0; for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i])); return p; };
const norm = (x, alvo = 1) => { const p = pico(x) || 1; for (let i = 0; i < x.length; i++) x[i] *= alvo / p; return x; };
const soma = (...xs) => { const y = new Float32Array(Math.max(...xs.map((x) => x.length))); for (const x of xs) for (let i = 0; i < x.length; i++) y[i] += x[i]; return y; };
const ganho = (x, g) => { for (let i = 0; i < x.length; i++) x[i] *= g; return x; };

/** mistura `src` em `dst` a partir do instante t (s) */
function misturar(dst, src, t, g = 1) {
  const o = Math.round(t * SR);
  for (let i = 0; i < src.length; i++) { const j = o + i; if (j >= 0 && j < dst.length) dst[j] += src[i] * g; }
}
/** mistura em estéreo: pan de -1 (esquerda) a 1 (direita), lei de potência constante */
function misturarPan(L, R, src, t, g, pan = 0) {
  const a = (pan + 1) * Math.PI / 4;
  misturar(L, src, t, g * Math.cos(a));
  misturar(R, src, t, g * Math.sin(a));
}

function biquad(x, tipo, f, q = 0.707) {
  const w = TAU * Math.min(f, SR * 0.45) / SR, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q);
  let b0, b1, b2;
  if (tipo === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
  else if (tipo === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
  else { b0 = al; b1 = 0; b2 = -al; }
  const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

function osc(tipo, f, seg, fase = 0) {
  const n = N(seg), y = new Float32Array(n), d = f / SR;
  let p = fase;
  for (let i = 0; i < n; i++) {
    y[i] = tipo === 'sine' ? Math.sin(TAU * p) : tipo === 'tri' ? 4 * Math.abs(p - Math.floor(p + 0.5)) - 1 : 2 * (p - Math.floor(p + 0.5));
    p += d;
  }
  return y;
}
/** envelope: ataque a, sustentação até `seg - r`, liberação r (todos em segundos), curva exponencial suave */
function adsr(seg, a, r, nivel = 1) {
  const n = N(seg), e = new Float32Array(n), na = Math.max(1, N(a)), nr = Math.max(1, N(r));
  for (let i = 0; i < n; i++) {
    let v = nivel;
    if (i < na) v *= Math.sin((i / na) * Math.PI / 2);
    const resta = n - i;
    if (resta < nr) v *= Math.sin((resta / nr) * Math.PI / 2);
    e[i] = v;
  }
  return e;
}
const vezes = (x, e) => { const n = Math.min(x.length, e.length), y = new Float32Array(x.length); for (let i = 0; i < n; i++) y[i] = x[i] * e[i]; return y; };

/** corda dedilhada (Karplus-Strong) */
function pluck(f, seg, rnd, amortece = 0.9965) {
  const n = N(seg), L = Math.max(2, Math.round(SR / f)), buf = new Float32Array(L);
  for (let i = 0; i < L; i++) buf[i] = rnd() * 2 - 1;
  for (let k = 0; k < 2; k++) for (let i = 0; i < L; i++) buf[i] = (buf[i] + buf[(i + 1) % L]) * 0.5; // tira o brilho áspero
  const y = new Float32Array(n);
  let idx = 0;
  for (let i = 0; i < n; i++) {
    const a = buf[idx], b = buf[(idx + 1) % L];
    buf[idx] = (a + b) * 0.5 * amortece;
    y[i] = a; idx = (idx + 1) % L;
  }
  return norm(y, 0.9);
}
/** sino / piano elétrico por FM */
function fm(f, razao, indice, seg, tauAmp, tauInd) {
  const n = N(seg), y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR, I = indice * Math.exp(-t / tauInd);
    y[i] = Math.sin(TAU * f * t + I * Math.sin(TAU * f * razao * t)) * Math.exp(-t / tauAmp);
  }
  // ataque de 3 ms para não estalar
  for (let i = 0; i < Math.min(n, N(0.003)); i++) y[i] *= i / N(0.003);
  return y;
}
const sino = (f, seg = 2, tau = 0.9) => fm(f, 3.5, 2.2, seg, tau, 0.35);
const epiano = (f, seg = 1.4) => soma(fm(f, 1, 1.3, seg, 0.7, 0.25), ganho(fm(f, 7, 0.9, seg, 0.12, 0.08), 0.22));
const pad = (f, seg) => {
  const s = soma(osc('tri', f * 0.996, seg), osc('tri', f, seg, 0.3), osc('tri', f * 1.004, seg, 0.6), ganho(osc('sine', f * 0.5, seg), 0.6));
  return biquad(vezes(s, adsr(seg, Math.min(1.1, seg * 0.35), Math.min(1.6, seg * 0.45), 0.33)), 'lp', 1300, 0.6);
};
/** envelope de decaimento exponencial (constante de tempo tau, em s) */
function decaimento(seg, tau) { const e = zeros(seg); for (let i = 0; i < e.length; i++) e[i] = Math.exp(-i / SR / tau); return e; }
function ruido(seg, rnd) { const y = zeros(seg); for (let i = 0; i < y.length; i++) y[i] = rnd() * 2 - 1; return y; }

/** reverberação simples (Schroeder): `off` muda os atrasos para o canal direito soar diferente */
function reverb(x, mistura = 0.22, off = 0) {
  const atrasos = [1557, 1617, 1491, 1422, 1277, 1356].map((d) => Math.round((d + off) * SR / 44100));
  const fb = 0.84, saida = new Float32Array(x.length);
  for (const d of atrasos) {
    const linha = new Float32Array(d); let idx = 0, lp = 0;
    for (let i = 0; i < x.length; i++) {
      const v = linha[idx]; lp = lp * 0.35 + v * 0.65;
      linha[idx] = x[i] + lp * fb; saida[i] += v / atrasos.length * 2.2; idx = (idx + 1) % d;
    }
  }
  let y = saida;
  for (const d of [225, 556].map((v) => Math.round((v + off) * SR / 44100))) {
    const linha = new Float32Array(d), z = new Float32Array(y.length); let idx = 0;
    for (let i = 0; i < y.length; i++) { const v = linha[idx]; linha[idx] = y[i] + v * 0.5; z[i] = v - 0.5 * y[i]; idx = (idx + 1) % d; }
    y = z;
  }
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] * (1 - mistura * 0.5) + y[i] * mistura;
  return out;
}

export function escreverWav(arquivo, canais) {
  const n = canais[0].length, nc = canais.length, dados = Buffer.alloc(n * nc * 2);
  for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) {
    const v = Math.max(-1, Math.min(1, canais[c][i]));
    dados.writeInt16LE(Math.round(v * 32767), (i * nc + c) * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + dados.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(nc, 22);
  h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * nc * 2, 28); h.writeUInt16LE(nc * 2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(dados.length, 40);
  writeFileSync(arquivo, Buffer.concat([h, dados]));
}

// ------------------------------------------------------------------ efeitos de interface
let _fx = null;
function amostrasFx() {
  if (_fx) return _fx;
  const r = mulberry(2026);
  const clique = (f, q, tauRuido, graveHz, graveTau, durMs) => {
    const n = N(durMs / 1000), ru = new Float32Array(n), grave = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      ru[i] = (r() * 2 - 1) * Math.exp(-t / tauRuido);
      grave[i] = Math.sin(TAU * graveHz * t * (1 - 0.35 * Math.min(1, t / 0.02))) * Math.exp(-t / graveTau);
    }
    return norm(soma(ganho(norm(biquad(ru, 'bp', f, q)), 1), ganho(grave, 0.55)), 1);
  };
  const tecla = (f, grave, tauGrave) => clique(f, 1.4, 0.0016, grave, tauGrave, 55);
  _fx = {
    down: [0, 1, 2].map((k) => clique(2300 + k * 180, 1.1, 0.0018, 150 - k * 8, 0.013, 70)),
    up: [0, 1, 2].map((k) => ganho(clique(3300 + k * 200, 1.3, 0.0011, 260, 0.006, 40), 0.8)),
    toque: [0, 1].map((k) => norm(soma(
      biquad(vezes(ruido(0.05, r), decaimento(0.05, 0.006)), 'lp', 1700),
      ganho(vezes(osc('sine', 150 - k * 12, 0.06), decaimento(0.06, 0.016)), 0.7),
    ), 1)),
    tecla: [0, 1, 2, 3, 4, 5].map((k) => tecla(1700 + k * 230, 210 + k * 22, 0.011)),
    espaco: [0, 1].map((k) => tecla(1200, 130 - k * 6, 0.02)),
    enter: [tecla(1500, 120, 0.024)],
  };
  return _fx;
}
const NIVEL_FX = { down: 0.30, up: 0.13, toque: 0.30, tecla: 0.2, espaco: 0.24, enter: 0.3 };

/** eventos: [{t, tipo: 'down'|'up'|'toque'|'tecla'|'espaco'|'enter'}] (t em segundos) → trilha mono com a duração dada */
export function renderFx(eventos, duracao, nivel = Number(process.env.FX_NIVEL ?? 1)) {
  const out = zeros(duracao), am = amostrasFx(), r = mulberry(99);
  for (const e of eventos) {
    const lista = am[e.tipo];
    if (!lista) continue;
    const s = lista[Math.floor(r() * lista.length)];
    misturar(out, s, e.t - 0.004, NIVEL_FX[e.tipo] * nivel * (0.85 + r() * 0.3));
  }
  return out;
}

// ------------------------------------------------------------------ música instrumental (3 estilos)
const ESTILOS = {
  1: { nome: 'manha-leve', bpm: 92 },
  2: { nome: 'ambiente-calmo', bpm: 70 },
  3: { nome: 'corporativo-leve', bpm: 108 },
};
export const nomeMusica = (k) => ESTILOS[k]?.nome;

/** devolve {L, R}: música estéreo com a duração pedida (loop de 4 compassos), normalizada em -3 dBFS */
export function musica(estilo, segundos) {
  const e = ESTILOS[estilo];
  if (!e) throw new Error('estilo de música inexistente: ' + estilo);
  const r = mulberry(100 + estilo), L = zeros(segundos + 4), R = zeros(segundos + 4);
  const beat = 60 / e.bpm, compasso = beat * 4;
  const nComp = Math.ceil(segundos / compasso) + 1;
  const acordes = {
    1: [{ b: 36, t: [60, 64, 67, 72] }, { b: 43, t: [59, 62, 67, 71] }, { b: 45, t: [60, 64, 69, 72] }, { b: 41, t: [60, 65, 69, 72] }],
    2: [{ b: 41, t: [53, 57, 60, 64] }, { b: 38, t: [50, 57, 60, 65] }, { b: 46, t: [58, 62, 65, 69] }, { b: 36, t: [55, 60, 64, 67] }],
    3: [{ b: 43, t: [55, 59, 62, 67] }, { b: 38, t: [57, 62, 66, 69] }, { b: 40, t: [55, 59, 64, 67] }, { b: 36, t: [55, 60, 64, 67] }],
  }[estilo];
  const penta = { 1: [72, 74, 76, 79, 81], 2: [65, 67, 69, 72, 74, 77], 3: [79, 81, 83, 86, 88] }[estilo];

  for (let c = 0; c < nComp; c++) {
    const t0 = c * compasso, ac = acordes[c % 4], intro = c < 2;
    if (estilo === 1) {
      // pad suave + arpejo de cordas dedilhadas + baixo em cada 2 tempos
      ac.t.slice(0, 3).forEach((m, i) => misturarPan(L, R, pad(mtof(m - 12), compasso + 0.6), t0 - 0.2, 0.22, (i - 1) * 0.5));
      const padrao = [0, 1, 2, 3, 2, 1, 2, 1];
      padrao.forEach((idx, k) => {
        if (r() < 0.12 && !intro) return;
        const acento = k % 4 === 0 ? 1 : 0.7;
        misturarPan(L, R, pluck(mtof(ac.t[idx]), 1.1, r), t0 + k * beat / 2, 0.34 * acento * (0.9 + r() * 0.2), -0.35 + (idx % 2) * 0.7);
      });
      [0, 2.5].forEach((p) => misturarPan(L, R, vezes(osc('sine', mtof(ac.b), 0.7), adsr(0.7, 0.01, 0.5)), t0 + p * beat, 0.34, 0));
      if (!intro) for (let k = 0; k < 4; k++) if (r() < 0.5) misturarPan(L, R, sino(mtof(penta[Math.floor(r() * penta.length)]), 1.6, 0.5), t0 + k * beat + (r() < 0.4 ? beat / 2 : 0), 0.1, r() * 1.4 - 0.7);
    } else if (estilo === 2) {
      ac.t.forEach((m, i) => misturarPan(L, R, pad(mtof(m), compasso + 2.4), t0 - 0.8, 0.2, (i - 1.5) * 0.4));
      misturarPan(L, R, vezes(osc('sine', mtof(ac.b), compasso + 0.5), adsr(compasso + 0.5, 0.4, 0.8)), t0, 0.3, 0);
      if (!intro) for (let k = 0; k < 8; k++) if (r() < 0.32) misturarPan(L, R, epiano(mtof(penta[Math.floor(r() * penta.length)]), 2), t0 + k * beat / 2, 0.14, r() * 1.2 - 0.6);
    } else {
      ac.t.slice(1).forEach((m, i) => [0, 1.5, 3].forEach((p) => misturarPan(L, R, epiano(mtof(m - 12 + (i === 2 ? 12 : 0)), 0.8), t0 + p * beat, p === 0 ? 0.12 : 0.09, (i - 1) * 0.35)));
      const baixo = [0, 1.5, 2, 3.5];
      baixo.forEach((p) => misturarPan(L, R, biquad(vezes(soma(osc('sine', mtof(ac.b)), ganho(osc('tri', mtof(ac.b)), 0.4)), adsr(0.32, 0.005, 0.25)), 'lp', 600), t0 + p * beat, 0.34, 0));
      [0, 2].forEach((p) => { const n = N(0.2), k = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / SR; k[i] = Math.sin(TAU * (45 + 90 * Math.exp(-t / 0.03)) * t) * Math.exp(-t / 0.09); } misturarPan(L, R, k, t0 + p * beat, 0.3, 0); });
      for (let k = 0; k < 8; k++) if (k % 2 === 1) misturarPan(L, R, biquad(vezes(ruido(0.05, r), (() => { const e = zeros(0.05); for (let i = 0; i < e.length; i++) e[i] = Math.exp(-i / SR / 0.012); return e; })()), 'hp', 7000), t0 + k * beat / 2, 0.1, 0.4);
      [1, 3].forEach((p) => misturarPan(L, R, biquad(vezes(ruido(0.12, r), (() => { const e = zeros(0.12); for (let i = 0; i < e.length; i++) e[i] = Math.exp(-i / SR / 0.04); return e; })()), 'bp', 1900, 0.9), t0 + p * beat, 0.1, -0.2));
      if (!intro) for (let k = 0; k < 8; k++) if (r() < 0.28) misturarPan(L, R, sino(mtof(penta[Math.floor(r() * penta.length)]), 1.3, 0.35), t0 + k * beat / 2, 0.09, r() * 1.4 - 0.7);
    }
  }
  const out = [reverb(L, estilo === 2 ? 0.34 : 0.22, 0), reverb(R, estilo === 2 ? 0.34 : 0.22, 23)];
  const alvo = 0.7 / Math.max(pico(out[0]), pico(out[1]));
  out.forEach((c) => ganho(c, alvo));
  const n = N(segundos);
  const fim = out.map((c) => c.subarray(0, n));
  // fade de entrada (1,5 s) e de saída (3 s)
  fim.forEach((c) => { for (let i = 0; i < Math.min(n, N(1.5)); i++) c[i] *= i / N(1.5); for (let i = 0; i < Math.min(n, N(3)); i++) c[n - 1 - i] *= i / N(3); });
  return { L: fim[0], R: fim[1] };
}

// ------------------------------------------------------------------ entrada e saída (cartelas com o logotipo)
function varredura(seg, de, ate, rnd, pico_ = 1) {
  // ruído passa-faixa que sobe (ou desce) de frequência: soma de bandas com janelas gaussianas em sequência
  const bandas = 7, n = N(seg), y = new Float32Array(n), base = ruido(seg, rnd);
  for (let b = 0; b < bandas; b++) {
    const f = de * Math.pow(ate / de, b / (bandas - 1)), x = biquad(base, 'bp', f, 2.2), centro = (b / (bandas - 1)) * 0.8 + 0.1;
    for (let i = 0; i < n; i++) { const u = i / n, g = Math.exp(-Math.pow((u - centro) / 0.14, 2)); y[i] += x[i] * g; }
  }
  const env = adsr(seg, seg * 0.7, seg * 0.3);
  return ganho(norm(vezes(y, env)), pico_);
}
const acordeC = [60, 64, 67, 72];

/** opção: 'A' sino suave, 'B' brilho de notas, 'C' pop de aplicativo. Devolve estéreo de ~2,5 s */
export function entrada(op) {
  const r = mulberry(5), L = zeros(3), R = zeros(3);
  if (op === 'A') {
    misturarPan(L, R, varredura(0.6, 300, 3200, r), 0, 0.3, 0);
    [1047, 1568, 2637].forEach((f, i) => misturarPan(L, R, sino(f, 2.4, 1.0), 0.6 + i * 0.03, 0.2, (i - 1) * 0.5));
    misturarPan(L, R, vezes(osc('sine', 130, 0.5), adsr(0.5, 0.01, 0.4)), 0.58, 0.3, 0);
  } else if (op === 'B') {
    [72, 76, 79, 84, 88].forEach((m, i) => misturarPan(L, R, pluck(mtof(m), 1.2, r, 0.998), 0.05 + i * 0.095, 0.5, -0.5 + i * 0.25));
    misturarPan(L, R, sino(mtof(96), 2.2, 0.9), 0.5, 0.12, 0.3);
    acordeC.forEach((m, i) => misturarPan(L, R, pad(mtof(m), 2.4), 0.35, 0.2, (i - 1.5) * 0.4));
  } else {
    const sub = new Float32Array(N(0.6)); for (let i = 0; i < sub.length; i++) { const t = i / SR; sub[i] = Math.sin(TAU * (55 * t + 55 * t * t / 1.2 * 0.8)) * Math.min(1, t / 0.5) * (t > 0.45 ? Math.exp(-(t - 0.45) / 0.05) : 1); }
    misturarPan(L, R, sub, 0, 0.45, 0);
    misturarPan(L, R, epiano(mtof(79), 1.6), 0.52, 0.34, -0.25);
    misturarPan(L, R, epiano(mtof(84), 2.0), 0.64, 0.38, 0.25);
    misturarPan(L, R, sino(mtof(96), 1.6, 0.5), 0.64, 0.07, 0.4);
  }
  return { L: reverb(L, 0.2, 0), R: reverb(R, 0.2, 23) };
}
export function saida(op) {
  const r = mulberry(6), L = zeros(3), R = zeros(3);
  if (op === 'A') {
    [1568, 1047].forEach((f, i) => misturarPan(L, R, sino(f, 2.4, 0.9), i * 0.2, 0.22, i ? -0.3 : 0.3));
    misturarPan(L, R, varredura(0.8, 3200, 300, r), 0.5, 0.2, 0);
  } else if (op === 'B') {
    [88, 84, 79, 76, 72].forEach((m, i) => misturarPan(L, R, pluck(mtof(m), 1.2, r, 0.998), i * 0.11, 0.5, 0.5 - i * 0.25));
    acordeC.forEach((m, i) => misturarPan(L, R, pad(mtof(m - 12), 2.6), 0.4, 0.22, (i - 1.5) * 0.4));
  } else {
    misturarPan(L, R, epiano(mtof(84), 1.4), 0, 0.34, 0.25);
    misturarPan(L, R, epiano(mtof(79), 1.8), 0.13, 0.34, -0.25);
    const sub = new Float32Array(N(0.7)); for (let i = 0; i < sub.length; i++) { const t = i / SR; sub[i] = Math.sin(TAU * (110 * t - 55 * t * t / 0.7 * 0.5)) * Math.exp(-t / 0.22); }
    misturarPan(L, R, sub, 0.3, 0.4, 0);
  }
  return { L: reverb(L, 0.2, 0), R: reverb(R, 0.2, 23) };
}

// ------------------------------------------------------------------ linha de comando
const ehPrincipal = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (ehPrincipal) {
  const [cmd, alvo] = process.argv.slice(2);
  if (cmd === 'fx-teste') {
    const ev = [];
    let t = 0.2;
    for (let i = 0; i < 4; i++) { ev.push({ t, tipo: 'down' }, { t: t + 0.09, tipo: 'up' }); t += 0.7; }
    for (let i = 0; i < 2; i++) { ev.push({ t, tipo: 'toque' }); t += 0.6; }
    for (let i = 0; i < 18; i++) { ev.push({ t, tipo: i === 9 ? 'espaco' : 'tecla' }); t += 0.075 + (i % 3) * 0.02; }
    ev.push({ t: t + 0.2, tipo: 'enter' });
    const fx = renderFx(ev, t + 1);
    escreverWav(alvo ?? 'fx-teste.wav', [fx]);
    console.log('pico', pico(fx).toFixed(3), '->', alvo);
  } else if (cmd === 'opcoes') {
    const pasta = resolve(alvo ?? 'opcoes-audio');
    mkdirSync(pasta, { recursive: true });
    for (const k of [1, 2, 3]) {
      const m = musica(k, 45), wav = join(pasta, `musica-${k}-${nomeMusica(k)}.wav`);
      escreverWav(wav, [m.L, m.R]);
      spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', wav, '-b:a', '192k', wav.replace(/\.wav$/, '.mp3')], { stdio: 'inherit' });
      console.log('música', k, nomeMusica(k));
    }
    for (const op of ['A', 'B', 'C']) {
      const e = entrada(op), s = saida(op);
      escreverWav(join(pasta, `entrada-${op}.wav`), [e.L, e.R]);
      escreverWav(join(pasta, `saida-${op}.wav`), [s.L, s.R]);
      console.log('entrada/saída', op, 'picos', pico(e.L).toFixed(2), pico(s.L).toFixed(2));
    }
  } else {
    console.error('Uso: node e2e/sons-video.mjs <opcoes <pasta> | fx-teste <saida.wav>>');
    process.exit(1);
  }
}
