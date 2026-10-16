/*
 * Confere as traduções: toda chave usada no código tem de existir em public/i18n/pt-BR.json, para nunca
 * aparecer uma chave crua na tela. Também avisa sobre chaves que ninguém usa.
 * Roda em `make check` (npm run i18n:check). Sai com erro se faltar alguma chave.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const projects = ['office-app'];
let failed = false;

for (const project of projects) {
  const dir = join(root, 'projects', project);
  const translations = JSON.parse(readFileSync(join(dir, 'public/i18n/pt-BR.json'), 'utf8'));
  const namespaces = Object.keys(translations);

  const flat = new Set();
  const prefixes = new Set();
  (function walk(node, path) {
    for (const [key, value] of Object.entries(node)) {
      const full = path ? `${path}.${key}` : key;
      if (value && typeof value === 'object') {
        prefixes.add(full + '.');
        walk(value, full);
      } else {
        flat.add(full);
      }
    }
  })(translations, '');

  const files = [];
  (function collect(folder) {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) collect(path);
      else if (path.endsWith('.ts') && !path.endsWith('.spec.ts')) files.push(path);
    }
  })(join(dir, 'src'));

  const pattern = new RegExp(`['"\`](?:${namespaces.join('|')})\\.[A-Za-z0-9_.]*['"\`]`, 'g');
  const used = new Set();
  const missing = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(pattern)) {
      const key = match[0].slice(1, -1);
      if (key.endsWith('.')) {
        // chave montada em tempo de execução (ex.: 'modelos.categorias.' + valor): o prefixo precisa existir
        if (!prefixes.has(key)) missing.push(`${relative(root, file)}: prefixo ${key}`);
        for (const known of flat) if (known.startsWith(key)) used.add(known);
      } else {
        used.add(key);
        if (!flat.has(key)) missing.push(`${relative(root, file)}: ${key}`);
      }
    }
  }

  const unused = [...flat].filter((key) => !used.has(key));
  console.log(`${project}: ${flat.size} textos, ${used.size} em uso`);
  if (unused.length) console.log(`  aviso: ${unused.length} sem uso aparente: ${unused.slice(0, 8).join(', ')}${unused.length > 8 ? '…' : ''}`);
  if (missing.length) {
    failed = true;
    console.error(`  ERRO: ${missing.length} chave(s) usada(s) no código e ausente(s) no JSON:`);
    for (const item of missing) console.error(`    ${item}`);
  }
}

process.exit(failed ? 1 : 0);
