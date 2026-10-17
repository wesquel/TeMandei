#!/usr/bin/env node
/*
 * Derruba e sobe os três "fronts" de desenvolvimento, cada um na sua porta exata:
 *
 *   painel   (office-app)   http://localhost:4200
 *   cliente  (client-page)  http://localhost:4201/r/<token>
 *   landing                 http://localhost:4300
 *
 * Uso:  node tools/fronts.mjs [restart|stop|status]      (pelo Make: make fronts, make fronts-stop, make fronts-status)
 *
 * - restart (padrão): encerra quem estiver escutando nessas portas e também qualquer `ng serve` ou landing DESTE projeto
 *   que tenha ido parar em outra porta (por exemplo, um `make front` aberto em outro terminal quando a 4200 estava
 *   ocupada), sobe os três em segundo plano e só termina quando os três respondem. Os servidores continuam rodando
 *   depois que o comando acaba; o log de cada um fica em .run/fronts/<nome>.log.
 * - stop: só derruba. status: mostra quem está de pé.
 * Só mexe nessas três portas: o backend (8080), o Docker e o resto não são tocados.
 * Sem dependências: usa só o Node (funciona no Windows, macOS e Linux).
 */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const runDir = join(root, '.run', 'fronts');
const ng = join(root, 'frontend', 'node_modules', '@angular', 'cli', 'bin', 'ng.js');
const windows = process.platform === 'win32';

const READY_TIMEOUT_MS = 180_000;
const FREE_TIMEOUT_MS = 15_000;

/** Cada front: nome (também o do log), porta fixa e como subir. */
const fronts = [
  { name: 'painel', label: 'Painel do escritório', port: 4200, cwd: join(root, 'frontend'), args: [ng, 'serve', 'office-app', '--port', '4200'], path: '/entrar' },
  { name: 'cliente', label: 'Página do cliente', port: 4201, cwd: join(root, 'frontend'), args: [ng, 'serve', 'client-page', '--port', '4201'], path: '/' },
  {
    name: 'landing',
    label: 'Landing page',
    port: 4300,
    cwd: root,
    args: [join(root, 'landing', 'serve.mjs')],
    env: { PORT: '4300' },
    // a landing é montada (landing/dist) antes de servir
    prepare: () => spawnSync(process.execPath, [join(root, 'landing', 'build.mjs')], { cwd: root, stdio: 'inherit' }).status === 0,
    path: '/',
  },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const urlOf = (front) => `http://localhost:${front.port}${front.path === '/entrar' ? '/' : front.path}`;

/** PIDs que estão escutando na porta (TCP). */
function listeners(port) {
  const pids = new Set();
  if (windows) {
    // Não depende do idioma do Windows: um socket que escuta tem endereço remoto 0.0.0.0:0 (ou [::]:0).
    const out = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' }).stdout ?? '';
    for (const line of out.split(/\r?\n/)) {
      const cols = line.trim().split(/\s+/);
      if (cols[0] !== 'TCP' || cols.length < 4) continue;
      const [, local, remote] = cols;
      if (local.endsWith(`:${port}`) && /^(0\.0\.0\.0|\[::\]|\*):0$/.test(remote)) pids.add(Number(cols[cols.length - 1]));
    }
  } else {
    const out = spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8' }).stdout ?? '';
    out.split(/\s+/).filter(Boolean).forEach((pid) => pids.add(Number(pid)));
  }
  pids.delete(process.pid);
  return [...pids].filter((pid) => pid > 4);
}

/**
 * PIDs dos servidores de desenvolvimento DESTE projeto (ng serve e a landing), em qualquer porta. Só olha processos do
 * Node cuja linha de comando passa pela pasta do projeto, então o `ng serve` de outro projeto não é tocado.
 */
function projectServers() {
  const marker = `/${basename(root).toLowerCase()}/`;
  let list = [];
  if (windows) {
    const script = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Select-Object ProcessId, CommandLine | ConvertTo-Json -Compress";
    const out = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' }).stdout ?? '';
    try {
      const parsed = JSON.parse(out.trim() || '[]');
      list = (Array.isArray(parsed) ? parsed : [parsed]).map((p) => ({ pid: p.ProcessId, cmd: p.CommandLine ?? '' }));
    } catch {
      list = [];
    }
  } else {
    const out = spawnSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' }).stdout ?? '';
    list = out.split('\n').map((line) => line.trim().match(/^(\d+)\s+(.*)$/)).filter(Boolean).map((m) => ({ pid: Number(m[1]), cmd: m[2] }));
  }
  return list
    .filter(({ cmd }) => {
      const c = cmd.toLowerCase().replace(/\\/g, '/');
      return c.includes(marker) && ((c.includes('@angular/cli/bin/ng.js') && /\bserve\b/.test(c)) || c.includes('/landing/serve.mjs'));
    })
    .map(({ pid }) => pid)
    .filter((pid) => pid !== process.pid);
}

function killTree(pid) {
  if (windows) {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // já saiu
    }
  }
}

/** Derruba quem escuta na porta e espera ela ficar livre. Devolve os PIDs encerrados. */
async function stop(front) {
  const killed = listeners(front.port);
  killed.forEach(killTree);
  const deadline = Date.now() + FREE_TIMEOUT_MS;
  while (listeners(front.port).length > 0) {
    if (Date.now() > deadline) {
      const left = listeners(front.port);
      left.forEach(killTree);
      await sleep(1000);
      if (listeners(front.port).length > 0) {
        throw new Error(`a porta ${front.port} continua ocupada (PID ${listeners(front.port).join(', ')}); feche esse programa e tente de novo`);
      }
      break;
    }
    await sleep(250);
  }
  return killed;
}

function tail(file, lines = 25) {
  try {
    return readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).slice(-lines).join('\n');
  } catch {
    return '(sem log)';
  }
}

/** O servidor responde (qualquer resposta abaixo de 500)? Sem conexão persistente, para o comando poder terminar. */
function responds(front) {
  return new Promise((resolve) => {
    const request = get({ host: '127.0.0.1', port: front.port, path: front.path, agent: false, timeout: 3000 }, (response) => {
      response.resume();
      resolve(response.statusCode < 500);
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(false));
  });
}

/** O processo ainda existe? */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Lançador do Windows: um .cmd que entra na pasta, define o ambiente e roda o servidor com a saída indo para o log.
 * Os caminhos do projeto são relativos ao próprio .cmd (%~dp0), então não há letra acentuada no arquivo.
 */
function windowsLauncher(front, log) {
  const here = (path) => (path.startsWith(root) ? `%~dp0${relative(runDir, path)}` : path);
  const env = Object.entries({ NG_CLI_ANALYTICS: 'false', ...front.env }).map(([k, v]) => `set ${k}=${v}`);
  return [
    '@echo off',
    'chcp 65001 >nul',
    `cd /d "${here(front.cwd)}"`,
    ...env,
    `"${process.execPath}" ${front.args.map((arg) => `"${here(arg)}"`).join(' ')} > "${here(log)}" 2>&1`,
    '',
  ].join('\r\n');
}

/**
 * Inicia o servidor desacoplado deste comando e devolve `{ pid, running() }`.
 * No Windows passa pelo Start-Process (ShellExecute): um processo filho comum herdaria os pipes de quem chamou o `make`
 * (por exemplo `make fronts | tee`), e o comando nunca devolveria o terminal enquanto os servidores vivessem.
 */
function launch(front, log) {
  if (windows) {
    const launcher = join(runDir, `${front.name}.cmd`);
    writeFileSync(launcher, windowsLauncher(front, log), 'utf8');
    const quoted = launcher.replace(/'/g, "''");
    const out = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `(Start-Process -WindowStyle Hidden -PassThru -FilePath '${quoted}').Id`], { encoding: 'utf8' });
    const pid = Number((out.stdout ?? '').trim());
    if (!pid) throw new Error(`não consegui iniciar o servidor: ${(out.stderr || out.stdout || '').trim()}`);
    return { pid, running: () => alive(pid) };
  }
  const fd = openSync(log, 'w');
  let exited = false;
  const child = spawn(process.execPath, front.args, {
    cwd: front.cwd,
    env: { ...process.env, ...front.env, NG_CLI_ANALYTICS: 'false', FORCE_COLOR: '0', NO_COLOR: '1' },
    detached: true,
    stdio: ['ignore', fd, fd],
  });
  closeSync(fd);
  child.on('exit', () => (exited = true));
  child.unref();
  return { pid: child.pid, running: () => !exited };
}

/** Sobe o front em segundo plano e espera ele responder. */
async function start(front) {
  mkdirSync(runDir, { recursive: true });
  const log = join(runDir, `${front.name}.log`);
  if (front.prepare && !front.prepare()) throw new Error('não consegui montar a landing (veja a saída acima)');
  const server = launch(front, log);
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await responds(front)) return { pid: listeners(front.port)[0] ?? server.pid, log };
    if (!server.running()) throw new Error(`o servidor saiu antes de responder. Fim do log:\n${tail(log)}`);
    await sleep(500);
  }
  throw new Error(`não respondeu em ${READY_TIMEOUT_MS / 1000} s. Fim do log:\n${tail(log)}`);
}

/** Roda a tarefa de cada front em paralelo e junta os resultados (nunca lança: o erro vira `error`). */
const all = (task) => Promise.all(fronts.map((front) => task(front).then((value) => ({ front, value }), (error) => ({ front, error }))));

async function main() {
  const command = process.argv[2] ?? 'restart';
  if (!['restart', 'stop', 'status'].includes(command)) {
    console.error('Uso: node tools/fronts.mjs [restart|stop|status]');
    return 2;
  }
  if (command !== 'stop' && command !== 'status' && !existsSync(ng)) {
    console.error('Angular não instalado. Rode antes:  make front-install');
    return 2;
  }

  if (command === 'status') {
    for (const front of fronts) {
      const pids = listeners(front.port);
      const up = pids.length > 0 && (await responds(front));
      console.log(`${up ? 'NO AR ' : pids.length ? 'LENTO ' : 'PARADO'}  ${front.label.padEnd(22)} ${urlOf(front)}${pids.length ? `  (PID ${pids.join(', ')})` : ''}`);
    }
    return 0;
  }

  // Servidores deste projeto que foram parar em outra porta (ng serve que pediu "outra porta" e coisas do tipo).
  const onPorts = new Set(fronts.flatMap((front) => listeners(front.port)));
  const strays = projectServers().filter((pid) => !onPorts.has(pid));
  strays.forEach(killTree);
  if (strays.length) console.log(`derrubado  servidor antigo fora das portas certas (PID ${strays.join(', ')})`);

  const stopped = await all(stop);
  for (const { front, value, error } of stopped) {
    if (error) console.error(`FALHA  ${front.label}: ${error.message}`);
    else if (value.length) console.log(`derrubado  ${front.label} (porta ${front.port}, PID ${value.join(', ')})`);
  }
  if (stopped.some((r) => r.error)) return 1;
  if (command === 'stop') {
    console.log('Fronts derrubados.');
    return 0;
  }

  console.log('Subindo os fronts (o primeiro build do Angular leva alguns segundos)...');
  const started = await all(start);
  let failed = false;
  for (const { front, value, error } of started) {
    if (error) {
      failed = true;
      console.error(`\nFALHA  ${front.label} (porta ${front.port}): ${error.message}`);
    } else {
      console.log(`NO AR  ${front.label.padEnd(22)} ${urlOf(front)}  (PID ${value.pid}, log ${join('.run', 'fronts', front.name + '.log')})`);
    }
  }
  if (!failed) console.log('\nPronto. Para derrubar: make fronts-stop');
  return failed ? 1 : 0;
}

// Sem process.exit(): deixa o Node encerrar sozinho (forçar a saída com conexões ainda fechando derruba o Node no Windows).
process.exitCode = await main();
