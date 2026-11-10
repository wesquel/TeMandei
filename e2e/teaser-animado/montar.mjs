/*
 * Áudio e fecho do teaser animado: música 3, sons de interface nos instantes de roteiro.mjs, entrada/saída B e (se existir) a narração.
 *
 * Uso: node e2e/teaser-animado/montar.mjs [narracao.wav]
 *   sem narração: sai o vídeo só com música e sons (teaser-animado-sem-voz.mp4)
 *   com narração: teaser-animado.mp4 (a voz é posta em NARR_ATRASO s; se for mais longa que o vídeo, avisa)
 * Entrada: %TEMP%/temandei-teaser/animado/animacao-sem-audio.mp4 (gerado por animar.mjs)
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderFx, musica, entrada, saida as somSaida, escreverWav, SR } from '../sons-video.mjs';
import { T, VOZ, eventos } from './roteiro.mjs';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TMP = join(tmpdir(), 'temandei-teaser', 'animado');
const SAIDA = join(raiz, 'video-tutorial', 'teaser');
mkdirSync(SAIDA, { recursive: true });
const NARRACAO = process.argv[2] ? resolve(process.argv[2]) : null;
const video = join(TMP, 'animacao-sem-audio.mp4');
if (!existsSync(video)) throw new Error('Rode animar.mjs antes: ' + video);
if (NARRACAO && !existsSync(NARRACAO)) throw new Error('Narração não encontrada: ' + NARRACAO);

const ff = (args) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-threads', '2', ...args], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg falhou');
};
const total = T.total;
const N = Math.ceil(total * SR);

// ---- sons sintetizados que o kit não tem: plim (aviso/ok), whoosh (voo) e buzz (vibração do celular)
const mix = (out, som, t, nivel) => { const o = Math.round(t * SR); for (let i = 0; i < som.length && o + i < out.length; i++) out[o + i] += som[i] * nivel; };
const plim = () => {
  const n = Math.round(0.7 * SR), y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR, atk = Math.min(1, t / 0.003);
    y[i] = atk * (Math.sin(2 * Math.PI * 1318.5 * t) * Math.exp(-t / 0.16) + 0.45 * Math.sin(2 * Math.PI * 1975.5 * (t - 0.07)) * (t > 0.07 ? Math.exp(-(t - 0.07) / 0.2) : 0) + 0.18 * Math.sin(2 * Math.PI * 2637 * t) * Math.exp(-t / 0.08));
  }
  return y;
};
const whoosh = () => {
  const n = Math.round(0.55 * SR), y = new Float32Array(n);
  let lp = 0, seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };
  for (let i = 0; i < n; i++) {
    const u = i / n, env = Math.sin(Math.PI * u) ** 2, a = 0.04 + 0.5 * u * u;
    lp += a * (rnd() - lp); y[i] = lp * env * 2.2;
  }
  return y;
};
const buzz = () => {
  const n = Math.round(0.22 * SR), y = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / SR; y[i] = Math.sin(2 * Math.PI * 160 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 28 * t)) * Math.exp(-t / 0.12); }
  return y;
};
const NIVEL = { plim: 0.2, whoosh: 0.10, buzz: 0.09 };
const SINT = { plim: plim(), whoosh: whoosh(), buzz: buzz() };

const ev = eventos();
const kit = renderFx(ev.filter((e) => ['toque', 'tecla', 'espaco'].includes(e.tipo)), total);
const fx = new Float32Array(N);
for (let i = 0; i < Math.min(N, kit.length); i++) fx[i] = kit[i];
for (const e of ev) if (SINT[e.tipo]) mix(fx, SINT[e.tipo], e.t, NIVEL[e.tipo]);
const fxWav = join(TMP, 'fx.wav'), musWav = join(TMP, 'musica.wav'), cartWav = join(TMP, 'cartoes.wav');
escreverWav(fxWav, [fx]);
const m = musica(3, total);
escreverWav(musWav, [m.L, m.R]);
{
  const L = new Float32Array(N), R = new Float32Array(N);
  const poe = (som, t) => { const o = Math.round(t * SR); for (let i = 0; i < som.L.length && o + i < N; i++) { L[o + i] += som.L[i]; R[o + i] += som.R[i]; } };
  poe(entrada('B'), T.entrada);
  poe(somSaida('B'), T.saida);
  escreverWav(cartWav, [L, R]);
}

// ---- mistura: sem voz a música sobe um pouco; com voz ela fica abaixo
const comVoz = Boolean(NARRACAO);
const entradas = ['-i', fxWav, '-i', musWav, '-i', cartWav, ...(comVoz ? ['-i', NARRACAO] : [])];
let g = '[0:a]aresample=48000,pan=stereo|c0=c0|c1=c0,volume=0.8[fx];'
  + `[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=${comVoz ? 0.28 : 0.5}[mu];`
  + '[2:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.7[ca];';
if (comVoz) {
  // cada frase é recortada do arquivo da voz e posta no instante de VOZ[i].fala (o recorte começa ~0,12 s antes da fala)
  VOZ.forEach((f, i) => {
    const ms = Math.max(0, Math.round((f.fala - 0.12) * 1000));
    g += `[3:a]atrim=start=${f.de}:end=${f.ate},asetpts=PTS-STARTPTS,aresample=48000,pan=stereo|c0=c0|c1=c0,highpass=f=70,afade=t=in:st=0:d=0.03,afade=t=out:st=${(f.ate - f.de - 0.05).toFixed(2)}:d=0.05,adelay=${ms}|${ms}[v${i}];`;
  });
  g += `[fx][mu][ca]${VOZ.map((_, i) => `[v${i}]`).join('')}amix=inputs=${3 + VOZ.length}:normalize=0:duration=longest[a]`;
} else g += '[fx][mu][ca]amix=inputs=3:normalize=0:duration=longest[a]';
const gf = join(TMP, 'grafo-audio.txt');
writeFileSync(gf, g);
const pre = join(TMP, 'audio-pre.wav');
ff([...entradas, '-/filter_complex', gf, '-map', '[a]', '-ar', '48000', pre]);

// ganho fixo até -16 LUFS (sem loudnorm dinâmico)
const medida = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', pre, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
const integrado = Number([...medida.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop()?.[1]);
const ganho = Number.isFinite(integrado) ? -16 - integrado : 0;
console.log(`Volume: ${integrado.toFixed(1)} LUFS -> ganho de ${ganho.toFixed(1)} dB`);
const audio = join(TMP, 'audio-final.wav');
ff(['-i', pre, '-af', `volume=${ganho.toFixed(2)}dB,alimiter=limit=0.84:level=disabled`, '-ar', '48000', audio]);

const final = join(SAIDA, comVoz ? 'teaser-animado.mp4' : 'teaser-animado-sem-voz.mp4');
ff(['-i', video, '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', final]);
console.log('Gerado: ' + final);
