/*
 * Gera as prévias para escolher a música e os sons de entrada/saída (video-tutorial/opcoes-audio/):
 *   musica-<n>-<nome>.mp4     os primeiros 50 s do vídeo (voz + cliques) com aquela música por baixo
 *   musica-<n>-<nome>.mp3     só a música
 *   entrada-<A|B|C>-<nome>.mp4 / saida-<A|B|C>-<nome>.mp4   a cartela com o logotipo + o som de entrada ou de saída
 *
 * Uso:  node e2e/previas-audio-video.mjs      (depois de montar-video.mjs; usa o vídeo final e as cartelas já estilizadas)
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { musica, nomeMusica, entrada, saida, escreverWav } from './sons-video.mjs';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = join(raiz, 'video-tutorial', 'opcoes-audio');
const ESTILO = join(process.env.VIDEO_TMP ?? join(tmpdir(), 'temandei-video'), 'estilo');
const VIDEO = join(raiz, 'video-tutorial', 'temandei-tutorial.mp4');
const NIVEL_MUSICA = process.env.MUSICA_NIVEL ?? '0.16';
mkdirSync(SAIDA, { recursive: true });

const ff = (args) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-threads', '2', ...args], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg falhou: ' + args.slice(0, 8).join(' '));
};
const TRECHO = 50;
for (const k of [1, 2, 3]) {
  const nome = `musica-${k}-${nomeMusica(k)}`, wav = join(SAIDA, nome + '.wav');
  const m = musica(k, TRECHO);
  escreverWav(wav, [m.L, m.R]);
  ff(['-i', wav, '-b:a', '192k', join(SAIDA, nome + '.mp3')]);
  // a música é abaixada sozinha quando a voz fala (mesmo ajuste do vídeo final)
  const g = `[0:a]asplit=2[v][sc];[1:a]volume=${NIVEL_MUSICA}[m];[m][sc]sidechaincompress=threshold=0.015:ratio=5:attack=40:release=700[d];[v][d]amix=inputs=2:normalize=0:duration=first,loudnorm=I=-16:TP=-1.5:LRA=11[a]`;
  ff(['-t', String(TRECHO), '-i', VIDEO, '-i', wav, '-filter_complex', g, '-map', '0:v', '-map', '[a]', '-t', String(TRECHO), '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', join(SAIDA, nome + '.mp4')]);
  ff(['-i', join(SAIDA, nome + '.wav'), '-f', 'null', '-']); // só confere que o arquivo abre
  console.log('música', k, nomeMusica(k));
}
const nomes = { A: 'sino-suave', B: 'brilho-de-notas', C: 'pop-de-app' };
for (const op of ['A', 'B', 'C']) {
  for (const [tipo, fn, cartela] of [['entrada', entrada, 'cartela-abertura'], ['saida', saida, 'cartela-fechamento']]) {
    const som = fn(op), wav = join(SAIDA, `${tipo}-${op}.wav`);
    escreverWav(wav, [som.L, som.R]);
    const arq = join(ESTILO, cartela + '.mp4');
    if (!existsSync(arq)) throw new Error('falta a cartela estilizada: ' + arq);
    ff(['-i', arq, '-i', wav, '-filter_complex', '[1:a]adelay=150:all=1,volume=0.55,apad[a]', '-map', '0:v', '-map', '[a]', '-t', '3.2', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', join(SAIDA, `${tipo}-${op}-${nomes[op]}.mp4`)]);
  }
  console.log('entrada/saída', op, nomes[op]);
}
console.log('\nPrévias em ' + SAIDA);
