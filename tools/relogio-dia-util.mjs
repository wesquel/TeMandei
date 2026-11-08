#!/usr/bin/env node
// Imprime o deslocamento de relógio (duração ISO-8601, ex.: PT52H) que leva o backend local para o próximo dia útil às 10h em São
// Paulo, ou PT0S se já é dia útil dentro do horário de envio (8h às 20h). Usado pelo `make backend-dia-util`.
//
// Só para desenvolvimento: serve para ver o e-mail do link e os lembretes automáticos saírem num sábado, domingo, feriado ou de
// madrugada (por exemplo, para gravar o vídeo de tutorial). Feriados vêm da tabela `feriado` do banco local; sem o banco, só conta
// fim de semana.
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const feriados = new Set();
const consulta = spawnSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'temandei', '-At', '-c',
  "select to_char(data, 'YYYY-MM-DD') from feriado where data >= current_date - 1"], { cwd: root, encoding: 'utf8' });
if (consulta.status === 0) for (const linha of consulta.stdout.split('\n')) if (linha.trim()) feriados.add(linha.trim());

// São Paulo não tem horário de verão desde 2019: UTC-3 o ano todo
const SP = -3 * 3600_000;
const agora = Date.now();
const local = new Date(agora + SP); // os campos UTC deste Date são a hora de parede de São Paulo
const iso = (d) => d.toISOString().slice(0, 10);
const util = (d) => d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && !feriados.has(iso(d));

if (util(local) && local.getUTCHours() >= 8 && local.getUTCHours() < 20) {
  console.log('PT0S');
} else {
  const alvo = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 10, 0, 0));
  // se hoje é dia útil mas ainda é de manhã cedo, o alvo é hoje às 10h; senão, o próximo dia útil
  if (!(util(alvo) && alvo.getTime() > local.getTime())) {
    do alvo.setUTCDate(alvo.getUTCDate() + 1); while (!util(alvo));
  }
  const segundos = Math.round((alvo.getTime() - local.getTime()) / 1000);
  console.log(`PT${segundos}S`);
}
