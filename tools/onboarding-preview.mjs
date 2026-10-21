#!/usr/bin/env node
// Ver os e-mails de onboarding (dias 0, 1, 3, 7 e 12) no Mailpit sem esperar 12 dias: "envelhece" o cadastro do escritório.
//
//   node tools/onboarding-preview.mjs <e-mail-do-administrador> <dia>      (dia: 0, 1, 3, 7 ou 12)
//   make onboarding-preview EMAIL=demo@temandei.local DIA=7
//
// Só para desenvolvimento: mexe na data de cadastro e no fim do teste do escritório, abre o horário de envio (0h às 23h) e apaga o
// registro daquele dia para o agendador mandar de novo. O e-mail chega ao Mailpit (http://localhost:8025) em até ~45 s, e o
// conteúdo é decidido na hora (checklist e contagens reais do escritório).
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [email, diaTexto] = process.argv.slice(2);
const dia = Number(diaTexto);
if (!email || ![0, 1, 3, 7, 12].includes(dia)) {
  console.error('Uso: node tools/onboarding-preview.mjs <e-mail do administrador> <0|1|3|7|12>');
  process.exit(2);
}
if (!/^[\w.+-]+@[\w.-]+$/.test(email)) {
  console.error('E-mail inválido.');
  process.exit(2);
}

function psql(sql) {
  const result = spawnSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'temandei', '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql],
    { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout.trim();
}

const office = psql(`select escritorio_id from usuario where lower(email) = lower('${email}') and papel = 'ADMIN' limit 1`);
if (!office) {
  console.error(`Não há administrador com o e-mail ${email}.`);
  process.exit(1);
}
// 10 minutos depois do dia certo: o passo já venceu, e o passo vale por 2 dias, então este instante cai dentro da janela
psql(`update escritorio set criado_em = now() - interval '${dia} days' - interval '10 minutes', lembrete_inicio = 0, lembrete_fim = 23 where id = '${office}'`);
psql(`update assinatura set trial_ate = (select criado_em from escritorio where id = '${office}') + interval '14 days' where escritorio_id = '${office}' and status = 'TRIAL'`);
psql(`update usuario set dicas_inicio = true where escritorio_id = '${office}' and papel = 'ADMIN'`);
psql(`delete from notificacao_envio where escritorio_id = '${office}' and tipo = 'ONBOARDING' and passo >= ${dia}`);
console.log(`Escritório ${office} agora tem ${dia} dia(s) de cadastro. O e-mail do dia ${dia} sai em até ~45 s: http://localhost:8025`);
