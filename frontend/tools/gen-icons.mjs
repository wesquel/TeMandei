/*
 * Gera shared/design/icons.ts com os ícones Lucide usados pelas telas (design system: Lucide, traço ~1,75 px,
 * sempre ao lado de texto). Só os ícones listados entram no pacote; `lucide-static` é dependência de
 * desenvolvimento. Para usar um ícone novo: acrescente o nome abaixo e rode `npm run icons`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const names = [
  'arrow-left', 'ban', 'briefcase', 'calendar-days', 'camera', 'check', 'chevron-right', 'circle-alert',
  'circle-check', 'clock', 'copy', 'file-text', 'file-up', 'folder-open', 'house', 'inbox', 'key-round', 'library-big',
  'link', 'list-checks', 'lock', 'log-out', 'message-circle', 'plus', 'refresh-cw', 'search', 'send', 'shield-check',
  'sparkles', 'trash-2', 'upload', 'user-plus', 'users', 'x', 'triangle-alert', 'file-spreadsheet', 'image',
  'layout-dashboard', 'settings', 'mail', 'user', 'phone', 'download', 'eye', 'pencil', 'archive', 'rotate-ccw', 'arrow-right',
];

const entries = names.map((name) => {
  const svg = readFileSync(join(root, 'node_modules/lucide-static/icons', `${name}.svg`), 'utf8');
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/\s+/g, ' ').trim();
  return `  '${name}': '${inner}',`;
});

writeFileSync(
  join(root, 'shared/design/icons.ts'),
  `// GERADO por tools/gen-icons.mjs (Lucide, licença ISC). Não edite à mão.\nexport const ICONS: Record<string, string> = {\n${entries.join('\n')}\n};\n\nexport type IconName = keyof typeof ICONS;\n`,
);
console.log(`${names.length} ícones gerados`);
