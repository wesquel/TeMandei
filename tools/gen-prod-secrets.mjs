// Gera os SEGREDOS ALEATORIOS de producao do TeMandei e os grava num arquivo LOCAL (fora do git): .run/prod-secrets.env.
// Voce copia cada linha para um Secret do ambiente "production" do GitHub (Settings > Environments > production > Environment secrets) e GUARDA o arquivo
// num gerenciador de senhas: o GitHub nao mostra um Secret depois de salvo. Perder TEMANDEI_TOTP_ENCRYPTION_KEY desliga o 2FA de todo mundo, e trocar
// TEMANDEI_LINK_SECRET invalida todos os links ja enviados aos clientes; por isso o arquivo nao e sobrescrito sem --forcar.
//
// Uso:  node tools/gen-prod-secrets.mjs                  (gera os segredos)
//       node tools/gen-prod-secrets.mjs --codigo-fundador 3   (so imprime 3 codigos de fundador novos, para TEMANDEI_FOUNDER_CODES)
//
// O que NAO e gerado, porque vem de fora: TEMANDEI_ASAAS_API_KEY (painel do Asaas), TEMANDEI_SMTP_USERNAME / TEMANDEI_SMTP_PASSWORD (servico de e-mail),
// TEMANDEI_GHCR_USER / TEMANDEI_GHCR_TOKEN (um token do GitHub so de leitura de pacotes).
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

// letras e numeros sem os parecidos (0/O, 1/l/I): da para ler e ditar sem erro
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
function aleatorio(tamanho) {
  const bytes = randomBytes(tamanho * 2);
  let out = '';
  for (const b of bytes) {
    if (b < 256 - (256 % ALFABETO.length)) out += ALFABETO[b % ALFABETO.length];
    if (out.length === tamanho) break;
  }
  return out.length === tamanho ? out : aleatorio(tamanho);
}

const indice = args.indexOf('--codigo-fundador');
if (indice >= 0) {
  const quantos = Math.min(20, Math.max(1, Number(args[indice + 1]) || 1));
  console.log('Codigos de fundador (um por pessoa; junte com virgula em TEMANDEI_FOUNDER_CODES):');
  for (let i = 0; i < quantos; i++) {
    const c = randomBytes(12).toString('base64url').toUpperCase().replace(/[-_]/g, 'X');
    console.log(`  ${c}   ->  https://temandei.com.br/cadastrar?fundador=${c}`);
  }
  process.exit(0);
}

const saida = join(root, '.run', 'prod-secrets.env');
if (existsSync(saida) && !args.includes('--forcar')) {
  console.error(`Ja existe ${saida}. Nao vou sobrescrever (trocar a chave do 2FA ou o segredo dos links quebra o que ja existe). Use --forcar se tiver certeza.`);
  process.exit(1);
}

const segredos = {
  POSTGRES_SUPERUSER_PASSWORD: aleatorio(32),
  TEMANDEI_DB_OWNER_PASSWORD: aleatorio(32),
  TEMANDEI_DB_APP_PASSWORD: aleatorio(32),
  TEMANDEI_DB_SYSTEM_PASSWORD: aleatorio(32),
  TEMANDEI_LINK_SECRET: aleatorio(48),
  TEMANDEI_STORAGE_SIGNING_KEY: aleatorio(48),
  TEMANDEI_TOTP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  TEMANDEI_OPERATOR_TOKEN: aleatorio(48),
  TEMANDEI_ASAAS_WEBHOOK_TOKEN: aleatorio(48),
};

mkdirSync(dirname(saida), { recursive: true });
writeFileSync(saida, `# Segredos de PRODUCAO do TeMandei, gerados em ${new Date().toISOString().slice(0, 10)}. NAO commite. Guarde num gerenciador de senhas.\n`
  + Object.entries(segredos).map(([k, v]) => `${k}=${v}`).join('\n') + '\n', { mode: 0o600 });

console.log(`Gerados ${Object.keys(segredos).length} segredos em ${saida}`);
console.log('\nProximos passos:');
console.log('  1. Copie o arquivo para o seu gerenciador de senhas (o GitHub nao devolve um Secret depois de salvo).');
console.log('  2. No GitHub: Settings > Environments > production > Environment secrets: crie um Secret por linha (nome = antes do "=", valor = depois).');
console.log('  3. Crie tambem os que vem de fora: TEMANDEI_ASAAS_API_KEY, TEMANDEI_SMTP_USERNAME, TEMANDEI_SMTP_PASSWORD, TEMANDEI_GHCR_USER e TEMANDEI_GHCR_TOKEN.');
console.log('  4. No Asaas, cadastre o webhook com o MESMO TEMANDEI_ASAAS_WEBHOOK_TOKEN gerado aqui (docs/runbooks/asaas.md).');
console.log('  Lista completa de Secrets e Variables: docs/runbooks/producao.md');
