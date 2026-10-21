#!/usr/bin/env node
// Backup e restauração do Postgres local (e dos arquivos enviados), sem nada além do Docker e do Node.
//
//   node tools/db-backup.mjs backup                  -> backups/<data-hora>/temandei.dump (+ arquivos.tar.gz)
//   node tools/db-backup.mjs backup --rotacionar     -> idem e apaga os antigos (fica com 7 diários + 4 semanais)
//   node tools/db-backup.mjs backup --copiar-para D  -> idem e copia a pasta do backup para D (disco externo, pasta sincronizada)
//   node tools/db-backup.mjs agendar [--hora 02:00] [--copiar-para D]  -> agenda o backup diário (Agendador de Tarefas do Windows; cron nos outros)
//   node tools/db-backup.mjs agendar --remover       -> tira o agendamento
//   node tools/db-backup.mjs restore-office <id|e-mail> [pasta]            -> SIMULA a volta de um escritório só (não altera nada)
//   node tools/db-backup.mjs restore-office <id|e-mail> [pasta] --aplicar  -> devolve o escritório à base viva (faz um backup antes)
//   node tools/db-backup.mjs verify  [pasta]         -> restaura numa base de teste e confere (não toca na base de verdade)
//   node tools/db-backup.mjs restore [pasta] --db X  -> restaura em X (padrão: temandei_restore, que não existe no dia a dia)
//   node tools/db-backup.mjs restore [pasta] --db temandei --sobrescrever   -> SUBSTITUI a base de verdade
//
// Sem [pasta], usa o backup mais recente. Veja docs/runbooks/backup-e-restauracao.md.
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, createReadStream, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BACKUPS = process.env.TEMANDEI_BACKUPS ?? join(root, 'backups'); // a variável existe para o ensaio da rotação
const FILES_DIR = join(root, 'backend', 'data', 'files');
const SERVICE = 'postgres';
const SUPERUSER = 'postgres';
const SOURCE_DB = 'temandei';

const [command, ...rest] = process.argv.slice(2);
// opções que levam um valor (`--db X`) e opções simples (`--aplicar`)
const WITH_VALUE = new Set(['--db', '--copiar-para', '--hora']);
const flags = new Set();
const values = {};
const positional = [];
for (let i = 0; i < rest.length; i++) {
  if (WITH_VALUE.has(rest[i])) values[rest[i]] = rest[++i];
  else if (rest[i].startsWith('--')) flags.add(rest[i]);
  else positional.push(rest[i]);
}
const dbName = values['--db'] ?? null;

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
  const dirs = readdirSync(BACKUPS).filter((d) => existsSync(join(BACKUPS, d, 'temandei.dump'))).sort();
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
  await pipeToFile(['exec', '-T', SERVICE, 'pg_dump', '-U', SUPERUSER, '-Fc', SOURCE_DB], join(dir, 'temandei.dump'));
  let files = 'nenhum arquivo enviado ainda';
  if (existsSync(FILES_DIR) && readdirSync(FILES_DIR).length > 0) {
    const tar = spawnSync('tar', ['-czf', 'arquivos.tar.gz', '-C', FILES_DIR, '.'], { cwd: dir, encoding: 'utf8' }); // caminho relativo: o tar do Git Bash toma "C:" por um host
    if (tar.status !== 0) throw new Error('tar falhou: ' + tar.stderr);
    files = `arquivos.tar.gz (${(statSync(join(dir, 'arquivos.tar.gz')).size / 1024).toFixed(0)} KB)`;
  }
  console.log(`Backup em ${dir}\n  temandei.dump (${(statSync(join(dir, 'temandei.dump')).size / 1024).toFixed(0)} KB)\n  ${files}`);
  return dir;
}

/** Mantém os 7 backups mais recentes e o mais recente de cada uma das 4 semanas anteriores; apaga o resto. */
function rotate() {
  const dirs = readdirSync(BACKUPS).filter((d) => /^\d{8}-\d{6}$/.test(d) && existsSync(join(BACKUPS, d, 'temandei.dump'))).sort().reverse();
  const keep = new Set(dirs.slice(0, 7));
  const weekOf = (d) => {
    const date = new Date(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)));
    return Math.floor(date.getTime() / (7 * 86_400_000));
  };
  const weeks = new Set();
  for (const d of dirs) {
    if (keep.has(d)) continue;
    const week = weekOf(d);
    if (!weeks.has(week) && weeks.size < 4) {
      weeks.add(week);
      keep.add(d);
    }
  }
  const removed = dirs.filter((d) => !keep.has(d));
  for (const d of removed) rmSync(join(BACKUPS, d), { recursive: true, force: true });
  console.log(`Rotação: ficam ${keep.size} backups, ${removed.length} apagados.`);
}

/** Cria (ou remove) a tarefa diária. No Windows usa o Agendador de Tarefas; nos outros sistemas só imprime a linha do cron. */
function schedule({ hour, remove, copy }) {
  const name = 'TeMandei backup diario';
  const node = process.execPath;
  const script = join(root, 'tools', 'db-backup.mjs');
  const log = join(BACKUPS, 'agendado.log');
  const extra = copy ? ` --copiar-para "${resolve(copy)}"` : '';
  if (process.platform !== 'win32') {
    const [h, m] = hour.split(':');
    console.log(`Linha para o crontab (crontab -e):\n${Number(m)} ${Number(h)} * * * cd "${root}" && "${node}" "${script}" backup --rotacionar${extra} >> "${log}" 2>&1`);
    return;
  }
  mkdirSync(BACKUPS, { recursive: true });
  const args = remove
    ? ['/Delete', '/TN', name, '/F']
    : ['/Create', '/SC', 'DAILY', '/ST', hour, '/TN', name, '/F', '/TR',
       `cmd /c "cd /d "${root}" && "${node}" "${script}" backup --rotacionar${extra} >> "${log}" 2>&1"`];
  const result = spawnSync('schtasks', args, { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`schtasks falhou: ${result.stderr || result.stdout}`);
  console.log(remove ? `Agendamento "${name}" removido.` : `Agendado: todo dia às ${hour} ("${name}"). Log em ${log}.\nO Docker precisa estar ligado nessa hora; se não estiver, o backup daquele dia falha e o log diz.`);
}

async function restore(dir, db, { overwrite = false } = {}) {
  if (db === SOURCE_DB && !overwrite) {
    throw new Error('Isto substituiria a base de verdade. Se é isso mesmo, repita com --sobrescrever.');
  }
  psql('postgres', `drop database if exists ${db} with (force)`);
  psql('postgres', `create database ${db} owner temandei_owner`);
  // --no-owner + --role: tudo fica do temandei_owner (como depois das migrações), e os GRANTs e as políticas de RLS voltam junto.
  const stderr = await pipeFromFile(['exec', '-T', SERVICE, 'pg_restore', '-U', SUPERUSER, '-d', db, '--no-owner', '--role=temandei_owner'],
    join(dir, 'temandei.dump'));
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
  const scratch = 'temandei_verify';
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
    const rls = psql(scratch, 'select count(*) from escritorio', 'temandei_app', 'app_dev');
    if (rls !== '0') problems.push(`o RLS não funcionou na base restaurada: temandei_app viu ${rls} escritórios sem contexto`);
    const policies = Number(psql(scratch, 'select count(*) from pg_policies'));
    const livePolicies = Number(psql(SOURCE_DB, 'select count(*) from pg_policies'));
    if (policies !== livePolicies) problems.push(`políticas de RLS: ${policies} restauradas contra ${livePolicies} na base viva`);
    console.log(`RLS: ${policies} políticas; temandei_app sem contexto vê ${rls} escritórios.`);

    // 3) o histórico de migrações veio inteiro (a aplicação sobe contra esta base sem migrar nada)
    const migrations = psql(scratch, "select count(*) from flyway_schema_history where success");
    const liveMigrations = psql(SOURCE_DB, "select count(*) from flyway_schema_history where success");
    if (migrations !== liveMigrations) problems.push(`migrações: ${migrations} restauradas contra ${liveMigrations}`);
    console.log(`Migrações aplicadas: ${migrations}.`);

    // 4) o papel do sistema continua enxergando tudo, e o da aplicação continua conseguindo escrever (GRANTs)
    const system = Number(psql(scratch, 'select count(*) from escritorio', 'temandei_system', 'system_dev'));
    if (system !== restored.escritorio) problems.push(`temandei_system viu ${system} escritórios em vez de ${restored.escritorio}`);
    const canWrite = psql(scratch, "select has_table_privilege('temandei_app', 'cliente', 'INSERT')");
    if (canWrite !== 't') problems.push('temandei_app perdeu o INSERT em cliente');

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Tabelas com `escritorio_id`: todas as que pertencem a um escritório. */
function tenantTables(db) {
  return psql(db, `select tablename from pg_tables t where schemaname = 'public' and exists (select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = t.tablename and c.column_name = 'escritorio_id') order by 1`).split(/\r?\n/).filter(Boolean);
}

function columns(db, table) {
  return psql(db, `select column_name from information_schema.columns where table_schema = 'public' and table_name = '${table}' order by ordinal_position`)
    .split(/\r?\n/).filter(Boolean);
}

function copyOut(db, table, cols, id) {
  const where = table === 'escritorio' ? `id = '${id}'` : `escritorio_id = '${id}'`;
  const list = cols.map((c) => `"${c}"`).join(', ');
  const result = compose(['exec', '-T', SERVICE, 'psql', '-U', SUPERUSER, '-d', db, '-v', 'ON_ERROR_STOP=1', '-c',
    `COPY (SELECT ${list} FROM "${table}" WHERE ${where}) TO STDOUT`], { maxBuffer: 1024 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`COPY falhou em ${table}: ${result.stderr}`);
  return result.stdout;
}

/**
 * Devolve UM escritório à base viva a partir de um backup, sem mexer nos outros. Restaura o backup numa base temporária, mostra
 * por tabela quantas linhas o escritório tem lá e aqui e, só com --aplicar, apaga as linhas atuais dele e copia as do backup numa
 * única transação (com um backup da base viva antes). O que o escritório criou depois do backup se perde: é o preço de voltar no tempo.
 * As sessões (login) não voltam: as pessoas entram de novo. Os arquivos enviados voltam do pacote do backup.
 */
async function restoreOffice(dir, ref, { apply }) {
  const scratch = 'temandei_restore_escritorio';
  await restore(dir, scratch);
  try {
    let id = ref;
    if (!UUID.test(ref)) {
      if (!/^[^'";\s\\]+@[^'";\s\\]+$/.test(ref)) throw new Error('Use o id (uuid) do escritório ou o e-mail de um usuário dele.');
      id = psql(scratch, `select escritorio_id from usuario where lower(email) = lower('${ref}') limit 1`);
      if (!id) throw new Error(`Nenhum usuário com o e-mail ${ref} neste backup.`);
    }
    const name = psql(scratch, `select nome from escritorio where id = '${id}'`);
    if (!name) throw new Error(`O escritório ${id} não existe neste backup.`);
    const tables = tenantTables(scratch);
    const countsIn = (db) => Object.fromEntries(psql(db, ['escritorio', ...tables].map((table) =>
      `select '${table}', count(*) from "${table}" where ${table === 'escritorio' ? 'id' : 'escritorio_id'} = '${id}'`).join(' union all '))
      .split(/\r?\n/).map((l) => l.split('|')).map(([table, n]) => [table, Number(n)])); // uma consulta por base, não uma por tabela
    const backupCounts = countsIn(scratch);
    const liveCounts = countsIn(SOURCE_DB);
    const plan = ['escritorio', ...tables].map((table) => ({ table, inBackup: backupCounts[table], inLive: liveCounts[table] }));
    console.log(`Escritório "${name}" (${id}) no backup ${dir}\n`);
    console.log('tabela'.padEnd(26) + 'no backup'.padStart(10) + 'na base viva'.padStart(14));
    for (const p of plan.filter((q) => q.inBackup || q.inLive)) {
      console.log(p.table.padEnd(26) + String(p.inBackup).padStart(10) + String(p.inLive).padStart(14) + (p.inBackup !== p.inLive ? '  <- muda' : ''));
    }
    if (!apply) {
      console.log('\nSimulação: nada foi alterado. Pare o backend e repita com --aplicar para devolver este escritório.');
      return;
    }

    console.log('\nBackup de segurança da base viva antes de mexer...');
    await backup();

    let sql = `BEGIN;\nSET session_replication_role = replica;\n`; // sem gatilhos de chave estrangeira: a ordem das tabelas não importa
    for (const table of tables) sql += `DELETE FROM "${table}" WHERE escritorio_id = '${id}';\n`;
    sql += `DELETE FROM escritorio WHERE id = '${id}';\n`;
    for (const table of ['escritorio', ...tables]) {
      const live = new Set(columns(SOURCE_DB, table));
      const cols = columns(scratch, table).filter((c) => live.has(c)); // coluna nova na base viva fica no valor padrão
      sql += `COPY "${table}" (${cols.map((c) => `"${c}"`).join(', ')}) FROM STDIN;\n${copyOut(scratch, table, cols, id)}\\.\n`;
    }
    sql += 'COMMIT;\n';
    const script = join(BACKUPS, `restore-escritorio-${id}.sql`);
    writeFileSync(script, sql);
    try {
      await pipeFromFile(['exec', '-T', SERVICE, 'psql', '-U', SUPERUSER, '-d', SOURCE_DB, '-v', 'ON_ERROR_STOP=1'], script);
    } finally {
      rmSync(script, { force: true });
    }
    console.log('Banco: escritório devolvido numa única transação.');

    const keys = psql(scratch, `select chave from arquivo where escritorio_id = '${id}'`).split(/\r?\n/).filter(Boolean);
    const archive = join(dir, 'arquivos.tar.gz');
    if (keys.length && existsSync(archive)) {
      mkdirSync(FILES_DIR, { recursive: true });
      const list = join(dir, 'restore-chaves.txt');
      writeFileSync(list, keys.map((k) => `./${k}`).join('\n') + '\n');
      // caminhos relativos e com "/": o tar do Git Bash toma "C:" de um caminho absoluto por um nome de máquina
      const rel = (path) => relative(FILES_DIR, path).split('\\').join('/');
      const tar = spawnSync('tar', ['-xzf', rel(archive), '-T', rel(list)], { cwd: FILES_DIR, encoding: 'utf8' });
      rmSync(list, { force: true });
      if (tar.status !== 0) console.warn(`Arquivos: o tar avisou (algum arquivo pode não estar no pacote):\n${tar.stderr}`);
      else console.log(`Arquivos: ${keys.length} devolvidos para ${FILES_DIR}.`);
    } else if (keys.length) {
      console.warn(`Atenção: o escritório tem ${keys.length} arquivos no banco, mas o backup não tem arquivos.tar.gz.`);
    }
    console.log('\nPronto. Suba o backend, entre com uma conta do escritório e abra uma solicitação com arquivo.\nRegistre o que foi feito em docs/runbooks/resposta-a-incidente.md.');
  } finally {
    psql('postgres', `drop database if exists ${scratch} with (force)`);
  }
}

try {
  if (command === 'backup') {
    const dir = await backup();
    if (values['--copiar-para']) {
      const destination = join(resolve(values['--copiar-para']), dir.split(/[\\/]/).at(-1));
      cpSync(dir, destination, { recursive: true });
      console.log(`Cópia em ${destination}`);
    }
    if (flags.has('--rotacionar')) rotate();
    if (flags.has('--conferir')) await verify(dir);
  } else if (command === 'rotacionar') {
    rotate();
  } else if (command === 'agendar') {
    schedule({ hour: values['--hora'] ?? '02:00', remove: flags.has('--remover'), copy: values['--copiar-para'] });
  } else if (command === 'restore-office') {
    if (!positional[0]) throw new Error('Informe o escritório (id ou e-mail de um usuário dele).');
    await restoreOffice(positional[1] ? resolve(positional[1]) : latest(), positional[0], { apply: flags.has('--aplicar') });
  } else if (command === 'verify') {
    await verify(positional[0] ? resolve(positional[0]) : latest());
  } else if (command === 'restore') {
    await restore(positional[0] ? resolve(positional[0]) : latest(), dbName ?? 'temandei_restore', { overwrite: flags.has('--sobrescrever') });
  } else {
    console.error('Uso: node tools/db-backup.mjs backup [--rotacionar] [--copiar-para pasta] [--conferir] | verify [pasta] | restore [pasta] [--db nome] [--sobrescrever] | agendar [--hora HH:MM] [--remover] | restore-office <id|e-mail> [pasta] [--aplicar]');
    process.exitCode = 2;
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
