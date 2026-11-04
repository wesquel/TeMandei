/*
 * Conta no navegador (semana 9): confirmar o e-mail, esqueci a senha, trocar a senha, aparelhos conectados (sessões) e
 * desativar/reativar um usuário da equipe.
 *
 * Pré-requisitos: `make up`, o backend (perfil local), o painel (4200) em execução.
 * Uso:  node e2e/flow-account.mjs        (BASE muda o endereço)
 */
import { chromium } from 'playwright';
import './require-open-signup.mjs';
import { semTour } from './sem-tour.mjs';

const BASE = process.env.BASE ?? 'http://localhost:4200';
const MAILPIT = 'http://localhost:8025/api/v1';
const stamp = Date.now();
const adminEmail = `conta-${stamp}@teste.com`;
const colabEmail = `colab-${stamp}@teste.com`;
const password = 'Cafe-com-leite-2026';
const newPassword = 'Outra-senha-forte-2026';
const thirdPassword = 'Terceira-senha-forte-2026';

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

/** Espera chegar ao Mailpit um e-mail para `to` com `subjectPart` (depois de `since`) e devolve o texto. */
async function mailTo(to, subjectPart, since = 0, tries = 120) {
  for (let i = 0; i < tries; i++) {
    const list = await (await fetch(`${MAILPIT}/messages?limit=100`)).json();
    const found = list.messages.find((m) => m.To.some((a) => a.Address === to) && m.Subject.includes(subjectPart) && new Date(m.Created).getTime() >= since);
    if (found) return (await (await fetch(`${MAILPIT}/message/${found.ID}`)).json()).Text;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return '';
}
const linkIn = (text, path) => {
  const match = text.match(new RegExp(`https?://[^\\s]*${path}[\\w-]+`));
  return match ? match[0] : '';
};

const browser = await chromium.launch();
const errors = [];
const newPage = async (width = 1200) => {
  const page = await (await semTour(await browser.newContext({ viewport: { width, height: 900 } }))).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
  });
  return page;
};
const loginVia = async (page, email, senha) => {
  await page.goto(BASE + '/entrar');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(senha);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
};

// ------------------------------------------------------------------ cadastro e confirmação do e-mail
const startedAt = Date.now() - 2000;
const admin = await newPage();
await admin.goto(BASE + '/cadastrar');
await admin.getByLabel('Nome do escritório').fill('Escritório Conta');
await admin.getByLabel('Seu nome').fill('Cris Conta');
await admin.getByLabel('E-mail').fill(adminEmail);
await admin.getByLabel('Senha', { exact: true }).fill(password);
await admin.getByLabel('Confirme a senha').fill(password);
await admin.getByRole('button', { name: 'Criar conta' }).click();
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Cris./ }).waitFor();
check('conta nova abre com o aviso de e-mail não confirmado', await admin.locator('[data-email-pendente]').isVisible());

const verification = await mailTo(adminEmail, 'Confirme o seu e-mail', startedAt);
const verifyLink = linkIn(verification, '/verificar-email/');
check('o e-mail de confirmação chegou com o link', verifyLink.length > 0, verifyLink.slice(0, 60));
await admin.locator('[data-email-pendente] button').click();
await admin.locator('[data-email-pendente] [data-email-reenviado], [data-email-pendente]').first().waitFor();

const verifyPage = await newPage();
await verifyPage.goto(verifyLink);
await verifyPage.locator('[data-email-confirmado]').waitFor();
check('abrir o link confirma o e-mail', true);
await verifyPage.goto(verifyLink);
await verifyPage.locator('[data-link-invalido]').waitFor();
check('o mesmo link não vale duas vezes', true);

await admin.reload();
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Cris./ }).waitFor();
check('depois de confirmar, o aviso some do painel', (await admin.locator('[data-email-pendente]').count()) === 0);

// ------------------------------------------------------------------ "Dispensar" o checklist vale na conta, não só no navegador
// o checklist só aparece depois do primeiro cliente (antes disso a tela inicial é a de boas-vindas)
await admin.evaluate(async () => {
  const xsrf = decodeURIComponent(document.cookie.split('; ').find((c) => c.startsWith('XSRF-TOKEN='))?.split('=')[1] ?? '');
  await fetch('/api/clientes', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': xsrf },
    body: JSON.stringify({ nome: 'Cliente do checklist', etiquetas: [], contatos: [{ nome: 'Rita', email: 'rita-checklist@teste.com' }] }) });
});
await admin.goto(BASE + '/hoje');
await admin.locator('[data-onboarding]').waitFor();
await admin.locator('[data-onboarding]').getByRole('button', { name: 'Dispensar' }).click();
await admin.locator('[data-onboarding]').waitFor({ state: 'detached' });
check('"Dispensar" esconde o checklist', true);
await admin.waitForTimeout(600);
const otherBrowser = await newPage(); // contexto novo: não tem o localStorage do outro
await loginVia(otherBrowser, adminEmail, password);
await otherBrowser.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Cris./ }).waitFor();
await otherBrowser.waitForLoadState('networkidle');
check('em outro navegador o checklist continua dispensado (a escolha ficou na conta)', (await otherBrowser.locator('[data-onboarding]').count()) === 0);
await otherBrowser.getByRole('button', { name: 'Sair' }).click(); // sai de novo para não mexer na lista de aparelhos que o fluxo confere depois
await otherBrowser.waitForURL(/\/entrar/);

// ------------------------------------------------------------------ esqueci a senha
await admin.getByRole('button', { name: 'Sair' }).click();
await admin.waitForURL(/\/entrar/);
await admin.locator('[data-esqueci]').click();
await admin.getByLabel('E-mail').fill(adminEmail);
const forgotAt = Date.now() - 1000;
await admin.getByRole('button', { name: 'Enviar o link' }).click();
await admin.locator('[data-esqueci-ok]').waitFor();
check('"esqueci a senha" responde com a mensagem neutra', (await admin.locator('[data-esqueci-ok]').innerText()).includes('Se existir uma conta'));

const stranger = await newPage();
await stranger.goto(BASE + '/esqueci-senha');
await stranger.getByLabel('E-mail').fill(`ninguem-${stamp}@teste.com`);
await stranger.getByRole('button', { name: 'Enviar o link' }).click();
await stranger.locator('[data-esqueci-ok]').waitFor();
check('um e-mail que não existe recebe exatamente a mesma resposta', (await stranger.locator('[data-esqueci-ok]').innerText()) === (await admin.locator('[data-esqueci-ok]').innerText()));

const reset = await mailTo(adminEmail, 'Redefinir a sua senha', forgotAt);
const resetLink = linkIn(reset, '/redefinir-senha/');
check('o e-mail com o link de redefinição chegou', resetLink.length > 0 && reset.includes('60 minutos'));

const resetPage = await newPage();
await resetPage.goto(resetLink);
await resetPage.getByLabel('Senha nova', { exact: true }).fill('12345');
await resetPage.getByLabel('Repita a senha nova').fill('12345');
await resetPage.getByRole('button', { name: 'Salvar a senha nova' }).click();
await resetPage.locator('.an-alert-danger').waitFor();
check('senha fraca é recusada e o link continua valendo', true);
await resetPage.getByLabel('Senha nova', { exact: true }).fill(newPassword);
await resetPage.getByLabel('Repita a senha nova').fill(newPassword + 'x');
await resetPage.getByRole('button', { name: 'Salvar a senha nova' }).click();
await resetPage.getByText('As duas senhas precisam ser iguais.').first().waitFor();
check('senhas diferentes não passam', true);
await resetPage.getByLabel('Repita a senha nova').fill(newPassword);
await resetPage.getByRole('button', { name: 'Salvar a senha nova' }).click();
await resetPage.locator('[data-redefinida]').waitFor();
check('a senha nova é salva', true);
await resetPage.goto(resetLink);
await resetPage.locator('[data-link-invalido]').waitFor();
check('o link de redefinição vale uma vez só', true);

await loginVia(admin, adminEmail, password);
await admin.locator('.an-alert-danger').waitFor();
check('a senha antiga não entra mais', true);
await loginVia(admin, adminEmail, newPassword);
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Cris./ }).waitFor();
check('a senha nova entra', true);
check('o dono recebeu o aviso de senha alterada', (await mailTo(adminEmail, 'foi alterada', forgotAt)).includes('desconectados'));

// ------------------------------------------------------------------ trocar a senha e aparelhos conectados
const phone = await newPage(390);
await loginVia(phone, adminEmail, newPassword);
await phone.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Cris./ }).waitFor();

await admin.goto(BASE + '/minha-conta');
await admin.locator('[data-sessoes] [data-sessao]').first().waitFor();
check('Minha conta lista os dois aparelhos, com este marcado', (await admin.locator('[data-sessao]').count()) === 2 && (await admin.locator('[data-sessao="atual"]').count()) === 1);
check('mostra o navegador e o sistema do aparelho', (await admin.locator('[data-sessoes]').innerText()).includes('Chrome em'), (await admin.locator('[data-sessao="atual"]').innerText()).replace(/\s+/g, ' ').slice(0, 80));

await admin.locator('[data-sessao="outra"] button').click();
await admin.waitForFunction(() => document.querySelectorAll('[data-sessao]').length === 1);
check('encerrar um aparelho o tira da lista', true);
await phone.reload();
await phone.waitForURL(/\/entrar/);
check('o aparelho encerrado perde o acesso na hora', true);

await loginVia(phone, adminEmail, newPassword);
await phone.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Cris./ }).waitFor();
await admin.goto(BASE + '/minha-conta');
await admin.waitForFunction(() => document.querySelectorAll('[data-sessao]').length === 2);
await admin.locator('[data-trocar-senha]').click();
const form = admin.getByRole('dialog');
await form.waitFor();
await form.getByLabel('Senha atual').fill('senha-errada-123');
await form.getByLabel('Senha nova', { exact: true }).fill(thirdPassword);
await form.getByLabel('Repita a senha nova').fill(thirdPassword);
await form.getByRole('button', { name: 'Alterar a senha' }).click();
await form.locator('.an-alert-danger').waitFor();
check('trocar a senha com a atual errada é recusado (e a pessoa continua logada)', (await admin.getByRole('heading', { name: 'Minha conta', level: 1 }).count()) === 1 && (await form.locator('.an-alert-danger').innerText()).includes('Senha incorreta'));
await form.getByLabel('Senha atual').fill(newPassword);
await form.getByRole('button', { name: 'Alterar a senha' }).click();
await admin.locator('.page > .an-alert-success').waitFor();
check('trocar a senha funciona', true);
await admin.waitForFunction(() => document.querySelectorAll('[data-sessao]').length === 1);
check('trocar a senha desconecta os outros aparelhos', true);
await phone.reload();
await phone.waitForURL(/\/entrar/);

// ------------------------------------------------------------------ equipe: desativar e reativar
await admin.goto(BASE + '/equipe');
await admin.getByLabel('E-mail').fill(colabEmail);
const inviteAt = Date.now() - 1000;
await admin.getByRole('button', { name: 'Enviar convite' }).click();
await admin.locator('.copy-box code').waitFor();
const inviteLink = (await admin.locator('.copy-box code').innerText()).trim();
const colab = await newPage();
await colab.goto(inviteLink);
await colab.getByLabel('Seu nome').fill('Caio Colab');
await colab.getByLabel('Crie uma senha').fill(password);
await colab.getByLabel('Confirme a senha').fill(password);
await colab.getByRole('button', { name: 'Aceitar convite' }).click();
await colab.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Caio./ }).waitFor();
check('o convidado aceita o convite e já tem o e-mail confirmado (sem aviso)', (await colab.locator('[data-email-pendente]').count()) === 0);

await admin.reload();
const row = admin.locator(`[data-usuario="${colabEmail}"]`);
await row.waitFor();
await row.getByRole('button', { name: 'Desativar' }).click();
await admin.getByRole('dialog').getByRole('button', { name: 'Desativar' }).click();
await row.getByText('Desativado').waitFor();
check('o usuário aparece como desativado, com o botão de reativar', (await row.getByRole('button', { name: 'Reativar' }).count()) === 1);
check('o administrador não tem o botão de desativar a si mesmo', (await admin.locator(`[data-usuario="${adminEmail}"] button`).count()) === 0);

await colab.reload();
await colab.waitForURL(/\/entrar/);
check('a sessão do usuário desativado cai na hora', true);
await loginVia(colab, colabEmail, password);
await colab.locator('.an-alert-danger').waitFor();
check('ele vê que a conta foi desativada ao tentar entrar', (await colab.locator('.an-alert-danger').innerText()).includes('desativada'));

await row.getByRole('button', { name: 'Reativar' }).click();
await row.getByRole('button', { name: 'Desativar' }).waitFor();
await loginVia(colab, colabEmail, password);
await colab.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Caio./ }).waitFor();
check('reativado, ele volta a entrar', true);

// ------------------------------------------------------------------ perfil: nome, alterações não salvas e troca de e-mail
await admin.goto(BASE + '/minha-conta');
await admin.locator('#conta-nome').waitFor();
const salvarPerfil = admin.locator('[data-cartao="perfil"]').getByRole('button', { name: 'Salvar' });
check('sem alteração, o Salvar do perfil fica desabilitado', await salvarPerfil.isDisabled());
await admin.locator('#conta-nome').fill('Cris da Conta');
await admin.waitForFunction(() => !document.querySelector('[data-cartao="perfil"] button[type="submit"]').disabled);
check('mexer no nome habilita o Salvar e avisa que há alteração não salva', (await salvarPerfil.isEnabled()) && (await admin.locator('[data-cartao="perfil"] [data-nao-salvo]').isVisible()));
admin.once('dialog', (d) => d.dismiss());
await admin.getByRole('link', { name: 'Início' }).click();
await admin.waitForTimeout(400);
check('sair com alteração não salva pergunta antes (e ficar mantém a tela)', new URL(admin.url()).pathname === '/minha-conta');
await salvarPerfil.click();
await admin.getByText('Perfil salvo.').waitFor();
check('o nome novo aparece no menu sem sair e entrar de novo', (await admin.locator('.user-card__name').innerText()) === 'Cris da Conta');

const novoEmail = `conta-novo-${stamp}@teste.com`;
await admin.locator('[data-trocar-email]').click();
const trocar = admin.getByRole('dialog');
await trocar.getByLabel('E-mail novo').fill(novoEmail);
await trocar.getByLabel('Senha', { exact: true }).fill(thirdPassword);
const changeAt = Date.now() - 1000;
await trocar.getByRole('button', { name: 'Enviar link de confirmação' }).click();
await admin.getByText(/O e-mail da conta só muda depois/).waitFor();
check('o e-mail da conta continua o antigo até o link ser aberto', (await admin.locator('[data-perfil-email]').innerText()) === adminEmail);
const changeMail = await mailTo(novoEmail, 'novo e-mail', changeAt);
const changeLink = linkIn(changeMail, '/confirmar-novo-email/');
check('o link de confirmação foi para o endereço novo', changeLink.length > 0);
check('o endereço antigo recebeu o aviso do pedido, sem o endereço novo inteiro', (await mailTo(adminEmail, 'trocar o e-mail', changeAt)).includes('c***@teste.com'));
const changePage = await newPage();
await changePage.goto(changeLink);
await changePage.locator('[data-email-trocado]').waitFor();
check('abrir o link conclui a troca de e-mail', true);
await admin.reload();
await admin.waitForURL(/\/entrar/);
check('a troca desconecta todos os aparelhos', true);
await loginVia(admin, novoEmail, thirdPassword);
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Cris./ }).waitFor();
check('o e-mail novo entra', true);

check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
if (failed.length > 0) process.exit(1);
