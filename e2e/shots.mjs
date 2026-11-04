/*
 * Capturas de tela das telas principais, com os dados de `seed-demo.mjs`, para revisar o visual.
 * Uso:  node e2e/shots.mjs <pasta-de-saída> [prefixo]
 * Pré-requisitos: backend, `ng serve office-app`, `ng serve client-page` e `node e2e/seed-demo.mjs`.
 */
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import { semTour } from './sem-tour.mjs';

const out = process.argv[2];
const prefix = process.argv[3] ?? '';
if (!out) throw new Error('Informe a pasta de saída.');
mkdirSync(out, { recursive: true });
const BASE = process.env.BASE ?? 'http://localhost:4200';
const links = JSON.parse(readFileSync(new URL('.demo.json', import.meta.url), 'utf8'));
const linkOf = (name) => links.find((l) => l.nome.startsWith(name)).link;

const browser = await chromium.launch();
const desktop = await (await semTour(await browser.newContext({ viewport: { width: 1280, height: 800 } }))).newPage();
const shot = (page, name, full = true) => page.screenshot({ path: `${out}/${prefix}${name}.png`, fullPage: full });
const settle = () => desktop.waitForTimeout(500);

await desktop.goto(BASE + '/entrar');
await desktop.getByLabel('E-mail').waitFor();
await shot(desktop, '01-entrar');
await desktop.goto(BASE + '/cadastrar');
await desktop.getByLabel('Seu nome').waitFor();
await shot(desktop, '02-cadastrar');
await desktop.goto(BASE + '/entrar');
await desktop.getByLabel('E-mail').fill('demo@temandei.local');
await desktop.getByLabel('Senha', { exact: true }).fill('Cafe-com-leite-2026');
await desktop.getByLabel('Confirme a senha').fill('Cafe-com-leite-2026');
await desktop.getByRole('button', { name: 'Entrar', exact: true }).click();
await desktop.locator('.an-sidebar').waitFor();
await settle();
await shot(desktop, '03-hoje');
const pages = [
  ['04-solicitacoes', '/solicitacoes'],
  ['05-solicitacao-nova', '/solicitacoes/nova'],
  ['07-clientes', '/clientes'],
  ['08-cliente-novo', '/clientes/novo'],
  ['09-modelos', '/modelos'],
  ['11-equipe', '/equipe'],
  ['12-seguranca', '/seguranca'],
];
for (const [name, path] of pages) {
  await desktop.goto(BASE + path);
  await settle();
  await shot(desktop, name);
}
await desktop.goto(BASE + '/solicitacoes');
await desktop.locator('table tbody tr a').first().click();
await settle();
await shot(desktop, '06-solicitacao-detalhe');
await desktop.goto(BASE + '/modelos');
await desktop.getByRole('link', { name: 'Ver modelo' }).first().click();
await settle();
await shot(desktop, '10-modelo-edicao');

const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true })).newPage();
for (const [name, who] of [['20-cliente-vazio', 'Oficina'], ['21-cliente-andamento', 'Clínica'], ['22-cliente-completo', 'Padaria'], ['23-cliente-irpf', 'Marcos']]) {
  await phone.goto(linkOf(who));
  await phone.locator('.track__panel--on').waitFor();
  await phone.waitForTimeout(400);
  await shot(phone, name);
}
// a folha com todas as etapas e o resumo (última etapa), abertos pelo indicador
await phone.goto(linkOf('Clínica'));
await phone.locator('.track__panel--on').waitFor();
await phone.locator('.steps-indicator').click();
await phone.locator('.sheet').waitFor();
await phone.waitForTimeout(500);
await shot(phone, '24-cliente-folha');
await phone.locator('.sheet .check-row', { hasText: 'Resumo do envio' }).click();
await phone.waitForTimeout(700);
await shot(phone, '25-cliente-resumo');
const mobilePanel = await (await semTour(await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }))).newPage();
await mobilePanel.goto(BASE + '/entrar');
await mobilePanel.getByLabel('E-mail').fill('demo@temandei.local');
await mobilePanel.getByLabel('Senha', { exact: true }).fill('Cafe-com-leite-2026');
await mobilePanel.getByRole('button', { name: 'Entrar', exact: true }).click();
await mobilePanel.locator('.an-sidebar').waitFor();
await mobilePanel.waitForTimeout(500);
await shot(mobilePanel, '30-painel-celular');
await browser.close();
console.log('capturas em', out);
