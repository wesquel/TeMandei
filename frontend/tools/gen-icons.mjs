/*
 * Gera shared/design/icons.ts com os ícones Material Symbols Outlined (traço 400, o conjunto do Anil) usados pelas telas:
 * o desenho normal e o preenchido (`-fill`, só para o item ativo do menu). Só os ícones listados entram no pacote, como SVG
 * hospedado no projeto (sem fonte de ícones e sem Google Fonts). `@material-symbols/svg-400` é dependência de
 * desenvolvimento. Para usar um ícone novo: acrescente o nome abaixo e rode `npm run icons`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
  'tune', 'add_circle', 'bolt', 'content_copy', 'bookmark_add', 'arrow_upward', 'arrow_downward',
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

writeFileSync(
  join(root, 'shared/design/icons.ts'),
  `// GERADO por tools/gen-icons.mjs (Material Symbols Outlined, licença Apache 2.0). Não edite à mão.\n` +
    `// viewBox "0 -960 960 960"; o desenho preenchido é usado no item ativo do menu.\n` +
    `export const ICONS: Record<string, string> = {\n${plain.join('\n')}\n};\n\n` +
    `export const ICONS_FILL: Record<string, string> = {\n${filled.join('\n')}\n};\n`,
);
console.log(`${new Set(names).size} ícones gerados`);
