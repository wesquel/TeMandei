/*
 * Gera shared/design/icons.ts com os ícones Material Symbols Outlined (traço 400, o conjunto do Anil) usados pelas telas:
 * o desenho normal e o preenchido (`-fill`, só para o item ativo do menu). Só os ícones listados entram no pacote, como SVG
 * hospedado no projeto (sem fonte de ícones e sem Google Fonts). `@material-symbols/svg-400` é dependência de
 * desenvolvimento. Para usar um ícone novo: acrescente o nome abaixo e rode `npm run icons`.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const names = [
  'add', 'archive', 'arrow_back', 'arrow_forward', 'block', 'call', 'calendar_month', 'check', 'check_circle',
  'checklist', 'chevron_right', 'chat', 'close', 'content_copy', 'dark_mode', 'dashboard', 'delete', 'description',
  'download', 'edit', 'error', 'folder_open', 'group', 'home', 'image', 'inbox', 'info', 'key', 'light_mode',
  'link', 'lock', 'logout', 'mail', 'person', 'person_add', 'photo_camera', 'refresh', 'schedule', 'search', 'send',
  'settings', 'stars', 'table_view', 'trending_up', 'undo', 'upload', 'upload_file', 'verified_user', 'visibility',
  'warning', 'work', 'attach_money', 'event', 'help', 'edit_note', 'radio_button_unchecked', 'task_alt', 'celebration',
  'chevron_left', 'flag', 'waving_hand', 'keyboard_arrow_down', 'fact_check', 'visibility_off', 'history', 'open_in_new',
  'pause', 'play_arrow', 'event_repeat', 'credit_card', 'science', 'admin_panel_settings', 'gavel',
  'account_circle', 'devices', 'drag_indicator', 'more_vert', 'library_add', 'playlist_add', 'content_paste', 'keyboard_arrow_up',
  'play_circle', 'tune', 'add_circle', 'bolt', 'content_copy', 'bookmark_add', 'menu', 'arrow_upward', 'arrow_downward',
];

const dir = join(root, 'node_modules/@material-symbols/svg-400/outlined');
const inner = (file) =>
  readFileSync(join(dir, file), 'utf8').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/\s+/g, ' ').trim();

const plain = [];
const filled = [];
for (const name of [...new Set(names)]) { // sem repetir: um nome repetido quebraria o objeto gerado
  plain.push(`  '${name}': '${inner(`${name}.svg`)}',`);
  const fillFile = `${name}-fill.svg`;
  filled.push(`  '${name}': '${inner(existsSync(join(dir, fillFile)) ? fillFile : `${name}.svg`)}',`);
}

const header =
  `// GERADO por tools/gen-icons.mjs (Material Symbols Outlined, licença Apache 2.0). Não edite à mão.\n` +
  `// viewBox "0 -960 960 960"; o desenho preenchido é usado no item ativo do menu.\n`;
const table = (entries) => `{\n${entries.join('\n')}\n}`;

writeFileSync(
  join(root, 'shared/design/icons.ts'),
  `${header}export const ICONS: Record<string, string> = ${table(plain)};\n\n` +
    `export const ICONS_FILL: Record<string, string> = ${table(filled)};\n`,
);

// A página do cliente carrega só os ícones que ela cita (o angular.json troca icons.ts por este arquivo no build dela), para o
// pacote do celular não pagar pelos ~60 ícones do painel. Procura, no código dela e nos componentes compartilhados, todo texto
// entre aspas que seja nome de ícone (pega também `cond ? 'a' : 'b'`); sobrar um nome é inofensivo, faltar seria um ícone vazio.
const unique = [...new Set(names)];
function sources(folder) {
  return readdirSync(folder).flatMap((entry) => {
    const path = join(folder, entry);
    if (statSync(path).isDirectory()) return sources(path);
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') && !/icons(\.client)?\.ts$/.test(path) ? [path] : [];
  });
}
const used = new Set();
for (const file of [...sources(join(root, 'projects/client-page/src')), ...sources(join(root, 'shared/design'))]) {
  for (const [, token] of readFileSync(file, 'utf8').matchAll(/['"`]([a-z][a-z0-9_]*)['"`]/g)) {
    if (unique.includes(token)) used.add(token);
  }
}
const subset = unique.filter((name) => used.has(name));
writeFileSync(
  join(root, 'shared/design/icons.client.ts'),
  `${header}// Subconjunto da página do cliente (veja o comentário em tools/gen-icons.mjs): ${subset.length} de ${unique.length} ícones, sem os preenchidos.\n` +
    `export const ICONS: Record<string, string> = ${table(plain.filter((_, i) => used.has(unique[i])))};\n\n` +
    `export const ICONS_FILL: Record<string, string> = {};\n`,
);
console.log(`${unique.length} ícones gerados; ${subset.length} na página do cliente`);
