#!/usr/bin/env node
// Ensaio da restauração de UM escritório (tools/db-backup.mjs restore-office), na base de desenvolvimento:
// escolhe o escritório com mais dados, faz um backup, EXCLUI o escritório de verdade (a função de exclusão definitiva), confere que
// sumiu, restaura só ele e confere que voltou igual e que os outros escritórios não mudaram.
//
// Pré-requisito: `make up` (Postgres). Não precisa do backend. Uso: node tools/check-restore-office.mjs
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

function psql(sql) {
  const r = spawnSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'temandei', '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql],
    { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`psql falhou: ${r.stderr}`);
  return r.stdout.trim();
}

function tool(...args) {
  const r = spawnSync(process.execPath, [join(root, 'tools', 'db-backup.mjs'), ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, out: r.stdout + r.stderr };
}

const tables = psql(`select tablename from pg_tables t where schemaname = 'public' and exists (select 1 from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = t.tablename and c.column_name = 'escritorio_id') order by 1`).split(/\r?\n/);

function counts(id) {
  const sql = [`select 'escritorio', count(*) from escritorio where id = '${id}'`,
    ...tables.map((t) => `select '${t}', count(*) from "${t}" where escritorio_id = '${id}'`)].join(' union all ');
  return Object.fromEntries(psql(sql).split(/\r?\n/).map((l) => l.split('|')).map(([t, n]) => [t, Number(n)]));
}

const union = tables.map((t) => `select escritorio_id, count(*) n from "${t}" group by 1`).join(' union all ');
const target = psql(`select escritorio_id from (${union}) x group by 1 order by sum(n) desc limit 1`);
const other = psql(`select id from escritorio where id <> '${target}' order by random() limit 1`);
const email = psql(`select email from usuario where escritorio_id = '${target}' limit 1`);
const before = counts(target);
const otherBefore = counts(other);
console.log(`Escritório do ensaio: ${target} (${Object.values(before).reduce((a, b) => a + b, 0)} linhas), vizinho: ${other}`);

const key = psql(`select chave from arquivo where escritorio_id = '${target}' and status = 'CONCLUIDO' limit 1`);
const filePath = join(root, 'backend', 'data', 'files', key);
const made = tool('backup');
check('o backup foi feito', made.status === 0, made.out.split('\n')[0]);

psql(`select excluir_escritorio_definitivo('${target}')`);
if (key) rmSync(filePath, { force: true }); // a exclusão definitiva também apaga os arquivos do disco
check('a exclusão definitiva apaga o escritório', counts(target).escritorio === 0 && counts(target).cliente === 0);

const dry = tool('restore-office', email);
check('a simulação lista as tabelas e não altera nada', dry.status === 0 && dry.out.includes('Simulação') && counts(target).escritorio === 0, dry.out.split('\n').find((l) => l.startsWith('Escritório')) ?? dry.out.slice(0, 200));
check('a simulação aceita o e-mail de um usuário do escritório', dry.out.includes(target));

const bad = tool('restore-office', "x'; drop table cliente; --@a.com");
check('um e-mail com aspas é recusado antes de virar SQL', bad.status !== 0);

const applied = tool('restore-office', target, '--aplicar');
check('restaurar com --aplicar termina sem erro', applied.status === 0, applied.status === 0 ? '' : applied.out.slice(-400));

const after = counts(target);
const diff = Object.keys(before).filter((t) => before[t] !== after[t]);
check('o escritório volta com as mesmas linhas em todas as tabelas', diff.length === 0, diff.map((t) => `${t}: ${before[t]} -> ${after[t]}`).join(', '));
const otherAfter = counts(other);
check('os outros escritórios não mudaram', Object.keys(otherBefore).every((t) => otherBefore[t] === otherAfter[t]));
if (key) check('o arquivo enviado volta para o disco, vindo do pacote do backup', existsSync(filePath), key);
const orphans = psql(`select count(*) from solicitacao s where s.escritorio_id = '${target}' and not exists (select 1 from cliente c where c.id = s.cliente_id)`);
check('as chaves estrangeiras continuam coerentes (solicitações com cliente)', orphans === '0');

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
