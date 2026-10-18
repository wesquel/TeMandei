#!/usr/bin/env node
// Backup e restauração do Postgres local (e dos arquivos enviados), sem nada além do Docker e do Node.
//
//   node tools/db-backup.mjs backup                  -> backups/<data-hora>/coleta.dump (+ arquivos.tar.gz)
//   node tools/db-backup.mjs verify  [pasta]         -> restaura numa base de teste e confere (não toca na base de verdade)
//   node tools/db-backup.mjs restore [pasta] --db X  -> restaura em X (padrão: coleta_restore, que não existe no dia a dia)
//   node tools/db-backup.mjs restore [pasta] --db coleta --sobrescrever   -> SUBSTITUI a base de verdade
//
// Sem [pasta], usa o backup mais recente. Veja docs/runbooks/backup-e-restauracao.md.
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, createReadStream, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BACKUPS = join(root, 'backups');
const FILES_DIR = join(root, 'backend', 'data', 'files');
const SERVICE = 'postgres';
const SUPERUSER = 'postgres';
const SOURCE_DB = 'coleta';

const [command, ...rest] = process.argv.slice(2);
const flags = new Set(rest.filter((a) => a.startsWith('--') && !a.startsWith('--db')));
const dbIndex = rest.indexOf('--db');
const dbName = dbIndex >= 0 ? rest[dbIndex + 1] : null;
const positional = rest.filter((a, i) => !a.startsWith('--') && (dbIndex < 0 || i !== dbIndex + 1));

function compose(args, options = {}) {
  return spawnSync('docker', ['compose', ...args], { cwd: root, encoding: 'utf8', ...options });
}

function psql(db, sql, user = SUPERUSER, password) {
  const env = password ? { ...process.env, PGPASSWORD: password } : process.env;
  const args = ['exec', '-T'];
  if (password) args.push('-e', `PGPASSWORD=${password}`);
  args.push(SERVICE, 'psql', '-U', user, '-d', db, '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql);
  const result = compose(args, { env });
  if (result.status !== 0) throw new Error(`psql falhou: ${result.stderr || result.stdout}`);
  return result.stdout.trim();
}

function latest() {
  if (!existsSync(BACKUPS)) throw new Error('Não há backups. Rode: node tools/db-backup.mjs backup');
  const dirs = readdirSync(BACKUPS).filter((d) => existsSync(join(BACKUPS, d, 'coleta.dump'))).sort();
  if (dirs.length === 0) throw new Error('Não há backups em ' + BACKUPS);
  return join(BACKUPS, dirs.at(-1));
}

function pipeToFile(args, file) {
  return new Promise((done, fail) => {
    const child = spawn('docker', ['compose', ...args], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = createWriteStream(file);
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    child.stdout.pipe(out);
    child.on('close', (code) => (code === 0 ? done() : fail(new Error(`${args.join(' ')} saiu com ${code}: ${err}`))));
  });
}

function pipeFromFile(args, file) {
  return new Promise((done, fail) => {
    const child = spawn('docker', ['compose', ...args], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    createReadStream(file).pipe(child.stdin);
    child.on('close', (code) => (code === 0 ? done(err) : fail(new Error(`${args.join(' ')} saiu com ${code}: ${err}`))));
  });
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function backup() {
  const dir = join(BACKUPS, stamp());
  mkdirSync(dir, { recursive: true });
  // -Fc: formato próprio do Postgres, comprimido, que permite restaurar tabela por tabela. Inclui políticas de RLS, funções e GRANTs.
  await pipeToFile(['exec', '-T', SERVICE, 'pg_dump', '-U', SUPERUSER, '-Fc', SOURCE_DB], join(dir, 'coleta.dump'));
  let files = 'nenhum arquivo enviado ainda';
  if (existsSync(FILES_DIR) && readdirSync(FILES_DIR).length > 0) {
    const tar = spawnSync('tar', ['-czf', 'arquivos.tar.gz', '-C', FILES_DIR, '.'], { cwd: dir, encoding: 'utf8' }); // caminho relativo: o tar do Git Bash toma "C:" por um host
    if (tar.status !== 0) throw new Error('tar falhou: ' + tar.stderr);
    files = `arquivos.tar.gz (${(statSync(join(dir, 'arquivos.tar.gz')).size / 1024).toFixed(0)} KB)`;
  }
  console.log(`Backup em ${dir}\n  coleta.dump (${(statSync(join(dir, 'coleta.dump')).size / 1024).toFixed(0)} KB)\n  ${files}`);
  return dir;
}

async function restore(dir, db, { overwrite = false } = {}) {
  if (db === SOURCE_DB && !overwrite) {
    throw new Error('Isto substituiria a base de verdade. Se é isso mesmo, repita com --sobrescrever.');
  }
  psql('postgres', `drop database if exists ${db} with (force)`);
  psql('postgres', `create database ${db} owner coleta_owner`);
  // --no-owner + --role: tudo fica do coleta_owner (como depois das migrações), e os GRANTs e as políticas de RLS voltam junto.
  const stderr = await pipeFromFile(['exec', '-T', SERVICE, 'pg_restore', '-U', SUPERUSER, '-d', db, '--no-owner', '--role=coleta_owner'],
    join(dir, 'coleta.dump'));
  if (/error/i.test(stderr)) console.warn('pg_restore avisou:\n' + stderr);
  console.log(`Restaurado em "${db}".`);
}

function tableCounts(db) {
  const tables = psql(db, "select tablename from pg_tables where schemaname = 'public' order by 1").split('\n').filter(Boolean);
  const counts = {};
  for (const t of tables) counts[t] = Number(psql(db, `select count(*) from "${t}"`));
  return counts;
}

async function verify(dir) {
  const scratch = 'coleta_verify';
  await restore(dir, scratch);
  try {
    const restored = tableCounts(scratch);
    const tables = Object.keys(restored);
    const problems = [];

    // 1) mesmas tabelas e mesmas linhas que o backup viu (a base viva pode ter mudado desde então: só avisamos a diferença)
    const live = tableCounts(SOURCE_DB);
    const different = tables.filter((t) => restored[t] !== live[t]);
    console.log(`${tables.length} tabelas restauradas; ${tables.reduce((s, t) => s + restored[t], 0)} linhas no total.`);
    if (different.length) console.log(`  (a base viva mudou desde o backup em: ${different.join(', ')})`);

    // 2) o isolamento sobreviveu: o papel da aplicação, sem contexto de escritório, não vê linha nenhuma
    const rls = psql(scratch, 'select count(*) from escritorio', 'coleta_app', 'app_dev');
    if (rls !== '0') problems.push(`o RLS não funcionou na base restaurada: coleta_app viu ${rls} escritórios sem contexto`);
    const policies = Number(psql(scratch, 'select count(*) from pg_policies'));
    const livePolicies = Number(psql(SOURCE_DB, 'select count(*) from pg_policies'));
    if (policies !== livePolicies) problems.push(`políticas de RLS: ${policies} restauradas contra ${livePolicies} na base viva`);
    console.log(`RLS: ${policies} políticas; coleta_app sem contexto vê ${rls} escritórios.`);

    // 3) o histórico de migrações veio inteiro (a aplicação sobe contra esta base sem migrar nada)
    const migrations = psql(scratch, "select count(*) from flyway_schema_history where success");
    const liveMigrations = psql(SOURCE_DB, "select count(*) from flyway_schema_history where success");
    if (migrations !== liveMigrations) problems.push(`migrações: ${migrations} restauradas contra ${liveMigrations}`);
    console.log(`Migrações aplicadas: ${migrations}.`);

    // 4) o papel do sistema continua enxergando tudo, e o da aplicação continua conseguindo escrever (GRANTs)
    const system = Number(psql(scratch, 'select count(*) from escritorio', 'coleta_system', 'system_dev'));
    if (system !== restored.escritorio) problems.push(`coleta_system viu ${system} escritórios em vez de ${restored.escritorio}`);
    const canWrite = psql(scratch, "select has_table_privilege('coleta_app', 'cliente', 'INSERT')");
    if (canWrite !== 't') problems.push('coleta_app perdeu o INSERT em cliente');

    // 5) cada arquivo que o banco diz ter (CONCLUIDO) está no pacote de arquivos: banco e disco são um backup só
    const archive = join(dir, 'arquivos.tar.gz');
    const keys = psql(scratch, "select chave from arquivo where status = 'CONCLUIDO'").split(/\r?\n/).filter(Boolean);
    if (existsSync(archive)) {
      const listing = spawnSync('tar', ['-tzf', 'arquivos.tar.gz'], { cwd: dir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
      if (listing.status !== 0) problems.push('não consegui ler arquivos.tar.gz: ' + listing.stderr);
      else {
        const inArchive = new Set(listing.stdout.split(/\r?\n/).map((l) => l.trim().replace(/^\.\//, '')));
        const missing = keys.filter((k) => !inArchive.has(k));
        if (missing.length) problems.push(`${missing.length} de ${keys.length} arquivos do banco não estão em arquivos.tar.gz (ex.: ${missing[0]})`);
        else console.log(`Arquivos: os ${keys.length} arquivos concluídos do banco estão no pacote.`);
      }
    } else if (keys.length) {
      problems.push(`o banco tem ${keys.length} arquivos concluídos mas o backup não tem arquivos.tar.gz`);
    }

    if (problems.length) {
      console.error('FALHOU:\n - ' + problems.join('\n - '));
      process.exitCode = 1;
    } else {
      console.log('Restauração conferida: tabelas, RLS, GRANTs e migrações.');
    }
  } finally {
    psql('postgres', `drop database if exists ${scratch} with (force)`);
  }
}

try {
  if (command === 'backup') {
    await backup();
  } else if (command === 'verify') {
    await verify(positional[0] ? resolve(positional[0]) : latest());
  } else if (command === 'restore') {
    await restore(positional[0] ? resolve(positional[0]) : latest(), dbName ?? 'coleta_restore', { overwrite: flags.has('--sobrescrever') });
  } else {
    console.error('Uso: node tools/db-backup.mjs backup | verify [pasta] | restore [pasta] [--db nome] [--sobrescrever]');
    process.exitCode = 2;
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
