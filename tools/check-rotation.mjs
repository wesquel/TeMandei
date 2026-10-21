#!/usr/bin/env node
// Ensaio da rotação de backups (tools/db-backup.mjs rotacionar): numa pasta temporária, com 60 backups diários de mentira,
// confere que ficam os 7 mais recentes e um por semana nas 4 semanas seguintes. Não precisa de Docker. Uso: node tools/check-rotation.mjs
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

const dir = mkdtempSync(join(tmpdir(), 'temandei-rotacao-'));
const pad = (n) => String(n).padStart(2, '0');
const names = [];
for (let back = 0; back < 60; back++) {
  const d = new Date(2026, 9, 18 - back);
  const name = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-020000`;
  names.push(name);
  mkdirSync(join(dir, name));
  writeFileSync(join(dir, name, 'temandei.dump'), 'x');
}
mkdirSync(join(dir, 'outra-pasta')); // o que não é backup não é tocado
writeFileSync(join(dir, 'agendado.log'), 'log');

const run = spawnSync(process.execPath, [join(root, 'tools', 'db-backup.mjs'), 'rotacionar'], { encoding: 'utf8', env: { ...process.env, TEMANDEI_BACKUPS: dir } });
const left = readdirSync(dir).filter((d) => /^\d{8}-\d{6}$/.test(d)).sort().reverse();

check('o comando termina bem', run.status === 0, run.stdout.trim() + run.stderr.trim());
check('os 7 mais recentes ficam', names.slice(0, 7).every((n) => left.includes(n)));
check('depois deles ficam no máximo 4 (um por semana)', left.length >= 8 && left.length <= 11, `${left.length} no total`);
check('o resto some (60 diários viram no máximo 11)', left.length < 60);
check('nada com mais de ~5 semanas fica', !left.includes(names[59]) && !left.includes(names[45]));
check('o que não é backup não é apagado', readdirSync(dir).includes('outra-pasta') && readdirSync(dir).includes('agendado.log'));

rmSync(dir, { recursive: true, force: true });
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
