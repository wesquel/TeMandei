/*
 * Renderiza o teaser animado quadro a quadro: monta o cenário em SVG (personagens.mjs), a página (pagina.js) calcula cada quadro a partir do
 * tempo (função pura de t) e o Playwright tira a foto, que vai direto para o ffmpeg.
 *
 *   node e2e/teaser-animado/animar.mjs                 gera %TEMP%/temandei-teaser/animado/animacao-sem-audio.mp4 (1080x1920, 30 fps)
 *   node e2e/teaser-animado/animar.mjs --quadros 1,4.5,8   só salva PNGs desses instantes (para conferir sem esperar o vídeo todo)
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { FONTES } from '../video-estilo/estilo.mjs';
import { ana, marta, COR } from './personagens.mjs';
import { T } from './roteiro.mjs';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '..', '..');
const SAIDA = join(tmpdir(), 'temandei-teaser', 'animado');
mkdirSync(SAIDA, { recursive: true });
const W = 1080, H = 1920, FPS = 30;
const arg = process.argv.indexOf('--quadros');
const SO_QUADROS = arg > 0 ? process.argv[arg + 1].split(',').map(Number) : null;

const LOGO = readFileSync(join(raiz, 'frontend', 'projects', 'office-app', 'public', 'icon.svg'), 'utf8');
const logo = (px) => LOGO.replace('<svg', `<svg width="${px}" height="${px}"`);
const PELE_M = '#B97B5C';
const txt = (x, y, s, { tam = 26, peso = 400, cor = COR.texto, ancora = 'start', id = '' } = {}) =>
  `<text ${id ? `id="${id}"` : ''} x="${x}" y="${y}" font-family="Roboto" font-size="${tam}" font-weight="${peso}" fill="${cor}" text-anchor="${ancora}">${s}</text>`;
const variantes = (fn, lista) => lista.map((e) => `<g class="v" data-e="${e}">${fn(e)}</g>`).join('');

const balao = (id, texto, w) => `<g id="${id}" data-w="${w}" style="display:none"><rect width="${w}" height="92" rx="26" fill="#fff" stroke="${COR.suave2}" stroke-width="3" filter="url(#sombra)"/>
  <circle cx="34" cy="46" r="13" fill="#2FCB6E"/>${txt(62, 58, texto, { tam: 34, peso: 500 })}</g>`;

/** Aparelho 260x480 (tela em 14,14 232x452). As três telas ficam empilhadas; a página mostra a certa. */
const celular = (id) => `<g id="${id}">
  <g id="${id}-giro"><rect width="260" height="480" rx="42" fill="#14161F" filter="url(#sombra)"/>
  <g clip-path="url(#cl-tela)">
    <rect x="14" y="14" width="232" height="452" fill="#fff"/>
    <g id="${id}-lock"><rect x="14" y="14" width="232" height="452" fill="#1F2450"/>
      ${txt(130, 140, '14:02', { tam: 58, peso: 300, cor: '#fff', ancora: 'middle' })}${txt(130, 176, 'segunda-feira', { tam: 20, cor: '#B8BFF1', ancora: 'middle' })}
      <g id="${id}-banner"><rect x="26" y="0" width="208" height="84" rx="20" fill="#fff"/>
        <g transform="translate(40 14)">${logo(40)}</g>${txt(92, 36, 'TeMandei', { tam: 17, peso: 700 })}${txt(92, 60, 'Ana enviou um link', { tam: 16, cor: COR.muted })}</g></g>
    <g id="${id}-boas"><rect x="14" y="14" width="232" height="452" fill="#fff"/>
      <g transform="translate(80 44)">${logo(100)}</g>${txt(130, 190, 'Boa tarde, Marta!', { tam: 25, peso: 700, ancora: 'middle' })}
      <rect x="44" y="214" width="172" height="12" rx="6" fill="${COR.suave2}"/><rect x="44" y="238" width="132" height="12" rx="6" fill="${COR.suave2}"/>
      <rect x="40" y="390" width="180" height="56" rx="28" fill="${COR.primaria}"/>${txt(130, 426, 'Começar', { tam: 24, peso: 500, cor: '#fff', ancora: 'middle' })}</g>
    <g id="${id}-envio"><rect x="14" y="14" width="232" height="452" fill="#fff"/>${txt(36, 70, 'Documentos', { tam: 25, peso: 700 })}
      ${['Extrato bancário', 'Notas fiscais', 'Folha de pagamento'].map((n, k) => `<g transform="translate(30 ${100 + k * 92})"><rect width="200" height="76" rx="16" fill="${COR.fundo}" stroke="${COR.suave2}" stroke-width="2"/>
        ${txt(14, 32, n, { tam: 17, peso: 500 })}<rect x="14" y="44" width="92" height="20" rx="10" fill="${COR.suave2}" id="${id}-btn${k}"/>${txt(60, 59, 'Anexar', { tam: 13, cor: COR.primaria, ancora: 'middle' })}
        <g id="${id}-ok${k}" style="display:none"><circle cx="170" cy="38" r="17" fill="${COR.ok}"/><path d="M161 38 l7 7 l13 -14" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g></g>`).join('')}</g>
    <circle id="${id}-toque" cx="130" cy="250" r="10" fill="${COR.primaria}" opacity="0"/>
  </g></g></g>`;

const papel = (id, rotulo) => `<g id="${id}" style="display:none"><rect x="-45" y="-56" width="90" height="112" rx="10" fill="#fff" stroke="${COR.primaria}" stroke-width="4" filter="url(#sombra)"/>
  <path d="M15 -56 l30 30 h-30z" fill="${COR.suave2}"/><rect x="-28" y="-6" width="56" height="8" rx="4" fill="${COR.suave2}"/><rect x="-28" y="12" width="40" height="8" rx="4" fill="${COR.suave2}"/>
  ${txt(0, 46, rotulo, { tam: 14, peso: 700, cor: COR.primaria, ancora: 'middle' })}</g>`;

/** O pacote ZIP (usado na cena 6 e na cena 8): centrado em (0,0) */
const zipg = (id) => `<g id="${id}" style="display:none"><rect x="-62" y="-78" width="124" height="156" rx="18" fill="${COR.primaria}" filter="url(#sombra)"/>
  <rect x="-8" y="-78" width="16" height="104" fill="#fff" opacity=".9"/>${[...Array(5)].map((_, k) => `<rect x="${k % 2 ? 0 : -14}" y="${-72 + k * 20}" width="14" height="10" rx="3" fill="${COR.primaria}"/>`).join('')}
  ${txt(0, 60, 'ZIP', { tam: 30, peso: 800, cor: '#fff', ancora: 'middle' })}</g>`;

const casca = (id, w, h) => `<g id="${id}" style="display:none"><rect width="${w}" height="${h}" rx="38" fill="#fff" filter="url(#sombra)"/>`;
const linha = (x, y, w, h = 56, r = 16) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${COR.fundo}" stroke="${COR.suave2}" stroke-width="2"/>`;
const marca = (id, y, linhaTxt) => `<g id="${id}">
  <rect x="28" y="${y}" width="424" height="64" rx="18" fill="${COR.fundo}" stroke="${COR.suave2}" stroke-width="2"/>
  <circle id="${id}-c" cx="410" cy="${y + 32}" r="18" fill="${COR.suave2}"/><path id="${id}-v" d="M401 ${y + 32} l7 7 l13 -14" stroke="#fff" stroke-width="4.5" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="0"/>
  ${txt(52, y + 41, linhaTxt, { tam: 26, peso: 500 })}</g>`;

const cenario = `
<defs>
  <filter id="sombra" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#1B2250" flood-opacity=".16"/></filter>
  <clipPath id="cl-tela"><rect x="14" y="14" width="232" height="452" rx="30"/></clipPath>
  <clipPath id="cl-fin"><rect x="0" y="0" width="1080" height="1700"/></clipPath>
</defs>
<g id="painel"><rect x="60" y="470" width="960" height="1100" rx="60" fill="#fff" opacity=".55"/></g>

<!-- ================= escritório da Ana (cenas 1, 2 e 6) ================= -->
<g id="esc">
  <g id="esc-fundo"><rect x="130" y="620" width="260" height="330" rx="18" fill="#DDE1FA"/><rect x="150" y="650" width="150" height="14" rx="7" fill="#B8BFF1"/><rect x="150" y="684" width="190" height="14" rx="7" fill="#B8BFF1"/></g>
  <g id="esc-ana"><g id="ana-w">${variantes(ana, ['cansada', 'normal', 'feliz'])}
    <g id="ana-braco" style="display:none"><line id="ana-braco-l" x1="292" y1="330" x2="330" y2="200" stroke="${COR.primaria}" stroke-width="46" stroke-linecap="round"/><circle id="ana-mao" cx="330" cy="200" r="28" fill="#E9B48C"/></g></g></g>
  <g id="mesa"><rect x="40" y="1190" width="1000" height="360" rx="40" fill="#fff" filter="url(#sombra)"/><rect x="40" y="1190" width="1000" height="40" rx="20" fill="${COR.suave}"/></g>
  <g id="esc-lap">
    <g transform="translate(300 1080)"><rect width="480" height="300" rx="26" fill="#2A2F57"/><rect x="14" y="14" width="452" height="272" rx="16" fill="#3A4075"/>
      <circle cx="240" cy="150" r="22" fill="#5A619B" id="lid-ponto"/><g id="lid-logo" style="display:none" transform="translate(180 90)">${logo(120)}</g></g>
    <rect x="250" y="1372" width="580" height="30" rx="15" fill="#B8BFF1"/>
    <rect x="760" y="1290" width="220" height="170" rx="22" fill="#F5F6FE" stroke="${COR.suave2}" stroke-width="3" transform="rotate(8 870 1375)"/>
    <g transform="rotate(-7 200 1365)"><rect x="100" y="1290" width="200" height="150" rx="14" fill="#fff" stroke="${COR.suave2}" stroke-width="3"/><rect x="130" y="1320" width="140" height="12" rx="6" fill="${COR.suave2}"/><rect x="130" y="1350" width="110" height="12" rx="6" fill="${COR.suave2}"/></g>
    <g id="fone1"><g transform="translate(75 125)"><g id="fone1-giro"><rect x="-75" y="-125" width="150" height="250" rx="26" fill="#14161F"/><rect x="-66" y="-116" width="132" height="232" rx="19" fill="#F1F2FA"/>
      <circle cx="0" cy="-65" r="12" fill="#2FCB6E"/><rect x="-47" y="-30" width="94" height="22" rx="11" fill="${COR.suave2}"/><rect x="-47" y="3" width="70" height="22" rx="11" fill="${COR.suave2}"/></g></g>
      <g id="fone1-badge" style="display:none"><circle r="22" fill="#E5484D"/>${txt(0, 9, '1', { tam: 26, peso: 700, cor: '#fff', ancora: 'middle', id: 'fone1-n' })}</g></g>
  </g>
  ${balao('b0', 'Falta o extrato', 360)}${balao('b1', 'Já mandei ontem!', 380)}${balao('b2', 'Esqueci 😅', 300)}${balao('b3', 'Cadê a folha?', 330)}
</g>

<!-- ================= salão da Marta (cenas 3, 4 e 5) ================= -->
<g id="sal">
  <g id="sal-fundo"><rect x="110" y="500" width="300" height="420" rx="150" fill="#E3E6FB" stroke="${COR.suave2}" stroke-width="6"/><rect x="170" y="560" width="180" height="300" rx="90" fill="#F6F7FF"/>
    <rect x="710" y="520" width="200" height="300" rx="22" fill="#F5F6FE" stroke="${COR.suave2}" stroke-width="4"/><rect x="730" y="545" width="160" height="10" rx="5" fill="${COR.suave2}"/><rect x="730" y="575" width="110" height="10" rx="5" fill="${COR.suave2}"/>
    <rect x="745" y="690" width="40" height="110" rx="12" fill="${COR.primaria}" opacity=".75"/><rect x="805" y="710" width="40" height="90" rx="12" fill="#8A94E8"/></g>
  <g id="sal-marta">
    <g id="marta-w">${variantes(marta, ['normal', 'esqueci', 'feliz'])}</g>
    ${celular('fone2')}
    <line x1="320" y1="960" x2="420" y2="1190" stroke="#B7BEF3" stroke-width="52" stroke-linecap="round"/><circle cx="420" cy="1190" r="32" fill="${PELE_M}"/>
    <line x1="760" y1="960" x2="650" y2="1190" stroke="#B7BEF3" stroke-width="52" stroke-linecap="round"/><circle cx="650" cy="1190" r="32" fill="${PELE_M}"/>
  </g>
  <rect id="balcao" x="40" y="1380" width="1000" height="200" rx="40" fill="#fff" filter="url(#sombra)"/>
  <g id="sem-senha" style="display:none"><circle r="52" fill="#fff" stroke="${COR.suave2}" stroke-width="3" filter="url(#sombra)"/>
    <path d="M-13 -4 v-14 a13 13 0 0 1 26 0 v14" stroke="${COR.muted}" stroke-width="6" fill="none"/><rect x="-20" y="-4" width="40" height="32" rx="7" fill="${COR.muted}"/>
    <circle cx="34" cy="34" r="17" fill="${COR.ok}" stroke="#fff" stroke-width="3"/><path d="M26 34 l6 6 l11 -13" stroke="#fff" stroke-width="4.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>
  <g id="fala" style="display:none"><path d="M60 120 L30 176 L130 120Z" fill="#fff" stroke="${COR.suave2}" stroke-width="3" stroke-linejoin="round"/>
    <rect width="330" height="130" rx="34" fill="#fff" stroke="${COR.suave2}" stroke-width="3" filter="url(#sombra)"/><rect x="40" y="114" width="100" height="14" fill="#fff"/>
    ${txt(165, 58, 'Ah, é só', { tam: 38, peso: 500, ancora: 'middle' })}${txt(165, 100, 'abrir o link!', { tam: 38, peso: 500, ancora: 'middle' })}</g>
  <g id="pill-dia" style="display:none"><rect width="320" height="70" rx="35" fill="${COR.primaria}"/>${txt(160, 47, 'No dia seguinte', { tam: 34, peso: 500, cor: '#fff', ancora: 'middle' })}</g>
</g>

<!-- ================= cartões de interface (à direita) ================= -->
${casca('card2', 480, 620)}
  <g transform="translate(28 26)">${logo(56)}</g>${txt(100, 66, 'Nova solicitação', { tam: 31, peso: 700 })}
  ${txt(28, 130, 'Cliente', { tam: 22, cor: COR.muted })}${linha(28, 144, 424, 60)}${txt(46, 184, '', { tam: 26, id: 'c2-cliente' })}<rect id="c2-caret" x="46" y="160" width="3" height="32" fill="${COR.primaria}"/>
  ${txt(28, 244, 'Modelo', { tam: 22, cor: COR.muted })}${linha(28, 258, 424, 60)}
  <g id="c2-modelo"><rect x="40" y="268" width="260" height="40" rx="20" fill="${COR.suave}"/>${txt(56, 296, 'Fechamento mensal', { tam: 24, peso: 500, cor: COR.primaria })}</g>
  ${['Extrato bancário', 'Notas fiscais', 'Folha de pagamento'].map((n, k) => `<g id="c2-item${k}" style="display:none"><rect x="36" y="${344 + k * 46}" width="28" height="28" rx="8" fill="${COR.primaria}"/><path d="M42 ${358 + k * 46} l6 6 l11 -12" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>${txt(80, 366 + k * 46, n, { tam: 23 })}</g>`).join('')}
  <g id="c2-botao"><rect x="28" y="510" width="424" height="70" rx="35" fill="${COR.primaria}"/>${txt(240, 556, 'Criar solicitação', { tam: 28, peso: 500, cor: '#fff', ancora: 'middle' })}</g>
  <g id="c2-ok" style="display:none"><rect x="0" y="100" width="480" height="520" rx="38" fill="#fff"/>
    <g id="c2-ok-c" transform="translate(240 230)"><circle r="62" fill="#DDF5E8"/><path d="M-26 2 l18 18 l36 -40" stroke="${COR.ok}" stroke-width="12" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>
    ${txt(240, 350, 'Solicitação criada', { tam: 34, peso: 700, ancora: 'middle' })}
    <rect x="28" y="394" width="424" height="64" rx="18" fill="${COR.fundo}" stroke="${COR.suave2}" stroke-width="2"/>${txt(46, 435, 'temandei.com.br/r/Kx9Qa…', { tam: 24, cor: COR.muted })}
    <rect x="28" y="486" width="424" height="70" rx="35" fill="${COR.primaria}"/>${txt(240, 532, 'Copiar link', { tam: 28, peso: 500, cor: '#fff', ancora: 'middle' })}</g></g>

${casca('card45', 480, 470)}
  ${txt(28, 62, 'Documentos obrigatórios', { tam: 30, peso: 700 })}
  ${['Extrato bancário', 'Notas fiscais', 'Folha de pagamento'].map((n, k) => marca('c45-r' + k, 92 + k * 84, n)).join('')}
  <rect x="28" y="364" width="424" height="14" rx="7" fill="${COR.suave}"/><rect id="c45-barra" x="28" y="364" width="0" height="14" rx="7" fill="${COR.primaria}"/>
  ${txt(28, 418, '', { tam: 26, peso: 500, cor: COR.muted, id: 'c45-prog' })}</g>

<g id="mail" style="display:none"><rect width="480" height="150" rx="34" fill="#fff" stroke="${COR.suave2}" stroke-width="3" filter="url(#sombra)"/>
  <g id="mail-sino" transform="translate(70 75)"><circle r="40" fill="${COR.suave}"/><path d="M-16 8 q0 -26 16 -26 q16 0 16 26 z M-20 8 h40 M-6 18 q6 8 12 0" stroke="${COR.primaria}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>
  ${txt(130, 62, 'Lembrete por e-mail', { tam: 30, peso: 700 })}${txt(130, 102, 'Falta: Folha de pagamento', { tam: 26, cor: COR.muted })}</g>

${casca('card6', 480, 620)}
  ${txt(28, 62, 'Fechamento mensal', { tam: 31, peso: 700 })}${txt(28, 98, 'Salão Bela Vista · Marta', { tam: 22, cor: COR.muted })}
  ${['Extrato bancário', 'Notas fiscais', 'Folha de pagamento'].map((n, k) => `<g transform="translate(0 ${130 + k * 76})">${linha(28, 0, 424, 62)}${txt(46, 40, n, { tam: 24, peso: 500 })}
    <g id="c6-chip${k}"><rect x="318" y="14" width="120" height="34" rx="17" fill="${COR.suave}" id="c6-chipf${k}"/>${txt(378, 38, 'Enviado', { tam: 20, peso: 500, cor: COR.primaria, ancora: 'middle', id: 'c6-chipt' + k })}</g></g>`).join('')}
  ${txt(28, 396, 'Andamento', { tam: 22, cor: COR.muted })}${txt(452, 396, '', { tam: 22, peso: 700, cor: COR.texto, ancora: 'end', id: 'c6-prog' })}
  <rect x="28" y="412" width="424" height="16" rx="8" fill="${COR.suave}"/><rect id="c6-barra" x="28" y="412" width="0" height="16" rx="8" fill="${COR.ok}"/>
  <g id="c6-aceitar"><rect x="28" y="470" width="204" height="70" rx="35" fill="#fff" stroke="${COR.primaria}" stroke-width="3"/>${txt(130, 516, 'Aceitar todos', { tam: 24, peso: 500, cor: COR.primaria, ancora: 'middle' })}</g>
  <g id="c6-zipb"><rect x="248" y="470" width="204" height="70" rx="35" fill="${COR.primaria}"/>${txt(350, 516, 'Baixar ZIP', { tam: 26, peso: 500, cor: '#fff', ancora: 'middle' })}</g></g>

${zipg('zip')}
<g id="faiscas">${[...Array(8)].map((_, k) => `<circle id="fa${k}" r="9" fill="${k % 2 ? '#8A94E8' : COR.primaria}" style="display:none"/>`).join('')}</g>

<!-- ================= cena 7: importar a planilha de clientes ================= -->
${casca('card7', 480, 620)}
  <g transform="translate(28 26)">${logo(56)}</g>${txt(100, 66, 'Importar clientes', { tam: 31, peso: 700 })}
  ${txt(28, 128, 'Planilha de clientes', { tam: 22, cor: COR.muted })}
  <rect x="28" y="144" width="424" height="110" rx="22" fill="${COR.fundo}" stroke="${COR.suave2}" stroke-width="3" stroke-dasharray="12 10"/>
  ${txt(240, 206, 'Solte a planilha aqui', { tam: 26, cor: COR.muted, ancora: 'middle', id: 'c7-solte' })}
  <g id="c7-arq" style="display:none"><rect width="230" height="64" rx="16" fill="#fff" stroke="${COR.primaria}" stroke-width="3" filter="url(#sombra)"/>
    <rect x="14" y="14" width="36" height="36" rx="8" fill="${COR.ok}"/>${txt(32, 39, 'CSV', { tam: 14, peso: 800, cor: '#fff', ancora: 'middle' })}${txt(62, 41, 'clientes.csv', { tam: 24, peso: 500 })}</g>
  ${['Marta · Salão Bela Vista', 'Carlos · Padaria Central', 'Beatriz · Clínica Vida'].map((n, k) => `<g id="c7-r${k}" style="display:none"><g transform="translate(0 ${280 + k * 68})">${linha(28, 0, 424, 56)}${txt(46, 36, n, { tam: 23, peso: 500 })}
    <circle cx="418" cy="28" r="15" fill="${COR.ok}"/><path d="M411 28 l5 5 l10 -11" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g></g>`).join('')}
  <g id="c7-botao"><rect x="28" y="506" width="424" height="70" rx="35" fill="${COR.primaria}"/>${txt(240, 552, 'Importar clientes', { tam: 28, peso: 500, cor: '#fff', ancora: 'middle' })}</g>
  <g id="c7-ok" style="display:none"><rect x="0" y="100" width="480" height="520" rx="38" fill="#fff"/>
    <g id="c7-ok-c" transform="translate(240 230)"><circle r="62" fill="#DDF5E8"/><path d="M-26 2 l18 18 l36 -40" stroke="${COR.ok}" stroke-width="12" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>
    ${txt(240, 350, '42 clientes importados', { tam: 32, peso: 700, ancora: 'middle' })}${txt(240, 398, 'Prontos para receber pedidos', { tam: 24, cor: COR.muted, ancora: 'middle' })}</g></g>

<!-- ================= cena 8: sair é fácil, cancelar e levar os arquivos ================= -->
${casca('card8', 480, 620)}
  <g transform="translate(28 26)">${logo(56)}</g>${txt(100, 66, 'Assinatura', { tam: 31, peso: 700 })}
  ${linha(28, 130, 424, 80)}${txt(52, 180, 'Plano do escritório', { tam: 26, peso: 500 })}
  <rect x="332" y="154" width="96" height="34" rx="17" fill="#DDF5E8"/>${txt(380, 178, 'Ativa', { tam: 21, peso: 500, cor: COR.ok, ancora: 'middle' })}
  ${txt(28, 262, 'Sem fidelidade. Cancele quando quiser.', { tam: 23, cor: COR.muted })}
  <g id="c8-botao"><rect x="28" y="506" width="424" height="70" rx="35" fill="#fff" stroke="${COR.muted}" stroke-width="3"/>${txt(240, 552, 'Cancelar assinatura', { tam: 28, peso: 500, cor: COR.texto, ancora: 'middle' })}</g>
  <g id="c8-ok" style="display:none"><rect x="0" y="100" width="480" height="520" rx="38" fill="#fff"/>
    <g id="c8-ok-c" transform="translate(240 220)"><circle r="62" fill="${COR.suave}"/><path d="M-30 -8 h60 v44 h-60z M-30 -8 l30 -26 l30 26" stroke="${COR.primaria}" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>
    ${txt(240, 340, 'Assinatura cancelada', { tam: 32, peso: 700, ancora: 'middle' })}${txt(240, 388, 'Você tem 30 dias para levar tudo', { tam: 24, cor: COR.muted, ancora: 'middle' })}
    <rect x="28" y="470" width="424" height="70" rx="35" fill="${COR.primaria}"/>${txt(240, 516, 'Baixar tudo em ZIP', { tam: 28, peso: 500, cor: '#fff', ancora: 'middle' })}</g></g>
<!-- ================= cena 7: modelos prontos, um clique ================= -->
${casca('cardM', 480, 620)}
  <g transform="translate(28 26)">${logo(56)}</g>${txt(100, 66, 'Biblioteca de modelos', { tam: 29, peso: 700 })}
  ${[['IRPF 2027', '12 itens'], ['Fechamento mensal', '8 itens'], ['Admissão', '7 itens'], ['Abertura de empresa', '8 itens']].map(([n, s], k) => `<g id="cm-r${k}" style="display:none"><g transform="translate(0 ${120 + k * 86})">${linha(28, 0, 424, 74)}
    ${txt(48, 33, n, { tam: 21, peso: 500 })}${txt(48, 59, s, { tam: 18, cor: COR.muted })}
    <g ${k === 1 ? 'id="cm-usar"' : ''}><rect x="290" y="15" width="146" height="44" rx="22" fill="${COR.primaria}"/>${txt(363, 43, 'Usar este modelo', { tam: 15, peso: 500, cor: '#fff', ancora: 'middle' })}</g></g></g>`).join('')}
  <rect id="cm-sel" x="28" y="206" width="424" height="74" rx="16" fill="none" stroke="${COR.primaria}" stroke-width="4" style="display:none"/>
  <g id="cm-toast" style="display:none"><rect x="28" y="486" width="424" height="66" rx="18" fill="#DDF5E8" stroke="${COR.ok}" stroke-width="2"/>
    <circle cx="66" cy="519" r="15" fill="${COR.ok}"/><path d="M59 519 l5 5 l10 -11" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    ${txt(94, 528, 'Pronto: esta é a sua cópia', { tam: 23, peso: 500, cor: COR.ok })}</g>
  ${txt(240, 596, '4 modelos prontos para começar', { tam: 20, cor: COR.muted, ancora: 'middle' })}</g>

<!-- ================= cena 8: criar o seu modelo ================= -->
${casca('cardC', 480, 620)}
  <g transform="translate(28 26)">${logo(56)}</g>${txt(100, 66, 'Novo modelo', { tam: 31, peso: 700 })}
  ${txt(28, 130, 'Nome', { tam: 22, cor: COR.muted })}${linha(28, 144, 424, 60)}${txt(46, 184, 'Fechamento do meu escritório', { tam: 25 })}
  ${txt(28, 244, 'Itens do modelo', { tam: 22, cor: COR.muted })}
  ${['Extrato bancário', 'Notas fiscais', 'Folha de pagamento', 'Comprovante de despesas'].map((n, k) => `<g id="cc-i${k}" style="display:none"><g transform="translate(0 ${258 + k * 58})">${linha(28, 0, 424, 50, 14)}
    <rect x="42" y="11" width="28" height="28" rx="8" fill="${COR.primaria}"/><path d="M48 25 l6 6 l11 -12" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>${txt(84, 33, n, { tam: 23 })}${k < 3 ? txt(436, 32, 'biblioteca', { tam: 15, cor: COR.muted, ancora: 'end' }) : txt(436, 32, 'meu item', { tam: 15, cor: COR.primaria, ancora: 'end' })}</g></g>`).join('')}
  ${linha(28, 494, 424, 50, 14)}${txt(46, 527, 'Adicionar item…', { tam: 22, cor: COR.muted, id: 'cc-vazio' })}${txt(46, 527, '', { tam: 22, id: 'cc-digita' })}<rect id="cc-caret" x="46" y="506" width="3" height="28" fill="${COR.primaria}" style="display:none"/>
  <g id="cc-botao"><rect x="28" y="556" width="424" height="54" rx="27" fill="${COR.primaria}"/>${txt(240, 592, 'Salvar modelo', { tam: 25, peso: 500, cor: '#fff', ancora: 'middle' })}</g>
  <g id="cc-ok" style="display:none"><rect x="0" y="100" width="480" height="520" rx="38" fill="#fff"/>
    <g id="cc-ok-c" transform="translate(240 230)"><circle r="62" fill="#DDF5E8"/><path d="M-26 2 l18 18 l36 -40" stroke="${COR.ok}" stroke-width="12" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>
    ${txt(240, 350, 'Modelo criado', { tam: 34, peso: 700, ancora: 'middle' })}${txt(240, 398, 'Pronto para pedir aos clientes', { tam: 24, cor: COR.muted, ancora: 'middle' })}</g></g>

<!-- ================= cena 9: convidar a equipe ================= -->
${casca('cardE', 480, 620)}
  <g transform="translate(28 26)">${logo(56)}</g>${txt(100, 66, 'Equipe', { tam: 31, peso: 700 })}
  ${txt(28, 128, 'Convidar pessoa', { tam: 26, peso: 700 })}
  ${txt(28, 172, 'E-mail', { tam: 21, cor: COR.muted })}${linha(28, 184, 424, 58)}${txt(46, 222, '', { tam: 23, id: 'ce-email' })}<rect id="ce-caret" x="46" y="198" width="3" height="30" fill="${COR.primaria}" style="display:none"/>
  ${txt(28, 278, 'Papel', { tam: 21, cor: COR.muted })}${linha(28, 290, 424, 58)}${txt(46, 328, 'Escolha', { tam: 23, cor: COR.muted, id: 'ce-escolha' })}
  <g id="ce-papel" style="display:none"><rect x="40" y="299" width="196" height="40" rx="20" fill="${COR.suave}"/>${txt(58, 327, 'Colaborador', { tam: 23, peso: 500, cor: COR.primaria })}</g>
  <g id="ce-botao"><rect x="28" y="372" width="424" height="62" rx="31" fill="${COR.primaria}"/>${txt(240, 412, 'Enviar convite', { tam: 26, peso: 500, cor: '#fff', ancora: 'middle' })}</g>
  ${txt(28, 484, 'Quem tem acesso', { tam: 21, cor: COR.muted })}
  <g>${linha(28, 496, 424, 56)}<circle cx="64" cy="524" r="17" fill="${COR.suave2}"/>${txt(64, 531, 'AS', { tam: 16, peso: 700, cor: COR.primaria, ancora: 'middle' })}${txt(92, 531, 'Ana Souza', { tam: 22, peso: 500 })}${txt(436, 530, 'Administradora', { tam: 17, cor: COR.muted, ancora: 'end' })}</g>
  <g id="ce-nova" style="display:none"><g transform="translate(0 62)">${linha(28, 496, 424, 56).replace('fill="' + COR.fundo + '"', 'fill="#DDF5E8"')}<circle cx="64" cy="524" r="17" fill="${COR.ok}"/>${txt(64, 531, 'CA', { tam: 16, peso: 700, cor: '#fff', ancora: 'middle' })}${txt(92, 524, 'carlos@escritorio.com', { tam: 19, peso: 500 })}${txt(92, 546, 'Colaborador · convite enviado', { tam: 14, cor: COR.ok })}</g></g></g>

${zipg('zip8')}
<g id="faiscas8">${[...Array(8)].map((_, k) => `<circle id="fb${k}" r="9" fill="${k % 2 ? '#8A94E8' : COR.primaria}" style="display:none"/>`).join('')}</g>

${papel('doc0', 'Extrato')}${papel('doc1', 'Notas')}${papel('doc2', 'Folha')}

<g id="aviao" style="display:none"><path d="M-85 -20 L85 -60 L5 60 L-15 10 Z" fill="#fff" stroke="${COR.primaria}" stroke-width="5" stroke-linejoin="round"/><path d="M-15 10 L85 -60" stroke="${COR.primaria}" stroke-width="5"/></g>
<circle id="flash" r="20" fill="none" stroke="${COR.primaria}" stroke-width="8" style="display:none"/>

<!-- ================= fecho (cena 7) ================= -->
<g id="fin">
  <g id="fin-logo" transform="translate(540 440)"><g transform="translate(-300 -50)">${logo(100)}</g>${txt(-180, 28, '<tspan fill="' + COR.primaria + '">Te</tspan>Mandei', { tam: 100, peso: 800 })}</g>
  <g id="fin-t1">${txt(540, 700, '14 dias grátis', { tam: 118, peso: 500, ancora: 'middle' })}</g>
  <g id="fin-t2">${txt(540, 820, 'sem cartão de crédito', { tam: 56, cor: COR.muted, ancora: 'middle' })}</g>
  <g id="fin-url"><rect x="250" y="930" width="580" height="104" rx="52" fill="${COR.texto}"/>${txt(540, 1000, 'temandei.com.br', { tam: 56, peso: 500, cor: '#fff', ancora: 'middle' })}</g>
  <g clip-path="url(#cl-fin)">
    <g id="fin-ana"><g transform="translate(110 1260) scale(.85)">${ana('feliz')}</g></g>
    <g id="fin-marta"><g transform="translate(590 1260) scale(.85)">${marta('feliz')}</g></g>
    <line id="fin-ba" x1="365" y1="1560" x2="450" y2="1400" stroke="${COR.primaria}" stroke-width="44" stroke-linecap="round"/><circle id="fin-ma" cx="450" cy="1400" r="26" fill="#E9B48C"/>
    <line id="fin-bm" x1="675" y1="1560" x2="590" y2="1400" stroke="#B7BEF3" stroke-width="44" stroke-linecap="round"/><circle id="fin-mm" cx="590" cy="1400" r="26" fill="${PELE_M}"/>
  </g>
  <rect x="60" y="1700" width="960" height="44" rx="22" fill="${COR.suave2}"/>
</g>`;

const CSS = `${FONTES}
  *{box-sizing:border-box}html,body{margin:0}body{font-family:Roboto,system-ui,sans-serif;color:${COR.texto};background:${COR.fundo};overflow:hidden}
  #stage{position:relative;width:${W}px;height:${H}px;overflow:hidden}
  .b{position:absolute;border-radius:50%;filter:blur(120px)}
  .b1{width:980px;height:900px;left:-300px;top:-300px;background:${COR.suave};opacity:.8}
  .b2{width:900px;height:800px;right:-320px;bottom:-300px;background:${COR.suave2};opacity:.55}
  #leg{position:absolute;left:0;right:0;top:110px;display:flex;justify-content:center;align-items:center;gap:24px;padding:0 70px;font:500 62px/1.12 Roboto;letter-spacing:-1px}
  #leg .n{flex:none;width:92px;height:92px;border-radius:50%;background:${COR.primaria};color:#fff;font:700 54px/92px 'Plus Jakarta Sans',Roboto;text-align:center;letter-spacing:0}
  #leg .t{max-width:820px;text-align:left}#leg.c .t{text-align:center}
  svg{position:absolute;left:0;top:0}`;

const html = `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body><div id="stage"><div class="b b1"></div><div class="b b2"></div>
  <div id="leg"></div><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${cenario}</svg></div></body></html>`;

const b = await chromium.launch({ channel: 'chromium' });
const pg = await b.newPage({ viewport: { width: W, height: H } });
await pg.setContent(html, { waitUntil: 'load' });
await pg.evaluate(() => document.fonts.ready);
await pg.evaluate((t) => { window.T = t; }, T);
await pg.addScriptTag({ path: join(aqui, 'pagina.js') });

if (SO_QUADROS) {
  for (const t of SO_QUADROS) {
    await pg.evaluate((x) => quadro(x), t);
    await pg.screenshot({ path: join(SAIDA, `q-${String(t).replace('.', '_')}.png`) });
  }
  console.log('Quadros em ' + SAIDA);
} else {
  const saida = join(SAIDA, 'animacao-sem-audio.mp4');
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '15', '-threads', '2', '-pix_fmt', 'yuv420p', '-r', String(FPS), saida], { stdio: ['pipe', 'inherit', 'inherit'] });
  const fim = new Promise((ok, erro) => { ff.on('exit', (c) => (c === 0 ? ok() : erro(new Error('ffmpeg saiu com ' + c)))); });
  const n = Math.round(T.total * FPS);
  for (let i = 0; i < n; i++) {
    await pg.evaluate((x) => quadro(x), i / FPS);
    const buf = await pg.screenshot({ type: 'jpeg', quality: 93 });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (i % 90 === 0) console.log(`quadro ${i}/${n}`);
  }
  ff.stdin.end();
  await fim;
  console.log('Gerado: ' + saida);
}
await b.close();
