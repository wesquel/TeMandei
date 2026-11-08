#!/usr/bin/env node
// Ver o lembrete automático chegar sem esperar os dias passarem (gravar o vídeo, mostrar para alguém): antecipa o PRÓXIMO passo
// pendente da solicitação para agora e abre o horário de envio do escritório. O e-mail chega ao Mailpit em até ~45 s.
//
//   node tools/lembrete-agora.mjs <trecho do título da solicitação ou o id dela>
//   make lembrete-agora SOLICITACAO="Padaria"
//
// Só para desenvolvimento (mexe direto no banco local, como a onboarding-preview). Não burla a regra de dia útil: sábado,
// domingo e feriado o sistema não envia, e esta ferramenta recusa em vez de deixar você esperando um e-mail que não vem
// (use --mesmo-assim para ver o passo reagendado para o próximo dia útil).
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const mesmoAssim = args.includes('--mesmo-assim');
const busca = args.filter((a) => !a.startsWith('--')).join(' ').trim();
if (!busca) {
  console.error('Uso: node tools/lembrete-agora.mjs <trecho do título da solicitação ou o id> [--mesmo-assim]');
  process.exit(2);
}
// o trecho vai dentro de uma string SQL: só letras, números, espaço e pontuação comum
if (!/^[\p{L}\p{N} .,\-_:()]+$/u.test(busca)) {
  console.error('Use só letras, números, espaços e pontuação simples no trecho do título.');
  process.exit(2);
}

function psql(sql) {
  const result = spawnSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'temandei', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-c', sql],
    { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout.trim();
}

const util = psql(`select (extract(isodow from (now() at time zone 'America/Sao_Paulo')) < 6
                          and not exists (select 1 from feriado where data = (now() at time zone 'America/Sao_Paulo')::date))`);
if (util !== 't' && !mesmoAssim) {
  console.error('Hoje não é dia útil: o sistema não manda e-mail em fim de semana nem feriado. Grave em dia útil, ou suba o backend com `make backend-dia-util` (relógio adiantado) e rode de novo com --mesmo-assim (make: FORCAR=1).');
  process.exit(1);
}

const isId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(busca);
const where = isId ? `s.id = '${busca}'` : `s.titulo ilike '%${busca.replace(/%/g, '')}%'`;
const achadas = psql(`select s.id, s.escritorio_id, s.titulo, s.status from solicitacao s
                      where ${where} and s.status in ('ABERTA', 'PARCIAL') order by s.criado_em desc limit 5`)
  .split('\n').filter(Boolean).map((l) => l.split('|'));
if (achadas.length === 0) {
  console.error('Nenhuma solicitação aberta ou em andamento encontrada. (Concluída, encerrada e "tudo enviado" não mandam lembrete.)');
  process.exit(1);
}
if (achadas.length > 1) {
  console.error('Mais de uma solicitação combina; seja mais específico ou passe o id:');
  for (const [id, , titulo, status] of achadas) console.error(`  ${id}  ${status}  ${titulo}`);
  process.exit(1);
}
const [id, office, titulo] = achadas[0];

const proximo = psql(`select ordem, referencia, dias from lembrete where solicitacao_id = '${id}' and status = 'PENDENTE' order by ordem limit 1`);
if (!proximo) {
  console.error(`A solicitação "${titulo}" não tem lembrete pendente (todos enviados, pulados ou cancelados, ou os lembretes estão desligados).`);
  process.exit(1);
}
const [ordem, referencia, dias] = proximo.split('|');
psql(`update escritorio set lembrete_inicio = 0, lembrete_fim = 23 where id = '${office}'`);
psql(`update lembrete set programado_para = now() - interval '1 minute', atualizado_em = now() where solicitacao_id = '${id}' and ordem = ${Number(ordem)}`);
console.log(`Solicitação "${titulo}": o passo ${ordem} (${referencia} ${Number(dias) >= 0 ? '+' : ''}${dias}) foi antecipado para agora.`);
console.log('O e-mail sai em até ~45 s (o job roda a cada 30 s): http://localhost:8025');
console.log('Só sai se o cliente ainda tem algo pendente, o contato tem e-mail e a solicitação não está pausada.');
