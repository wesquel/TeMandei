/*
 * Quadros ESTÁTICOS do teaser animado, para aprovar o estilo antes de animar:
 *   elenco.png  as duas personagens com três expressões cada
 *   cena1.png   Ana no fim do mês, com as mensagens chegando
 *   cena3.png   Marta no salão abrindo o link no celular
 * Uso: node e2e/teaser-animado/quadros.mjs [pasta-de-saida]   (padrão: %TEMP%/temandei-teaser/quadros)
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { FONTES } from '../video-estilo/estilo.mjs';
import { ana, marta, braco, COR } from './personagens.mjs';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SAIDA = resolve(process.argv[2] ?? join(tmpdir(), 'temandei-teaser', 'quadros'));
mkdirSync(SAIDA, { recursive: true });
const LOGO = readFileSync(join(raiz, 'frontend', 'projects', 'office-app', 'public', 'icon.svg'), 'utf8');
const W = 1080, H = 1920;

const BASE = `${FONTES}
  *{box-sizing:border-box}html,body{margin:0}body{font-family:Roboto,system-ui,sans-serif;color:${COR.texto};position:relative;overflow:hidden;background:${COR.fundo}}
  .b{position:absolute;border-radius:50%;filter:blur(120px)}
  .b1{width:980px;height:900px;left:-300px;top:-300px;background:${COR.suave};opacity:.8}
  .b2{width:900px;height:800px;right:-320px;bottom:-300px;background:${COR.suave2};opacity:.55}
  svg{display:block}
  .legenda{position:absolute;left:0;right:0;top:120px;display:flex;justify-content:center;padding:0 70px}
  .legenda div{font:500 62px/1.12 Roboto;letter-spacing:-1px;text-align:center;max-width:900px}
  .num{display:inline-block;width:88px;height:88px;border-radius:50%;background:${COR.primaria};color:#fff;font:700 52px/88px 'Plus Jakarta Sans',Roboto;text-align:center;margin-right:22px;vertical-align:middle}`;
const FUNDO = '<div class="b b1"></div><div class="b b2"></div>';

/** Balão de mensagem (genérico, sem a marca do WhatsApp). */
const balao = (x, y, texto, { w = 360, cor = '#fff', borda = COR.suave2, rot = 0 } = {}) => `
  <g transform="translate(${x} ${y}) rotate(${rot})">
    <rect width="${w}" height="92" rx="26" fill="${cor}" stroke="${borda}" stroke-width="3" filter="url(#sombra)"/>
    <circle cx="34" cy="46" r="13" fill="#2FCB6E"/>
    <text x="62" y="58" font-family="Roboto" font-size="34" font-weight="500" fill="${COR.texto}">${texto}</text>
  </g>`;
const DEFS = `<defs><filter id="sombra" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#1B2250" flood-opacity=".16"/></filter></defs>`;

const paginas = {
  elenco: `<div style="position:relative;width:${W}px;height:${H}px">${FUNDO}
    <div class="legenda" style="top:70px"><div>Elenco do teaser</div></div>
    <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0">
      <text x="540" y="230" text-anchor="middle" font-family="Roboto" font-size="40" font-weight="500" fill="${COR.primaria}">Ana, a contadora</text>
      <g transform="translate(20 260) scale(.9)">${ana('cansada')}</g>
      <g transform="translate(380 260) scale(.9)">${ana('normal')}</g>
      <g transform="translate(740 260) scale(.9)">${ana('feliz')}</g>
      <text x="200" y="800" text-anchor="middle" font-family="Roboto" font-size="30" fill="${COR.muted}">cansada</text>
      <text x="540" y="800" text-anchor="middle" font-family="Roboto" font-size="30" fill="${COR.muted}">normal</text>
      <text x="880" y="800" text-anchor="middle" font-family="Roboto" font-size="30" fill="${COR.muted}">aliviada</text>
      <text x="540" y="1000" text-anchor="middle" font-family="Roboto" font-size="40" font-weight="500" fill="${COR.primaria}">Marta, a cliente</text>
      <g transform="translate(20 1030) scale(.9)">${marta('normal')}</g>
      <g transform="translate(380 1030) scale(.9)">${marta('esqueci')}</g>
      <g transform="translate(740 1030) scale(.9)">${marta('feliz')}</g>
      <text x="200" y="1570" text-anchor="middle" font-family="Roboto" font-size="30" fill="${COR.muted}">atenta</text>
      <text x="540" y="1570" text-anchor="middle" font-family="Roboto" font-size="30" fill="${COR.muted}">"esqueci" 😅</text>
      <text x="880" y="1570" text-anchor="middle" font-family="Roboto" font-size="30" fill="${COR.muted}">feliz</text>
    </svg></div>`,

  // ---- cena 1: Ana na mesa, papéis, mensagens chegando
  cena1: `<div style="position:relative;width:${W}px;height:${H}px">${FUNDO}
    <div class="legenda"><div>Fim de mês: correndo atrás de documento no WhatsApp</div></div>
    <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0">${DEFS}
      <rect x="60" y="560" width="960" height="860" rx="60" fill="#fff" opacity=".55"/>
      <rect x="130" y="620" width="260" height="330" rx="18" fill="#DDE1FA"/><rect x="150" y="650" width="150" height="14" rx="7" fill="#B8BFF1"/><rect x="150" y="684" width="190" height="14" rx="7" fill="#B8BFF1"/>
      <g transform="translate(190 540) scale(1.7)">${ana('cansada')}</g>
      ${balao(640, 650, 'Falta o extrato', { rot: 4 })}
      ${balao(660, 790, 'Já mandei ontem!', { rot: -3, w: 380 })}
      ${balao(600, 930, 'Esqueci 😅', { rot: 3, w: 300 })}
      <rect x="40" y="1190" width="1000" height="360" rx="40" fill="#fff" filter="url(#sombra)"/>
      <rect x="40" y="1190" width="1000" height="40" rx="20" fill="${COR.suave}"/>
      <g transform="translate(300 1080)"><rect width="480" height="300" rx="26" fill="#2A2F57"/><rect x="14" y="14" width="452" height="272" rx="16" fill="#3A4075"/>
        <circle cx="240" cy="150" r="22" fill="#5A619B"/></g>
      <rect x="250" y="1372" width="580" height="30" rx="15" fill="#B8BFF1"/>
      <rect x="760" y="1290" width="220" height="170" rx="22" fill="#F5F6FE" stroke="${COR.suave2}" stroke-width="3" transform="rotate(8 870 1375)"/>
      <rect x="100" y="1290" width="200" height="150" rx="14" fill="#fff" stroke="${COR.suave2}" stroke-width="3" transform="rotate(-7 200 1365)"/>
      <rect x="130" y="1320" width="140" height="12" rx="6" fill="${COR.suave2}" transform="rotate(-7 200 1365)"/>
      <rect x="130" y="1350" width="110" height="12" rx="6" fill="${COR.suave2}" transform="rotate(-7 200 1365)"/>
      <g transform="translate(820 1180) rotate(-12)"><rect width="150" height="250" rx="26" fill="#14161F"/><rect x="9" y="9" width="132" height="232" rx="19" fill="#F1F2FA"/>
        <circle cx="75" cy="60" r="12" fill="#2FCB6E"/><rect x="28" y="95" width="94" height="22" rx="11" fill="${COR.suave2}"/><rect x="28" y="128" width="70" height="22" rx="11" fill="${COR.suave2}"/></g>
    </svg></div>`,

  // ---- cena 3: Marta no salão, abrindo o link
  cena3: `<div style="position:relative;width:${W}px;height:${H}px">${FUNDO}
    <div class="legenda"><div><span class="num">2</span>O cliente abre no celular</div></div>
    <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0">${DEFS}
      <rect x="60" y="440" width="960" height="1120" rx="60" fill="#fff" opacity=".55"/>
      <rect x="110" y="500" width="300" height="420" rx="150" fill="#E3E6FB" stroke="${COR.suave2}" stroke-width="6"/>
      <rect x="170" y="560" width="180" height="300" rx="90" fill="#F6F7FF"/>
      <rect x="710" y="520" width="200" height="300" rx="22" fill="#F5F6FE" stroke="${COR.suave2}" stroke-width="4"/>
      <rect x="730" y="545" width="160" height="10" rx="5" fill="${COR.suave2}"/><rect x="730" y="575" width="110" height="10" rx="5" fill="${COR.suave2}"/>
      <rect x="745" y="690" width="40" height="110" rx="12" fill="${COR.primaria}" opacity=".75"/><rect x="805" y="710" width="40" height="90" rx="12" fill="#8A94E8"/>
      <g transform="translate(190 400) scale(1.7)">${marta('normal')}</g>
      <g transform="translate(400 880)"><rect width="260" height="480" rx="42" fill="#14161F" filter="url(#sombra)"/><rect x="14" y="14" width="232" height="452" rx="30" fill="#fff"/>
        <g transform="translate(80 44)">${LOGO.replace('<svg', '<svg width="100" height="100"')}</g>
        <rect x="40" y="170" width="180" height="22" rx="11" fill="${COR.texto}"/><rect x="40" y="210" width="140" height="16" rx="8" fill="${COR.suave2}"/>
        <rect x="40" y="246" width="180" height="16" rx="8" fill="${COR.suave2}"/>
        <rect x="40" y="390" width="180" height="56" rx="28" fill="${COR.primaria}"/><text x="130" y="427" text-anchor="middle" font-family="Roboto" font-size="24" font-weight="500" fill="#fff">Começar</text></g>
      ${braco(320, 960, 420, 1190, '#B7BEF3', '#B97B5C', 52)}
      ${braco(760, 960, 650, 1190, '#B7BEF3', '#B97B5C', 52)}
      <rect x="40" y="1380" width="1000" height="200" rx="40" fill="#fff" filter="url(#sombra)"/>
      <g transform="translate(760 720) rotate(-14)"><path d="M0 40 L170 0 L90 120 L70 70 Z" fill="#fff" stroke="${COR.primaria}" stroke-width="5" stroke-linejoin="round"/><path d="M70 70 L170 0" stroke="${COR.primaria}" stroke-width="5"/></g>
      <g transform="translate(530 1070)"><circle r="52" fill="#fff" stroke="${COR.suave2}" stroke-width="3" filter="url(#sombra)"/>
        <path d="M-13 -4 v-14 a13 13 0 0 1 26 0 v14" stroke="${COR.muted}" stroke-width="6" fill="none"/><rect x="-20" y="-4" width="40" height="32" rx="7" fill="${COR.muted}"/>
        <path d="M-38 -38 L38 38" stroke="#D6342C" stroke-width="8" stroke-linecap="round"/></g>
    </svg></div>`,
};

const b = await chromium.launch({ channel: 'chromium' });
for (const [nome, html] of Object.entries(paginas)) {
  const pg = await b.newPage({ viewport: { width: W, height: H } });
  await pg.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${BASE}</style></head><body>${html}</body></html>`, { waitUntil: 'load' });
  await pg.evaluate(() => document.fonts.ready);
  await pg.screenshot({ path: join(SAIDA, nome + '.png') });
  await pg.close();
}
await b.close();
console.log('Quadros em ' + SAIDA);
