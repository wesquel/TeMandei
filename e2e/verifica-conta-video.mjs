// Confere quantos clientes e solicitações a conta do vídeo tem (para saber se dá para gravar nela ou se precisa de outra conta).
import { chromium } from 'playwright';
const email = process.env.VIDEO_EMAIL ?? 'video@temandei.local';
const b = await chromium.launch();
const p = await (await b.newContext()).newPage();
await p.goto('http://localhost:4200/entrar');
await p.locator('#email').fill(email);
await p.locator('#senha').fill('Cafe-com-leite-2026');
await p.locator('button[type="submit"]').click();
await p.waitForURL(/\/hoje/);
await p.goto('http://localhost:4200/clientes');
await p.locator('table tbody tr').first().waitFor();
console.log('clientes:', await p.locator('table tbody tr').count(), '| Padaria:', await p.locator('table tbody tr', { hasText: 'Padaria' }).count());
await p.goto('http://localhost:4200/solicitacoes');
await p.waitForTimeout(1500);
console.log('solicitações (linhas):', await p.locator('table tbody tr').count());
await b.close();
