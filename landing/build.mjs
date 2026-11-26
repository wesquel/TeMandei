/*
 * Gera landing/dist: HTML estático sem framework, para carregar rápido e ser lido por buscadores.
 * Junta o design system Anil (tokens, componentes e extensões de frontend/shared/design/anil), Roboto hospedada no
 * projeto e troca <i data-icon="nome"></i> pelo SVG Material Symbols de frontend/shared/design/icons.ts (uma só fonte de
 * ícones para a landing e para os apps).
 *
 * Uso: node landing/build.mjs
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const src = join(root, 'landing', 'src');
const dist = join(root, 'landing', 'dist');
const design = join(root, 'frontend', 'shared', 'design');
const fonts = join(root, 'frontend', 'node_modules', '@fontsource');

if (!existsSync(fonts)) {
  console.error('Rode antes: cd frontend && npm install (as fontes vêm do @fontsource).');
  process.exit(1);
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, 'assets', 'files'), { recursive: true });

// ------------------------------------------------------------------ CSS do design system
const fontFaces = [
  ['roboto', ['300', '400', '500', '700']],
  ['roboto-mono', ['400', '500']],
  ['plus-jakarta-sans', ['800']], // só o nome da marca (brand.css)
];
let css = readFileSync(join(design, 'anil', 'tokens.css'), 'utf8') + '\n';
for (const [family, weights] of fontFaces) {
  for (const weight of weights) {
    const faceCss = readFileSync(join(fonts, family, `latin-${weight}.css`), 'utf8');
    for (const [, name] of faceCss.matchAll(/url\(\.\/files\/([^)]+)\)/g)) {
      cpSync(join(fonts, family, 'files', name), join(dist, 'assets', 'files', name));
    }
    css += faceCss.replace(/\/\*[\s\S]*?\*\//g, '') + '\n';
  }
}
css += readFileSync(join(design, 'anil', 'components.css'), 'utf8') + '\n';
css += readFileSync(join(design, 'anil', 'extensions.css'), 'utf8') + '\n';
css += readFileSync(join(design, 'anil', 'brand.css'), 'utf8') + '\n';
// a landing usa partes do que antes era um arquivo só (alertas, marca, etiquetas): carrega o do painel também
css += readFileSync(join(design, 'anil', 'office.css'), 'utf8');
writeFileSync(join(dist, 'assets', 'design.css'), css);
cpSync(join(src, 'tema.js'), join(dist, 'assets', 'tema.js')); // tema do aparelho; fica em assets/ porque o Nginx só serve da landing o que está lá (o resto cai no painel)

// ------------------------------------------------------------------------- ícones e HTML
const icons = {};
for (const [, name, body] of readFileSync(join(design, 'icons.ts'), 'utf8').split('export const ICONS_FILL')[0]
  .matchAll(/^ {2}'([a-z0-9_]+)': '(.*)',$/gm)) {
  icons[name] = body;
}
let html = readFileSync(join(src, 'index.html'), 'utf8');
const missing = new Set();
html = html.replace(/<i data-icon="([a-z0-9_]+)"(?: data-size="(\d+)")?><\/i>/g, (_, name, size = '20') => {
  if (!icons[name]) {
    missing.add(name);
    return '';
  }
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true" focusable="false">${icons[name]}</svg>`;
});
if (missing.size) {
  console.error('Ícones que faltam em icons.ts (acrescente em tools/gen-icons.mjs e rode npm run icons):', [...missing].join(', '));
  process.exit(1);
}
writeFileSync(join(dist, 'index.html'), html);

for (const file of ['landing.css', 'landing.js']) {
  cpSync(join(src, file), join(dist, file));
}
// vídeo e capa ficam em assets/video: o Nginx só serve da landing o que está em /assets/ (o resto cai no painel)
mkdirSync(join(dist, 'assets', 'video'), { recursive: true });
for (const file of ['teaser.mp4', 'teaser-capa.jpg']) {
  cpSync(join(src, 'media', file), join(dist, 'assets', 'video', file));
}
for (const icon of ['favicon.ico', 'icon.svg', 'favicon-32.png', 'apple-touch-icon.png']) {
  cpSync(join(root, 'frontend', 'projects', 'client-page', 'public', icon), join(dist, icon));
}
console.log('landing/dist pronta');
