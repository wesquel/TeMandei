#!/usr/bin/env node
// Prévia de estilo: grava duas telas SIMULADAS (não é o TeMandei real) e monta um vídeo curto
// para validar o kit (cartela → painel com zoom → "Dois dias depois…" → celular na mão → fechamento).
// Uso: node video-estilo/demo.mjs [pasta-de-saida]
import { chromium } from 'playwright';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { cartela, painel, celular, cursorInit, toqueInit, duracao } from './estilo.mjs';

const OUT = resolve(process.argv[2] || 'video-estilo/demo-saida');
mkdirSync(OUT, { recursive: true });
const exe = process.env.CHROME_EXE;

const SELO = `<div style="position:fixed;right:16px;bottom:12px;font:600 12px Inter,sans-serif;color:#9AA0B8;letter-spacing:.08em;z-index:9">TELA SIMULADA · PRÉVIA DE ESTILO</div>`;

const PAINEL = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;font-family:Inter,sans-serif;background:#F7F8FC;color:#141A33;display:flex;height:100vh}
nav{width:240px;background:#fff;border-right:1px solid #ECEEF5;padding:28px 18px}nav b{display:block;font-size:22px;color:#4F46E5;margin-bottom:30px}
nav a{display:block;padding:12px 14px;border-radius:10px;color:#5B6385;font-weight:500;margin-bottom:4px}nav a.on{background:#EEF0FF;color:#4F46E5}
main{flex:1;padding:40px 56px}h1{margin:0 0 26px;font-size:30px;display:flex;justify-content:space-between;align-items:center}
button{background:#4F46E5;color:#fff;border:0;border-radius:10px;padding:14px 22px;font:600 16px Inter,sans-serif;cursor:pointer}
.l{background:#fff;border:1px solid #ECEEF5;border-radius:14px;overflow:hidden}.l div{padding:18px 22px;border-bottom:1px solid #F0F1F6;display:flex;justify-content:space-between}
.t{font-size:13px;background:#EAFBF7;color:#0F766E;padding:4px 10px;border-radius:999px}
</style><nav><b>● TeMandei</b><a>Início</a><a class="on">Clientes</a><a>Solicitações</a><a>Modelos</a></nav>
<main><h1>Clientes <button id="novo">Novo cliente</button></h1><div class="l">
${['Clínica Sorriso', 'Construtora Alfa', 'Escola Pequeno Passo', 'Marcos Lima', 'Oficina do Zé', 'Restaurante Sabor Caseiro', 'Salão Bela Vista'].map((n) => `<div><span>${n}</span><span class="t">Simples</span></div>`).join('')}
</div></main>${SELO}`;

const CLIENTE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1"><style>
html,body{margin:0;overflow:hidden;width:100%}body{font-family:Inter,sans-serif;background:#fff;color:#141A33}.palco{width:100vw;height:100vh;overflow:hidden;position:relative}
.trilho{display:flex;width:200vw;transition:transform .5s ease}.trilho.p2{transform:translateX(-100vw)}
section{width:100vw;height:100vh;padding:86px 26px 0;box-sizing:border-box;position:relative}
h2{font-size:30px;margin:0 0 10px}p{color:#5B6385;line-height:1.5;margin:0 0 16px}
.c{background:#F4F5FA;border-radius:16px;padding:18px;margin:18px 0}.c b{display:block;margin-bottom:6px;font-size:13px;letter-spacing:.08em;color:#4F46E5}
.bar{position:absolute;left:20px;right:20px;bottom:34px}button{width:100%;padding:17px;border:0;border-radius:14px;background:#4F46E5;color:#fff;font:600 17px Inter,sans-serif}
.alt{background:#fff;color:#4F46E5;border:2px solid #DADDF8;margin-bottom:12px}
</style><div class="palco"><div class="trilho" id="t">
<section><h2>Boa tarde, Maria!</h2><p>A <b>Ana Contabilidade</b> pediu alguns documentos do fechamento do mês.</p>
<div class="c"><b>PRAZO</b>até 12/11</div><div class="c"><b>COMO VAI SER</b>Um documento de cada vez. Você pode parar e voltar pelo mesmo link.</div>
<div class="bar"><button id="prox">Próximo</button></div></section>
<section><h2>Extrato bancário</h2><p>O extrato do mês inteiro, em PDF. No app do banco, procure “Extrato”.</p>
<div class="bar"><button class="alt">Tirar foto</button><button>Escolher arquivos</button></div></section>
</div></div><div style="position:fixed;left:0;right:0;bottom:8px;text-align:center;font:600 9px Inter;color:#B4B9CC;letter-spacing:.08em">TELA SIMULADA</div>`;

async function gravar({ html, vp, nome, roteiro, toque = false }) {
  const b = await chromium.launch(exe ? { executablePath: exe } : {});
  const dir = join(OUT, 'tmp-' + nome);
  const ctx = await b.newContext({ viewport: vp, recordVideo: { dir, size: vp }, colorScheme: 'light', locale: 'pt-BR', hasTouch: toque, isMobile: toque });
  const pg = await ctx.newPage();
  await pg.setContent(html);
  await pg.evaluate(toque ? toqueInit() : cursorInit()); // na gravação real use context.addInitScript(...) antes do goto
  await roteiro(pg);
  await ctx.close(); await b.close();
  const f = readdirSync(dir).find((x) => x.endsWith('.webm'));
  const alvo = join(OUT, nome + '.webm');
  renameSync(join(dir, f), alvo); rmSync(dir, { recursive: true, force: true });
  return alvo;
}
async function irPara(pg, sel) {
  const bx = await pg.locator(sel).boundingBox();
  await pg.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2, { steps: 30 });
  await pg.waitForTimeout(350);
}

const telaPainel = await gravar({
  html: PAINEL, vp: { width: 1920, height: 1080 }, nome: 'painel',
  roteiro: async (pg) => {
    await pg.mouse.move(900, 700); await pg.waitForTimeout(1500);
    await irPara(pg, '#novo'); await pg.mouse.down(); await pg.mouse.up();
    await pg.waitForTimeout(2600);
  },
});
const telaCel = await gravar({
  html: CLIENTE, vp: { width: 390, height: 844 }, nome: 'celular', toque: true,
  roteiro: async (pg) => {
    await pg.waitForTimeout(3200);
    await pg.tap('#prox'); await pg.waitForTimeout(250);
    await pg.evaluate(() => document.getElementById('t').classList.add('p2'));
    await pg.waitForTimeout(3200);
  },
});

const p = (n) => join(OUT, n);
await cartela({ tipo: 'abertura', titulo: 'Como pedir documentos ao seu cliente', sub: 'Pedido por link · cobrança automática · ZIP pronto', saida: p('1-abertura.mp4') });
await painel({ entrada: telaPainel, saida: p('2-painel.mp4'), zooms: [{ de: 2.6, ate: 5.0, x: 1250, y: 0, w: 670, h: 380 }] });
await cartela({ tipo: 'intervalo', titulo: 'Dois dias depois…', saida: p('3-intervalo.mp4') });
await celular({ entrada: telaCel, saida: p('4-celular.mp4'), zooms: [{ de: 5.0, ate: 7.0, x: 0, y: 60, w: 390, h: 300 }] });
await cartela({ tipo: 'fechamento', titulo: 'Experimente com um cliente seu', sub: 'temandei.com.br', saida: p('5-fechamento.mp4') });

// Montagem com transições suaves (xfade "fade" de 0,4 s), como nos vídeos de referência.
const partes = ['1-abertura', '2-painel', '3-intervalo', '4-celular', '5-fechamento'].map((n) => p(n + '.mp4'));
const durs = partes.map(duracao), X = 0.4;
let grafo = '', ant = '[0:v]', acum = durs[0];
for (let i = 1; i < partes.length; i++) {
  const sai = i === partes.length - 1 ? '[v]' : `[x${i}]`;
  grafo += `${ant}[${i}:v]xfade=transition=fade:duration=${X}:offset=${(acum - X).toFixed(3)}${sai};`;
  acum += durs[i] - X; ant = sai;
}
const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...partes.flatMap((f) => ['-i', f]),
  '-filter_complex', grafo.replace(/;$/, ''), '-map', '[v]', '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '30', '-movflags', '+faststart', p('previa-estilo.mp4')], { stdio: 'inherit' });
if (r.status !== 0) process.exit(1);
console.log('Prévia:', p('previa-estilo.mp4'), duracao(p('previa-estilo.mp4')).toFixed(1) + ' s');
