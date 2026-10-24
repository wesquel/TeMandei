// Libera uma porta TCP: encerra quem estiver escutando nela (e os processos filhos) e espera ela ficar livre.
// Uso: node tools/free-port.mjs 8080        (o `make backend` chama isto antes de subir o backend, para nunca esbarrar numa instância velha)
// Funciona no Windows (netstat + taskkill) e em Linux/macOS (lsof + kill). Sai com código 1 se a porta não liberar em 10 segundos.
import { spawnSync } from 'node:child_process';

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('Uso: node tools/free-port.mjs <porta>');
  process.exit(2);
}
const windows = process.platform === 'win32';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** PIDs que estão escutando na porta. No Windows não depende do idioma: um socket que escuta tem endereço remoto 0.0.0.0:0 (ou [::]:0). */
function listeners() {
  const pids = new Set();
  if (windows) {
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

function nameOf(pid) {
  if (windows) {
    const out = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8' }).stdout ?? '';
    return out.split(',')[0]?.replace(/"/g, '').trim() || '?';
  }
  return spawnSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8' }).stdout?.trim() || '?';
}

function kill(pid) {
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

const first = listeners();
if (first.length === 0) {
  console.log(`Porta ${port} livre.`);
  process.exit(0);
}
for (const pid of first) {
  console.log(`Porta ${port} ocupada pelo processo ${pid} (${nameOf(pid)}): encerrando.`);
  kill(pid);
}
for (let i = 0; i < 40; i++) {
  await sleep(250);
  const left = listeners();
  if (left.length === 0) {
    console.log(`Porta ${port} liberada.`);
    process.exit(0);
  }
  if (i === 20) left.forEach(kill); // alguns Java demoram: insiste uma vez
}
console.error(`Não consegui liberar a porta ${port}: ainda há quem escute nela (${listeners().join(', ')}).`);
process.exit(1);
