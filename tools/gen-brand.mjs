// Gera os arquivos da marca TeMandei (logomarca V1, contexto/TeMandei — Logomarca.pdf) a partir de UM desenho do símbolo:
//   icon.svg (símbolo em azul, fundo claro) e icon-dark.svg (tile mais claro, para fundo escuro) nos 3 projetos,
//   favicon-32.png, favicon.ico, apple-touch-icon.png e (painel) icon-192.png / icon-512.png.
// O nome ao lado do símbolo NÃO é imagem: é texto em Plus Jakarta Sans ExtraBold (frontend/shared/design/anil/brand.css).
//
// Uso:  node tools/gen-brand.mjs        (precisa de `cd e2e && npm install`, por causa do Chromium do Playwright)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'e2e', 'package.json'));
const { chromium } = require('playwright');

const AZUL = '#0013B7';
const AZUL_ESCURO = '#3D4AFF';
const LARANJA = '#F26B1D';

/** O símbolo "documento conferido": tile arredondado, folha branca com a dobra laranja e o visto. Medido sobre a prancha do PDF (1024 x 1024). */
function simbolo({ tile, visto, cantos = 245, escala = 1 }) {
  const t = escala === 1 ? '' : ` transform="translate(512 512) scale(${escala}) translate(-512 -512)"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <rect width="1024" height="1024" rx="${cantos}" fill="${tile}"/>
  <g${t}>
    <path fill="#FFFFFF" d="M327 208H576L753 382V793Q753 847 699 847H327Q273 847 273 793V262Q273 208 327 208Z"/>
    <path fill="${LARANJA}" d="M576 208L753 382H642A66 66 0 0 1 576 316Z"/>
    <path fill="none" stroke="${visto}" stroke-width="80" stroke-linecap="round" stroke-linejoin="round" d="M393 576L487 671L656 486"/>
  </g>
</svg>
`;
}

const claro = simbolo({ tile: AZUL, visto: AZUL });
const escuro = simbolo({ tile: AZUL_ESCURO, visto: AZUL_ESCURO });
const iosCheio = simbolo({ tile: AZUL, visto: AZUL, cantos: 0, escala: 1.12 }); // o iOS arredonda sozinho: tile até a borda

/** SVG como data URI em CSS: aspas simples, # e < > escapados, numa linha só. */
const dataUri = (svg) => encodeURIComponent(svg.replace(/\s*\n\s*/g, '').replace(/"/g, "'")).replace(/%20/g, ' ').replace(/%2F/g, '/').replace(/%3D/g, '=').replace(/%3A/g, ':').replace(/%2C/g, ',').replace(/%27/g, "'");

const cssMarca = join(root, 'frontend', 'shared', 'design', 'anil', 'brand.css');
const css = readFileSync(cssMarca, 'utf8');
const novo = css.replace(/\/\* mark:start[^*]*\*\/[\s\S]*?\/\* mark:end \*\//,
  `/* mark:start (gerado por tools/gen-brand.mjs, igual a icon.svg e icon-dark.svg) */
.logo__mark { background-image: url("data:image/svg+xml,${dataUri(escuro)}"); }
[data-theme="light"] .logo__mark { background-image: url("data:image/svg+xml,${dataUri(claro)}"); }
/* mark:end */`);
if (novo === css && !css.includes('mark:start')) throw new Error('brand.css sem os marcadores mark:start/mark:end');
writeFileSync(cssMarca, novo);

const projetos = [
  { pasta: join(root, 'frontend', 'projects', 'office-app', 'public'), manifesto: true },
  { pasta: join(root, 'frontend', 'projects', 'client-page', 'public'), manifesto: false },
];

const browser = await chromium.launch();
async function png(svg, tamanho) {
  const page = await browser.newPage({ viewport: { width: tamanho, height: tamanho }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><body style="margin:0;background:transparent"><div style="width:${tamanho}px;height:${tamanho}px">${svg.replace('width="1024" height="1024"', `width="${tamanho}" height="${tamanho}"`)}</div></body>`);
  const buf = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: tamanho, height: tamanho } });
  await page.close();
  return buf;
}

/** ICO com PNGs dentro (vale desde o Windows Vista e em todos os navegadores). */
function ico(imagens) {
  const cab = Buffer.alloc(6);
  cab.writeUInt16LE(1, 2);
  cab.writeUInt16LE(imagens.length, 4);
  let offset = 6 + 16 * imagens.length;
  const entradas = imagens.map(({ tamanho, buf }) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(tamanho >= 256 ? 0 : tamanho, 0);
    e.writeUInt8(tamanho >= 256 ? 0 : tamanho, 1);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(buf.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += buf.length;
    return e;
  });
  return Buffer.concat([cab, ...entradas, ...imagens.map((i) => i.buf)]);
}

const p16 = await png(claro, 16);
const p32 = await png(claro, 32);
const p48 = await png(claro, 48);
const ios = await png(iosCheio, 180);
const p192 = await png(claro, 192);
const p512 = await png(claro, 512);

for (const { pasta, manifesto } of projetos) {
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, 'icon.svg'), claro);
  writeFileSync(join(pasta, 'icon-dark.svg'), escuro);
  writeFileSync(join(pasta, 'favicon-32.png'), p32);
  writeFileSync(join(pasta, 'favicon.ico'), ico([{ tamanho: 16, buf: p16 }, { tamanho: 32, buf: p32 }, { tamanho: 48, buf: p48 }]));
  writeFileSync(join(pasta, 'apple-touch-icon.png'), ios);
  if (manifesto) {
    writeFileSync(join(pasta, 'icon-192.png'), p192);
    writeFileSync(join(pasta, 'icon-512.png'), p512);
  }
}
await browser.close();
console.log('Marca gerada em office-app/public e client-page/public (a landing copia de client-page na construção).');
