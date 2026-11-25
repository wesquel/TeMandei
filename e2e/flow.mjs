/*
 * Fluxo completo no navegador: cadastro -> login direto -> ativar o 2FA opcional pela tela de Segurança
 * -> códigos de recuperação -> login com código -> código reutilizado -> código de recuperação ->
 * desativar o 2FA, mais cookies, fontes e layout de celular.
 *
 * Pré-requisitos: `make up`, o backend (perfil local) e `npx ng serve office-app` em execução.
 * Uso:  make e2e            (BASE=http://localhost:4200 por padrão; SHOTS=pasta salva capturas de tela)
 */
import { chromium } from 'playwright';
import crypto from 'node:crypto';
import './require-open-signup.mjs';
import { semTour } from './sem-tour.mjs';

const BASE = process.env.BASE ?? 'http://localhost:4200';
const SHOTS = process.env.SHOTS;
const email = `e2e-${Date.now()}@teste.com`;
const password = 'Cafe-com-leite-2026';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32decode(text) {
  let bits = 0, value = 0; const out = [];
  for (const ch of text.replace(/[\s=-]/g, '').toUpperCase()) {
    value = (value << 5) | ALPHABET.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function totp(secret, step) {
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', base32decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 15;
  const bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(bin % 1_000_000).padStart(6, '0');
}
const nowStep = () => Math.floor(Date.now() / 1000 / 30);

const results = [];
function check(name, ok, extra = '') { results.push({ name, ok }); console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`); }

const browser = await chromium.launch();
const context = await semTour(await browser.newContext({ viewport: { width: 1100, height: 800 } }));
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
// O navegador registra todo 4xx como erro de console. Os esperados aqui: o 401 do /api/auth/me anônimo
// na carga da página e os 4xx que o próprio roteiro provoca (senha comum, código errado, senha errada).
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

const sair = async () => {
  await page.goto(BASE + '/');
  await page.getByRole('button', { name: 'Sair' }).click();
  await page.waitForURL('**/entrar');
};
const entrar = async () => {
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
};

// 1. Anônimo cai no login
await page.goto(BASE + '/');
await page.waitForURL('**/entrar');
check('anônimo é levado para /entrar', page.url().endsWith('/entrar'));
await shot('01-entrar');

// a marca no alto da tela de entrada leva de volta à landing
check('a marca da tela de entrada é um link para o site', (await page.locator('[data-voltar-ao-site]').count()) === 1);
await page.locator('[data-voltar-ao-site]').click();
await page.getByRole('heading', { level: 1, name: /organizados e sem retrabalho/ }).waitFor();
check('clicar na marca abre a landing', !page.url().includes('/entrar'));
await page.goBack();
await page.getByRole('heading', { name: 'Entrar', level: 1 }).waitFor();

// 2. Cadastro com senha fraca mostra a mensagem do servidor
await page.getByRole('link', { name: 'Criar conta' }).click();
await page.waitForURL('**/cadastrar');
await page.getByLabel('Nome do escritório').fill('Escritório Silva');
await page.getByLabel('Seu nome').fill('Ana Silva');
await page.getByLabel('E-mail').fill(email);
await page.getByLabel('Senha', { exact: true }).fill('1234567890');
await page.getByLabel('Confirme a senha').fill('1234567890');
await page.getByRole('button', { name: 'Criar conta' }).click();
await page.getByText('Essa senha é muito comum').waitFor();
check('senha comum é rejeitada com mensagem em português', true);
await shot('02-cadastro-erro');

// o "olho" mostra e esconde a senha digitada, sem perder o texto
const senhaInput = page.locator('#senha');
check('a senha começa escondida e o botão do "olho" diz que pode mostrar',
  (await senhaInput.getAttribute('type')) === 'password' && (await page.getByRole('button', { name: 'Mostrar senha' }).first().getAttribute('aria-pressed')) === 'false');
await page.getByRole('button', { name: 'Mostrar senha' }).first().click();
await page.locator('#senha[type="text"]').waitFor();
check('o olho mostra a senha digitada e o botão passa a dizer "Ocultar senha"',
  (await senhaInput.inputValue()) === '1234567890' && (await page.getByRole('button', { name: 'Ocultar senha' }).getAttribute('aria-pressed')) === 'true');
await page.getByRole('button', { name: 'Ocultar senha' }).click();
await page.locator('#senha[type="password"]').waitFor();
check('clicar de novo esconde a senha', true);

// 3. Cadastro correto entra direto: o 2FA é opcional
await page.getByLabel('Senha', { exact: true }).fill(password);
await page.getByLabel('Confirme a senha').fill(password);
await page.getByRole('button', { name: 'Criar conta' }).click();
await page.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Ana./ }).waitFor();
check('cadastro entra direto na tela inicial (2FA não é obrigatório)', new URL(page.url()).pathname === '/hoje');
await page.getByText('Proteja a sua conta').waitFor();
check('tela inicial sugere ativar o 2FA, sem obrigar', true);
await shot('03-home-sem-2fa');

// 4. Sair e entrar de novo: sem 2FA ativo, entra direto
await sair();
await entrar();
await page.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Ana./ }).waitFor();
check('login sem 2FA ativo entra direto', true);

// 5. Ativar o 2FA pela tela de Segurança
await page.getByRole('link', { name: 'Ativar agora' }).click();
await page.waitForURL('**/minha-conta');
await page.getByText(/está desativada/).waitFor();
check('Minha conta mostra o 2FA desativado', true);
await shot('04-seguranca-desativado');
await page.getByRole('button', { name: 'Ativar verificação em duas etapas' }).click();
await page.waitForURL('**/minha-conta/ativar-2fa');
await page.locator('img[alt^="Código QR"]').waitFor();
const secret = (await page.locator('.mono').first().innerText()).trim();
check('QR e chave exibidos', /^[A-Z2-7]{32}$/.test(secret), secret.slice(0, 6) + '…');
await shot('05-ativar-2fa');
await page.reload();
await page.locator('img[alt^="Código QR"]').waitFor();
const secretAfterReload = (await page.locator('.mono').first().innerText()).trim();
check('recarregar a tela mantém a mesma chave (o QR já lido continua valendo)', secret === secretAfterReload);

await page.getByLabel('Código do aplicativo').fill('000000');
await page.getByRole('button', { name: 'Ativar verificação' }).click();
await page.getByText('Código inválido ou expirado').waitFor();
check('código errado mostra erro', true);
const confirmStep = nowStep();
await page.getByLabel('Código do aplicativo').fill(totp(secret, confirmStep));
await page.getByRole('button', { name: 'Ativar verificação' }).click();
await page.getByRole('heading', { name: 'Guarde seus códigos de recuperação' }).waitFor();
const recovery = await page.locator('.code-grid span').allInnerTexts();
check('8 códigos de recuperação exibidos', recovery.length === 8, recovery[0]);
await shot('06-codigos');
const continuar = page.getByRole('button', { name: 'Continuar' });
check('"Continuar" começa desabilitado', await continuar.isDisabled());
await page.getByLabel('Guardei os códigos').check();
await continuar.click();
await page.waitForURL('**/minha-conta');
await page.getByText(/ativada\. Códigos de recuperação restantes: 8/).waitFor();
check('Minha conta mostra o 2FA ativado com 8 códigos restantes', true);
await shot('07-seguranca-ativado');

// 6. Cookies: sessão HttpOnly, CSRF legível
const cookies = await context.cookies();
const session = cookies.find((c) => c.name === 'SESSION');
check('cookie SESSION é HttpOnly', !!session?.httpOnly);
check('cookie SESSION é SameSite=Lax', session?.sameSite === 'Lax', session?.sameSite);
check('JavaScript não enxerga o SESSION', !(await page.evaluate(() => document.cookie)).includes('SESSION'));
check('cookie XSRF-TOKEN existe', cookies.some((c) => c.name === 'XSRF-TOKEN'));

// 7. Recarregar mantém a sessão
await page.reload();
await page.getByRole('heading', { name: 'Minha conta', level: 1 }).waitFor();
check('recarregar a página mantém a sessão', true);

// 8. Com 2FA ativo, entrar exige o código
await sair();
await page.getByLabel('E-mail').fill(email);
await page.getByLabel('Senha', { exact: true }).fill('senha-errada-123');
await page.getByRole('button', { name: 'Entrar', exact: true }).click();
await page.getByText('E-mail ou senha incorretos').waitFor();
check('senha errada mostra mensagem genérica', true);
await page.getByLabel('Senha', { exact: true }).fill(password);
await page.getByRole('button', { name: 'Entrar', exact: true }).click();
await page.waitForURL('**/verificacao');
check('com 2FA ativo, o login pede o código', true);
await shot('08-verificacao');
await page.goto(BASE + '/minha-conta');
await page.waitForURL('**/verificacao');
check('sem o código, a tela Minha conta continua fechada', true);

// 9. Código reutilizado é recusado; o do passo seguinte entra
await page.getByLabel('Código do aplicativo').fill(totp(secret, confirmStep));
await page.getByRole('button', { name: 'Confirmar código' }).click();
await page.getByText('Código inválido ou expirado').waitFor();
check('código já usado é recusado', true);
await page.getByLabel('Código do aplicativo').fill(totp(secret, nowStep() + 1));
await page.getByRole('button', { name: 'Confirmar código' }).click();
await page.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Ana./ }).waitFor();
check('código do passo seguinte entra', true);

// 10. Código de recuperação funciona uma vez
await sair();
await entrar();
await page.waitForURL('**/verificacao');
await page.getByRole('button', { name: 'Usar um código de recuperação' }).click();
await page.getByLabel('Código de recuperação').fill(recovery[0]);
await page.getByRole('button', { name: 'Confirmar código' }).click();
await page.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Ana./ }).waitFor();
check('código de recuperação entra', true);

// 11. Desativar o 2FA exige senha e código
await page.getByRole('link', { name: 'Minha conta' }).click();
await page.waitForURL('**/minha-conta');
await page.getByText(/restantes: 7/).waitFor();
check('um código de recuperação a menos depois do uso', true);
await page.locator('[data-desativar-2fa]').click();
const desativar = page.getByRole('dialog');
await desativar.waitFor();
await desativar.getByLabel('Senha', { exact: true }).fill('senha-errada-123');
await desativar.getByRole('button', { name: 'Mostrar senha' }).click();
await page.locator('#senha[type="text"]').waitFor();
check('na tela Minha conta a senha também tem o olho', true);
await desativar.getByLabel('Código', { exact: true }).fill(recovery[1]);
await desativar.getByRole('button', { name: 'Desativar verificação', exact: true }).click();
await desativar.getByText('Senha incorreta.').waitFor();
check('desativar com senha errada é recusado', true);
await desativar.getByLabel('Senha', { exact: true }).fill(password);
await desativar.getByRole('button', { name: 'Desativar verificação', exact: true }).click();
await page.getByText('Verificação em duas etapas desativada.').waitFor();
await page.getByText(/está desativada/).waitFor();
check('desativar com senha e código certos funciona', true);
await shot('09-seguranca-desativado-de-novo');
await sair();
await entrar();
await page.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Ana./ }).waitFor();
check('depois de desativar, o login volta a ser direto', true);

// 12. Layout no celular
const mobile = await semTour(await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 2 }));
const m = await mobile.newPage();
await m.goto(BASE + '/cadastrar');
await m.getByRole('heading', { name: 'Criar conta' }).waitFor();
const overflow = await m.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
check('sem rolagem horizontal no celular (375 px)', !overflow);
const inputHeight = await m.getByLabel('Seu nome').evaluate((el) => el.getBoundingClientRect().height);
check('campos com 40 px de altura, como no Anil', Math.round(inputHeight) === 40, `${inputHeight}px`);
const font = await m.getByLabel('Seu nome').evaluate((el) => getComputedStyle(el).fontFamily);
check('fonte Roboto (hospedada no projeto)', font.includes('Roboto'), font.slice(0, 40));
const theme = await m.evaluate(() => document.documentElement.getAttribute('data-theme'));
check('o tema padrão é o escuro do Anil', theme === 'dark', String(theme));
if (SHOTS) await m.screenshot({ path: `${SHOTS}/10-cadastro-celular.png` });

const external = [];
page.on('request', (r) => { if (!r.url().startsWith(BASE)) external.push(r.url()); });
await page.goto(BASE + '/entrar');
check('nenhuma requisição a domínio externo (sem Google Fonts)', external.length === 0, external.join(','));
check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
