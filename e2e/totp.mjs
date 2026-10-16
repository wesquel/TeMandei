/*
 * Gera o código de 6 dígitos (TOTP, RFC 6238) a partir da chave que a tela "Ative a verificação em duas
 * etapas" mostra. Serve para testar sem o celular:   node e2e/totp.mjs ABCD EFGH IJKL ...
 * Mostra o código atual e o do próximo passo (útil quando o atual já foi usado: o servidor recusa repetir).
 */
import crypto from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const secret = process.argv.slice(2).join('').replace(/[\s=-]/g, '').toUpperCase();
if (!secret) {
  console.error('Uso: node e2e/totp.mjs <chave exibida na tela>');
  process.exit(2);
}

function decode(text) {
  let bits = 0, value = 0;
  const out = [];
  for (const ch of text) {
    const index = ALPHABET.indexOf(ch);
    if (index < 0) throw new Error(`Caractere inválido na chave: ${ch}`);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

function code(step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = crypto.createHmac('sha1', decode(secret)).update(counter).digest();
  const offset = hash[hash.length - 1] & 15;
  const binary = ((hash[offset] & 0x7f) << 24) | (hash[offset + 1] << 16) | (hash[offset + 2] << 8) | hash[offset + 3];
  return String(binary % 1_000_000).padStart(6, '0');
}

const step = Math.floor(Date.now() / 1000 / 30);
const secondsLeft = 30 - (Math.floor(Date.now() / 1000) % 30);
console.log(`Código atual:   ${code(step)}   (vale por mais ${secondsLeft}s)`);
console.log(`Próximo código: ${code(step + 1)}`);
