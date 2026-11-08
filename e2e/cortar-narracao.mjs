/*
 * Corta a narração humanizada (um único .wav com o texto inteiro) em um arquivo por frase, nos mesmos nomes e no mesmo formato
 * que a voz sintética usava (video-tutorial/trabalho/voz/<clipe>-NN.wav + duracoes.json). O resto do pipeline (gravar-video.mjs e
 * montar-video.mjs) não muda: ele só lê esses arquivos.
 *
 * Como funciona:
 *   1) transcrição com tempo por palavra (e2e/transcrever-narracao.py, faster-whisper) → video-tutorial/trabalho/palavras.json
 *   2) alinhamento das palavras transcritas com o texto das frases (CLIPES), por programação dinâmica
 *   3) o corte de cada frase cai no ponto mais silencioso entre ela e a vizinha (nunca no meio de uma palavra)
 *
 * Uso:  node e2e/cortar-narracao.mjs [audio.wav]      (padrão: e2e/video-estilo/audio-humanizado.wav)
 *       Antes: <python do venv> e2e/transcrever-narracao.py <audio.wav> video-tutorial/trabalho/palavras.json
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIPES, TRABALHO, VOZ, nomeWav } from './narracao-video.mjs';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AUDIO = resolve(process.argv[2] ?? join(raiz, 'e2e', 'video-estilo', 'audio-humanizado.wav'));
const PALAVRAS = join(TRABALHO, 'palavras.json');
if (!existsSync(PALAVRAS)) throw new Error('Falta ' + PALAVRAS + ' (rode e2e/transcrever-narracao.py antes)');

// ------------------------------------------------------------------ 1) tokens
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const NUM = { 5: 'cinco' };
const tokens = (texto) => norm(texto).replace(/[-–]/g, ' ').split(/[^a-z0-9]+/).filter(Boolean).map((t) => NUM[t] ?? t);

const asr = JSON.parse(readFileSync(PALAVRAS, 'utf8')).flatMap((p) => tokens(p.w).map((t) => ({ t, ini: p.ini, fim: p.fim })));
const frases = CLIPES.flatMap((c) => c.frases.map((texto, i) => ({ clipe: c, i, texto, tok: tokens(texto) })));
const esperado = frases.flatMap((f, k) => f.tok.map((t) => ({ t, k })));

// ------------------------------------------------------------------ 2) alinhamento (Needleman-Wunsch)
function similar(a, b) {
  if (a === b) return 2;
  if (a.length < 4 || b.length < 4) return -1;
  // distância de edição normalizada
  const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - d[m][n] / Math.max(m, n) >= 0.7 ? 1 : -1;
}
const N = esperado.length, M = asr.length, GAP = -1;
const S = Array.from({ length: N + 1 }, () => new Int16Array(M + 1));
for (let i = 1; i <= N; i++) S[i][0] = i * GAP;
for (let j = 1; j <= M; j++) S[0][j] = j * GAP;
for (let i = 1; i <= N; i++) for (let j = 1; j <= M; j++) {
  S[i][j] = Math.max(S[i - 1][j - 1] + similar(esperado[i - 1].t, asr[j - 1].t), S[i - 1][j] + GAP, S[i][j - 1] + GAP);
}
const par = new Array(N).fill(-1); // índice do token esperado → índice do token transcrito
for (let i = N, j = M; i > 0 && j > 0;) {
  const s = similar(esperado[i - 1].t, asr[j - 1].t);
  if (S[i][j] === S[i - 1][j - 1] + s) { if (s > 0) par[i - 1] = j - 1; i--; j--; }
  else if (S[i][j] === S[i - 1][j] + GAP) i--;
  else j--;
}
let pos = 0;
for (const f of frases) {
  const idx = par.slice(pos, pos + f.tok.length).filter((x) => x >= 0);
  pos += f.tok.length;
  f.achadas = idx.length;
  if (idx.length < Math.ceil(f.tok.length * 0.6)) console.warn(`ATENÇÃO: só ${idx.length}/${f.tok.length} palavras achadas em "${f.texto}"`);
  if (!idx.length) throw new Error('Frase sem nenhuma palavra alinhada: ' + f.texto);
  f.ini = asr[Math.min(...idx)].ini;
  f.fim = asr[Math.max(...idx)].fim;
}

// ------------------------------------------------------------------ 3) ponto mais silencioso entre frases
const lerWav = (arq) => {
  const b = readFileSync(arq);
  let p = 12, dados = null, taxa = 44100;
  while (p + 8 <= b.length) {
    const id = b.toString('ascii', p, p + 4), tam = b.readUInt32LE(p + 4);
    if (id === 'fmt ') taxa = b.readUInt32LE(p + 12);
    if (id === 'data') { dados = b.subarray(p + 8, Math.min(p + 8 + tam, b.length)); break; }
    p += 8 + tam + (tam % 2);
  }
  if (!dados) throw new Error('wav sem bloco data');
  return { taxa, amostras: new Int16Array(dados.buffer, dados.byteOffset, Math.floor(dados.length / 2)) };
};
const { taxa, amostras } = lerWav(AUDIO);
const duracaoTotal = amostras.length / taxa;
function maisSilencioso(de, ate) {
  const j = Math.round(0.010 * taxa);          // janelas de 10 ms
  let melhor = (de + ate) / 2, menor = Infinity;
  for (let a = Math.max(0, Math.round(de * taxa)); a + j <= Math.min(amostras.length, Math.round(ate * taxa)); a += Math.round(j / 2)) {
    let e = 0;
    for (let k = a; k < a + j; k++) e += amostras[k] * amostras[k];
    if (e < menor) { menor = e; melhor = (a + j / 2) / taxa; }
  }
  return melhor;
}
frases.forEach((f, k) => {
  const ant = frases[k - 1], prox = frases[k + 1];
  // início: no máximo 80 ms antes da primeira palavra, sem invadir a frase anterior
  const corteAnt = ant ? maisSilencioso(Math.min(ant.fim, f.ini) - 0.05, Math.max(ant.fim, f.ini) + 0.05) : 0;
  const corteProx = prox ? maisSilencioso(Math.min(f.fim, prox.ini) - 0.05, Math.max(f.fim, prox.ini) + 0.05) : duracaoTotal;
  f.de = Math.max(corteAnt, f.ini - 0.08, 0);
  f.ate = Math.min(corteProx, f.fim + 0.16, duracaoTotal);
  if (f.ate - f.de < 0.3) throw new Error(`corte curto demais em "${f.texto}" (${f.de.toFixed(2)}–${f.ate.toFixed(2)})`);
});

// ------------------------------------------------------------------ 4) arquivos
if (existsSync(VOZ)) { const velho = VOZ + '-sapi'; rmSync(velho, { recursive: true, force: true }); renameSync(VOZ, velho); }
mkdirSync(VOZ, { recursive: true });
const duracoes = {};
for (const f of frases) {
  const dur = f.ate - f.de, arq = join(VOZ, nomeWav(f.clipe, f.i));
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', f.de.toFixed(3), '-t', dur.toFixed(3), '-i', AUDIO,
    '-af', `afade=t=in:d=0.008,afade=t=out:st=${Math.max(0, dur - 0.02).toFixed(3)}:d=0.02`, '-ac', '1', arq], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg falhou em ' + arq);
  (duracoes[f.clipe.id] ??= [])[f.i] = +dur.toFixed(3);
}
writeFileSync(join(TRABALHO, 'duracoes.json'), JSON.stringify(duracoes, null, 1));
writeFileSync(join(TRABALHO, 'cortes-narracao.json'), JSON.stringify(frases.map((f) => ({ clipe: f.clipe.id, i: f.i, texto: f.texto, de: +f.de.toFixed(2), ate: +f.ate.toFixed(2), achadas: `${f.achadas}/${f.tok.length}` })), null, 1));

const soma = Object.values(duracoes).flat().reduce((a, b) => a + b, 0);
console.log(`Cortadas ${frases.length} frases (${soma.toFixed(1)} s de fala, áudio original ${duracaoTotal.toFixed(1)} s).`);
for (const c of CLIPES) console.log(`  ${c.id}: ${duracoes[c.id].reduce((a, b) => a + b, 0).toFixed(1)} s em ${c.frases.length} frase(s)`);
