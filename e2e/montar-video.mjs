/*
 * Montagem do vídeo de tutorial: aplica o estilo (kit video-estilo) aos clipes gravados por gravar-video.mjs, junta tudo com transições
 * de 0,4 s, posiciona a narração e gera MP4, versão sem voz, legendas (.srt) e narracao.txt.
 *
 * Uso:  node e2e/montar-video.mjs [pasta-dos-clipes] [pasta-de-saida]
 *       (padrões: %TEMP%/temandei-video/clipes  e  video-tutorial/)
 *       PULAR_ESTILO=1 reaproveita os clipes já estilizados em <saida>/trabalho/estilo (refazer só a mistura).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cartela, painel, celular, duracao } from './video-estilo/estilo.mjs';
import { CLIPES, VOZ, nomeWav, lerDuracoes } from './narracao-video.mjs';
import { renderFx, musica, entrada, saida as somSaida, escreverWav, SR } from './sons-video.mjs';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLIPS = resolve(process.argv[2] ?? join(tmpdir(), 'temandei-video', 'clipes'));
const SAIDA = resolve(process.argv[3] ?? join(raiz, 'video-tutorial'));
const ESTILO = join(process.env.VIDEO_TMP ?? join(tmpdir(), 'temandei-video'), 'estilo');
mkdirSync(SAIDA, { recursive: true });
mkdirSync(ESTILO, { recursive: true });
const X = 0.4;            // transição
const dur = lerDuracoes();
const { meta, S } = JSON.parse(readFileSync(join(CLIPS, 'clipes.json'), 'utf8'));

const ff = (args) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg falhou: ' + args.slice(0, 6).join(' '));
};
const FF7 = Number(/version n?(\d+)\./.exec(spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).stdout)?.[1] ?? 99) >= 7;
const grafo = (arq) => (FF7 ? ['-/filter_complex', arq] : ['-filter_complex_script', arq]);

// ------------------------------------------------------------------ 1) estilo em cada peça
const ordem = ['cartela-abertura', 'c0', 'c1', 'c2', 'c3', 'c4a', 'c4b', 'c5', 'cartela-intervalo', 'c6a', 'c6b', 'c7', 'c8a', 'c8b', 'c8c', 'c8d', 'c9', 'cartela-fechamento'];
const pecas = {};
const CARTELAS = {
  'cartela-abertura': { tipo: 'abertura', titulo: 'Como pedir documentos ao seu cliente', sub: 'Passo a passo em menos de 5 minutos', dur: 3.2 },
  'cartela-intervalo': { tipo: 'intervalo', titulo: 'Dois dias depois…', dur: 2.6 },
  'cartela-fechamento': { tipo: 'fechamento', titulo: 'Experimente com um cliente seu', sub: 'temandei.com.br', dur: 3.2 },
};
/** o ffmpeg às vezes falha com "Cannot allocate memory" quando a máquina está com pouca RAM livre: tenta de novo */
async function comRepeticao(nome, fn) {
  for (let t = 1; ; t++) {
    try { return await fn(); } catch (e) {
      if (t >= 5) throw e;
      console.log(`   (${nome}: tentativa ${t} falhou, repetindo em 10 s)`);
      await new Promise((r) => setTimeout(r, 10000));
    }
  }
}
for (const id of ordem) {
  const saida = join(ESTILO, id + '.mp4');
  if (process.env.PULAR_ESTILO !== '1' || !existsSync(saida)) {
    console.log('estilo:', id);
    if (CARTELAS[id]) await comRepeticao(id, () => cartela({ ...CARTELAS[id], saida: saida + '.parte.mp4' }).then(() => renameSync(saida + '.parte.mp4', saida)));
    else {
      const m = meta[id];
      const zooms = JSON.parse(readFileSync(m.zooms, 'utf8'));
      const op = { entrada: m.mp4, saida, zooms, min: m.minLen + 0.2 };
      op.saida = saida + '.parte.mp4';
      await comRepeticao(id, () => (m.tipo === 'celular' ? celular(op) : painel(op)).then(() => renameSync(op.saida, saida)));
    }
  }
  pecas[id] = { id, arq: saida, dur: duracao(saida) };
}

// ------------------------------------------------------------------ 2) linha do tempo (cada transição encurta 0,4 s)
let inicio = 0;
ordem.forEach((id, i) => {
  pecas[id].inicio = inicio;
  inicio += pecas[id].dur - (i < ordem.length - 1 ? X : 0);
});
const total = inicio;
console.log(`Duração total: ${total.toFixed(1)} s (${Math.floor(total / 60)}:${String(Math.round(total % 60)).padStart(2, '0')})`);

// ------------------------------------------------------------------ 3) vídeo com transições
const semAudio = join(SAIDA, 'trabalho', 'video-sem-audio.mp4');
mkdirSync(dirname(semAudio), { recursive: true });
{
  // junta com xfade em grupos (a máquina tem pouca RAM livre: 18 entradas de uma vez estouram a memória do ffmpeg)
  const juntar = (itens, saida, final) => {
    let g = '', ant = '[0:v]', acum = itens[0].dur;
    for (let i = 1; i < itens.length; i++) {
      const sai = i === itens.length - 1 ? '[v]' : `[x${i}]`;
      g += `${ant}[${i}:v]xfade=transition=fade:duration=${X}:offset=${(acum - X).toFixed(3)}${sai};`;
      acum += itens[i].dur - X; ant = sai;
    }
    if (itens.length === 1) g = '[0:v]null[v];';
    const script = saida + '.txt';
    writeFileSync(script, g.replace(/;$/, ''));
    const enc = final ? ['-preset', 'medium', '-crf', '17'] : ['-preset', 'veryfast', '-crf', '12'];
    ff([...itens.flatMap((it) => ['-i', it.arq]), ...grafo(script), '-map', '[v]', '-c:v', 'libx264', ...enc, '-threads', '2', '-pix_fmt', 'yuv420p', '-r', '30', '-an', saida]);
    return { arq: saida, dur: acum };
  };
  const grupos = [];
  for (let i = 0; i < ordem.length; i += 4) grupos.push(ordem.slice(i, i + 4).map((id) => pecas[id]));
  const feitos = grupos.map((g, i) => (g.length === 1 ? g[0] : juntar(g, join(ESTILO, `grupo${i}.mp4`), false)));
  const r = feitos.length === 1 ? feitos[0] : juntar(feitos, semAudio, true);
  if (feitos.length === 1) ff(['-i', r.arq, '-c:v', 'copy', semAudio]);
}

// ------------------------------------------------------------------ 4) narração posicionada
const frases = []; // {inicio, fim, texto, arq}
for (const c of CLIPES) {
  const p = pecas[c.id], m = meta[c.id];
  c.frases.forEach((texto, i) => {
    const ini = p.inicio + m.t[i];
    frases.push({ ini, fim: ini + dur[c.id][i], texto, arq: join(VOZ, nomeWav(c, i)), cena: c.cena });
  });
}
const voz = join(SAIDA, 'trabalho', 'voz-mixada.wav');
{
  const g = frases.map((f, i) => `[${i}:a]aresample=48000,aformat=channel_layouts=mono,adelay=${Math.round(f.ini * 1000)}:all=1[a${i}]`).join(';')
    + ';' + frases.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${frases.length}:normalize=0:duration=longest,apad=whole_dur=${total.toFixed(3)},atrim=0:${total.toFixed(3)},loudnorm=I=-16:TP=-1.5:LRA=11[v]`;
  const script = join(ESTILO, 'audio.txt');
  writeFileSync(script, g);
  ff([...frases.flatMap((f) => ['-i', f.arq]), ...grafo(script), '-map', '[v]', '-ar', '48000', voz]);
}

// ------------------------------------------------------------------ 4b) sons: barulho de clique/tecla, música de fundo, entrada e saída das cartelas
// FX=0 desliga os barulhos; MUSICA=1|2|3 liga a música (MUSICA_NIVEL, padrão 0.16); ENTRADA=A|B|C e SAIDA=A|B|C ligam os sons das cartelas.
const trabalho = join(SAIDA, 'trabalho');
const trilhas = []; // {arq, filtro}: trilhas extras além da voz
if (process.env.FX !== '0') {
  const eventos = [];
  for (const id of ordem) {
    // no celular o toque também gera clique de mouse sintético: fica só o som de toque
    const doClipe = (meta[id]?.sons ?? []).filter((e) => meta[id].tipo !== 'celular' || e.tipo === 'toque');
    for (const e of doClipe) eventos.push({ tipo: e.tipo, t: pecas[id].inicio + e.t });
  }
  const arq = join(trabalho, 'fx.wav');
  escreverWav(arq, [renderFx(eventos.filter((e) => e.t < total), total)]);
  trilhas.push({ arq, nome: 'fx', filtro: 'volume=1' });
  console.log(`Barulhos de interface: ${eventos.length} eventos (cliques, toques e teclas)`);
}
if (process.env.MUSICA) {
  const m = musica(Number(process.env.MUSICA), total), arq = join(trabalho, 'musica.wav');
  escreverWav(arq, [m.L, m.R]);
  trilhas.push({ arq, nome: 'musica', filtro: `volume=${process.env.MUSICA_NIVEL ?? '0.30'}`, duck: true });
  console.log('Música de fundo: estilo ' + process.env.MUSICA);
}
if (process.env.ENTRADA || process.env.SAIDA) {
  const L = new Float32Array(Math.ceil(total * SR)), R = new Float32Array(L.length);
  const poe = (som, t) => { const o = Math.round(t * SR); for (let i = 0; i < som.L.length && o + i < L.length; i++) { L[o + i] += som.L[i]; R[o + i] += som.R[i]; } };
  if (process.env.ENTRADA) poe(entrada(process.env.ENTRADA), pecas['cartela-abertura'].inicio + 0.15);
  if (process.env.SAIDA) poe(somSaida(process.env.SAIDA), pecas['cartela-fechamento'].inicio + 0.15);
  const arq = join(trabalho, 'entrada-saida.wav');
  escreverWav(arq, [L, R]);
  trilhas.push({ arq, nome: 'cartelas', filtro: `volume=${process.env.SOM_CARTELAS_NIVEL ?? '0.65'}` });
  console.log(`Sons das cartelas: entrada ${process.env.ENTRADA ?? '-'}, saída ${process.env.SAIDA ?? '-'}`);
}
const audioFinal = join(trabalho, 'audio-final.wav');
{
  const g = [];
  const temDuck = trilhas.some((t) => t.duck);
  g.push(temDuck ? '[0:a]aresample=48000,pan=stereo|c0=c0|c1=c0,asplit=2[v][vsc]' : '[0:a]aresample=48000,pan=stereo|c0=c0|c1=c0[v]');
  const saidas = ['[v]'];
  trilhas.forEach((t, i) => {
    const n = i + 1;
    g.push(`[${n}:a]aresample=48000,aformat=channel_layouts=stereo,${t.filtro}[t${n}]`);
    if (t.duck) { g.push(`[t${n}][vsc]sidechaincompress=threshold=0.015:ratio=5:attack=40:release=700[d${n}]`); saidas.push(`[d${n}]`); } else saidas.push(`[t${n}]`);
  });
  g.push(`${saidas.join('')}amix=inputs=${saidas.length}:normalize=0:duration=longest[a]`);
  const script = join(ESTILO, 'audio-final.txt');
  writeFileSync(script, g.join(';'));
  const pre = join(trabalho, 'audio-pre.wav');
  ff(['-i', voz, ...trilhas.flatMap((t) => ['-i', t.arq]), ...grafo(script), '-map', '[a]', '-ar', '48000', pre]);
  // volume do vídeo inteiro (EBU R128) → um ganho FIXO até -16 LUFS. O loudnorm em tempo real levantava o começo (quieto) do vídeo.
  const medida = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', pre, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const integrado = Number([...medida.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop()?.[1]);
  if (!Number.isFinite(integrado)) throw new Error('não consegui medir o volume da mistura');
  const ganhoDb = -16 - integrado;
  console.log(`Volume da mistura: ${integrado.toFixed(1)} LUFS → ganho fixo de ${ganhoDb.toFixed(1)} dB (alvo -16 LUFS)`);
  ff(['-i', pre, '-af', `volume=${ganhoDb.toFixed(2)}dB,alimiter=limit=0.84:level=disabled`, '-ar', '48000', audioFinal]);
}

// ------------------------------------------------------------------ 5) arquivos finais
const finalMp4 = join(SAIDA, 'temandei-tutorial.mp4');
ff(['-i', semAudio, '-i', audioFinal, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', finalMp4]);
const semNarracao = join(SAIDA, 'temandei-tutorial-sem-narracao.mp4');
ff(['-i', semAudio, '-c:v', 'copy', '-an', '-movflags', '+faststart', semNarracao]);

const srtTempo = (s) => {
  const ms = Math.round(s * 1000), h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), seg = Math.floor((ms % 60000) / 1000), r = ms % 1000;
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return `${p(h)}:${p(m)}:${p(seg)},${p(r, 3)}`;
};
writeFileSync(join(SAIDA, 'legendas.srt'), frases.map((f, i) => `${i + 1}\n${srtTempo(f.ini)} --> ${srtTempo(f.fim)}\n${f.texto}\n`).join('\n'), 'utf8');

const porCena = {};
for (const c of CLIPES) (porCena[c.cena] ??= []).push(...c.frases);
writeFileSync(join(SAIDA, 'narracao.txt'), Object.entries(porCena).map(([n, f]) => `CENA ${n}\n${f.join(' ')}\n`).join('\n'), 'utf8');
writeFileSync(join(SAIDA, 'trabalho', 'linha-do-tempo.json'), JSON.stringify({ total, pecas: ordem.map((id) => ({ id, inicio: +pecas[id].inicio.toFixed(2), dur: +pecas[id].dur.toFixed(2) })), frases: frases.map((f) => ({ ...f, ini: +f.ini.toFixed(2), fim: +f.fim.toFixed(2) })) }, null, 1));
console.log('\nGerado:\n ' + finalMp4 + '\n ' + semNarracao + '\n ' + join(SAIDA, 'legendas.srt') + '\n ' + join(SAIDA, 'narracao.txt'));
