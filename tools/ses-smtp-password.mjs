// Converte a CHAVE SECRETA de um usuario do IAM na SENHA SMTP do Amazon SES (a senha nao e a chave crua: a AWS exige esta derivacao, versao 4).
// Roda so no seu computador; nada e enviado a lugar nenhum. A chave secreta vem de uma variavel de ambiente, para nao ficar no historico do terminal.
//
// Uso (PowerShell):
//   $env:SES_SECRET_ACCESS_KEY = "<a chave secreta mostrada UMA vez no console do IAM>"
//   node tools/ses-smtp-password.mjs sa-east-1
//   Remove-Item Env:SES_SECRET_ACCESS_KEY          # limpa a variavel desta janela
//
// A saida e a senha para o Secret TEMANDEI_SMTP_PASSWORD. O Secret TEMANDEI_SMTP_USERNAME e o "ID da chave de acesso" (comeca com AKIA).
// A senha vale so para a regiao informada (o SES de sa-east-1 nao aceita a gerada para outra regiao).
import { createHmac } from 'node:crypto';

const regiao = process.argv[2];
const chave = process.env.SES_SECRET_ACCESS_KEY;
if (!regiao || !chave) {
  console.error('Uso: defina SES_SECRET_ACCESS_KEY e rode:  node tools/ses-smtp-password.mjs <regiao>   (por exemplo sa-east-1)');
  process.exit(1);
}

const hmac = (k, mensagem) => createHmac('sha256', k).update(mensagem, 'utf8').digest();

// constantes da especificacao da AWS para a senha SMTP
const DATA = '11111111';
const SERVICO = 'ses';
const MENSAGEM = 'SendRawEmail';
const TERMINAL = 'aws4_request';
const VERSAO = 0x04;

let assinatura = hmac(Buffer.from('AWS4' + chave, 'utf8'), DATA);
assinatura = hmac(assinatura, regiao);
assinatura = hmac(assinatura, SERVICO);
assinatura = hmac(assinatura, TERMINAL);
assinatura = hmac(assinatura, MENSAGEM);

console.log(Buffer.concat([Buffer.from([VERSAO]), assinatura]).toString('base64'));
